import assert from "node:assert/strict";
import { test } from "node:test";
import { fehlertext, istDatum, pruefe, vormonat } from "../scripts/machbarkeit.ts";

const TOKEN = "erfundener-test-token";
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const LIEFERANT = "Geheim AG";

interface Szenario {
  download?: () => Response;
  bills?: () => Response;
  suche?: () => Response;
  inListe?: number[];
  rest?: string;
}

/** Zwei Rechnungsseiten, drei Belege, Dateiliste mit zwei Einträgen pro Seite. */
function simuliere(s: Szenario = {}) {
  const aufrufe: { url: URL; init: RequestInit }[] = [];
  const zeilen: string[] = [];
  const pausen: number[] = [];
  const kopf = { "RateLimit-Limit": "100", "RateLimit-Remaining": s.rest ?? "90", "RateLimit-Reset": "30" };
  const datei = (n: number) => ({
    id: n, uuid: uuid(n), name: LIEFERANT, size_in_bytes: 4, mime_type: "application/pdf", is_archived: n === 2,
  });
  const liste = (s.inListe ?? [9, 3, 2, 1]).map(datei);

  const abruf = async (adresse: string, init: RequestInit) => {
    const url = new URL(adresse);
    aufrufe.push({ url, init });
    if (url.pathname === "/4.0/purchase/bills") {
      if (s.bills) return s.bills();
      const seite = Number(url.searchParams.get("page"));
      const data = seite === 1
        ? [{ id: "a", vendor: LIEFERANT, attachment_ids: [uuid(1), uuid(2)] }]
        : [{ id: "b", vendor: LIEFERANT, attachment_ids: [uuid(3)] }, { id: "c", attachment_ids: [] }];
      return Response.json({ data, paging: { page: seite, page_size: 500, page_count: 2, item_count: 3 } }, { headers: kopf });
    }
    if (url.pathname === "/2.0/company_profile") return Response.json([{ name: LIEFERANT }]);
    if (url.pathname === "/3.0/files") {
      const ab = Number(url.searchParams.get("offset"));
      return Response.json(liste.slice(ab, ab + 2), { headers: { "X-Total-Count": String(liste.length) } });
    }
    if (url.pathname === "/3.0/files/search") {
      if (s.suche) return s.suche();
      const [feld] = JSON.parse(String(init.body)) as { value: string }[];
      return Response.json([1, 2, 3].map(datei).filter((d) => d.uuid === feld?.value));
    }
    if (/^\/3\.0\/files\/\d+\/download$/.test(url.pathname)) {
      return s.download?.() ?? new Response("%PDF", { headers: { "Content-Type": "application/pdf" } });
    }
    throw new Error("Unerwarteter Pfad");
  };
  const lauf = () => pruefe({
    token: TOKEN, von: "2026-11-01", bis: "2026-11-30", abruf,
    log: (z) => zeilen.push(z), warte: async (ms) => { pausen.push(ms); },
  });
  return { lauf, aufrufe, zeilen, pausen };
}

test("vollständiger Ablauf über mehrere Seiten", async () => {
  const s = simuliere();
  assert.equal(await s.lauf(), true);
  const text = s.zeilen.join("\n");
  assert.match(text, /Geladen 3, von bexio gemeldet 3/);
  assert.match(text, /Belege 3, Rechnungen ohne Beleg 1/);
  assert.match(text, /gefunden 3 von 3, davon archiviert 1/);
  assert.match(text, /Limit 100, übrig 90/);
  assert.match(text, /Alles in Ordnung/);
});

test("Ausgabe enthält weder Token noch Rechnungsdaten", async () => {
  const s = simuliere();
  await s.lauf();
  const text = s.zeilen.join("\n");
  for (const geheim of [TOKEN, LIEFERANT, uuid(1), uuid(3)]) assert.ok(!text.includes(geheim));
});

test("Anfragen gehen nur an bexio und folgen keiner Umleitung", async () => {
  const s = simuliere();
  await s.lauf();
  for (const { url, init } of s.aufrufe) {
    assert.equal(url.origin, "https://api.bexio.com");
    assert.equal(init.redirect, "manual");
    if (init.method === "POST") assert.equal(url.pathname, "/3.0/files/search");
  }
});

test("in der Liste fehlende Belege werden einzeln gesucht", async () => {
  const s = simuliere({ inListe: [9, 3] });
  assert.equal(await s.lauf(), true);
  assert.match(s.zeilen.join("\n"), /2 von 2 gefunden \(in der Liste fehlende/);
});

test("abgelehnte Dateisuche verhindert den Download nicht", async () => {
  const s = simuliere({ suche: () => new Response(null, { status: 403 }) });
  assert.equal(await s.lauf(), true);
  assert.match(s.zeilen.join("\n"), /Dateisuche: Status 403/);
});

test("Umleitung nennt nur den Host", async () => {
  const s = simuliere({
    download: () => new Response(null, { status: 302, headers: { Location: "https://speicher.example/x?sig=geheim" } }),
  });
  await assert.rejects(s.lauf(), (f) => {
    assert.match(fehlertext(f), /Host speicher\.example\./);
    assert.ok(!fehlertext(f).includes("geheim"));
    return true;
  });
  assert.equal(s.aufrufe.at(-1)?.url.origin, "https://api.bexio.com");
});

test("nach 429 folgt keine weitere Anfrage", async () => {
  const s = simuliere({ bills: () => new Response(null, { status: 429, headers: { "RateLimit-Reset": "42" } }) });
  await assert.rejects(s.lauf(), (f) => /42 s/.test(fehlertext(f)));
  assert.equal(s.aufrufe.length, 1);
});

test("pausiert vor Erreichen des Limits", async () => {
  const s = simuliere({ rest: "1" });
  await s.lauf();
  assert.deepEqual(s.pausen, [31_000, 31_000]);
});

test("ungültiger Token ergibt verständliche Meldung", async () => {
  const s = simuliere({ bills: () => new Response(null, { status: 401 }) });
  await assert.rejects(s.lauf(), (f) => /ungültig oder abgelaufen/.test(fehlertext(f)));
});

test("unvollständiger Download gilt nicht als Erfolg", async () => {
  const s = simuliere({ download: () => new Response("%P") });
  assert.equal(await s.lauf(), false);
});

test("fremde Fehlermeldungen werden nicht ausgegeben", () => {
  assert.ok(!fehlertext(new TypeError(`Bearer ${TOKEN}`)).includes(TOKEN));
});

test("Datumshilfen", () => {
  assert.equal(istDatum("2026-02-29"), false);
  assert.equal(istDatum("2026-11-30"), true);
  assert.deepEqual(vormonat(new Date(2027, 0, 15)), ["2026-12-01", "2026-12-31"]);
});
