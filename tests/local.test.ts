import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { neuerUnterordner, pfadIm, pruefeZielordner, speichereBeleg } from "../apps/local/dateiausgabe.ts";
import { HAFTUNG_VERSION } from "../apps/local/einstellungen.ts";
import type { Exportstand } from "../apps/local/export.ts";
import { starteProgramm } from "../apps/local/programm.ts";
import type { HttpAnfrage } from "../packages/core/bexio-client.ts";
import { STANDARDVORLAGE } from "../packages/core/naming.ts";
import { type SimDatei, simRechnung, type SimRechnung, simuliereBexio, TOKEN, uuid } from "./hilfe/bexio.ts";

const ZEITRAUM = { von: "2026-11-01", bis: "2026-11-30", gruppen: ["offen", "ueberfaellig", "bezahlt"] };

async function ordner(t: TestContext): Promise<string> {
  const pfad = await mkdtemp(join(tmpdir(), "lre-"));
  t.after(() => rm(pfad, { recursive: true, force: true }));
  return pfad;
}

async function aufbau(t: TestContext, o: {
  rechnungen: SimRechnung[]; dateien: SimDatei[]; ruhezeitMs?: number;
  eingriff?: (url: URL, a: HttpAnfrage) => Response | undefined | Promise<Response | undefined>;
}) {
  const [ziel, konfigOrdner] = [await ordner(t), await ordner(t)];
  const sim = simuliereBexio(o);
  const programm = await starteProgramm({
    abruf: sim.abruf, konfigOrdner, ...(o.ruhezeitMs ? { ruhezeitMs: o.ruhezeitMs } : {}),
  });
  t.after(() => programm.beende());
  const { ursprung, schluessel } = programm.server;
  const api = async <A = Record<string, unknown>>(methode: string, pfad: string, inhalt: object = {}, kopf: object = {}) => {
    const antwort = await fetch(`${ursprung}/api/${pfad}`, {
      method: methode,
      headers: { "X-Sitzung": schluessel, Origin: ursprung, "Content-Type": "application/json", ...kopf },
      ...(methode === "POST" ? { body: JSON.stringify(inhalt) } : {}),
    });
    return { status: antwort.status, wert: (await antwort.json()) as A };
  };
  const verbinde = async () => {
    await api("POST", "haftung");
    return api("POST", "token", { token: ` ${TOKEN}\n` });
  };
  const fertig = async (): Promise<Exportstand> => {
    for (;;) {
      const { wert } = await api<Exportstand>("GET", "export");
      if (!wert.laeuft) return wert;
      await new Promise((r) => setTimeout(r, 10));
    }
  };
  const exportiere = async (auswahl = o.rechnungen.map((r) => r.id)) => {
    await api("POST", "vorschau", ZEITRAUM);
    return api("POST", "export", { auswahl, vorlage: STANDARDVORLAGE, zielordner: ziel });
  };
  return { ...sim, programm, api, verbinde, fertig, exportiere, ziel, konfigOrdner };
}

test("vollständiger Export mit gleichen Namen, bösartigem Lieferanten und Rechnung ohne Beleg", async (t) => {
  const s = await aufbau(t, {
    rechnungen: [
      simRechnung("1", { attachment_ids: [uuid(1), uuid(2)] }),
      simRechnung("2", { vendor: "../../Test", attachment_ids: [uuid(3)] }),
      simRechnung("3"),
    ],
    dateien: [{ nr: 1 }, { nr: 2, extension: "jpg" }, { nr: 3 }],
  });
  const { wert } = await s.verbinde();
  assert.deepEqual(wert, { firma: "Testfirma GmbH" });
  await s.exportiere();
  const stand = await s.fertig();
  assert.deepEqual([stand.geladen, stand.ohneBeleg, stand.fehler.length, stand.csvFehler], [3, 1, 0, null]);
  assert.deepEqual(await readdir(s.ziel), ["Lieferantenrechnungen_2026-11-01_bis_2026-11-30"]);
  assert.deepEqual((await readdir(stand.ordner)).sort(), [
    "2026-11-18_01_Muster AG_CHF-15.00.jpg", "2026-11-18_01_Muster AG_CHF-15.00.pdf",
    "2026-11-18_02_..-..-Test_CHF-15.00.pdf", "uebersicht.csv",
  ]);
  assert.equal(await readFile(join(stand.ordner, "2026-11-18_01_Muster AG_CHF-15.00.pdf"), "utf8"), "Beleg 1");
  const csv = await readFile(join(stand.ordner, "uebersicht.csv"), "utf8");
  assert.equal(csv.trim().split("\r\n").length, 4);
  assert.match(csv, /;kein Beleg;/);

  // Zweiter Lauf: neuer Ordner, der erste bleibt unverändert.
  await s.exportiere(["1"]);
  assert.match((await s.fertig()).ordner, /2026-11-30_2$/);

  // Token in keiner geschriebenen Datei, auch nicht in den Einstellungen.
  for (const wurzel of [s.ziel, s.konfigOrdner]) {
    for (const e of await readdir(wurzel, { recursive: true, withFileTypes: true })) {
      if (e.isFile()) assert.ok(!(await readFile(join(e.parentPath, e.name), "utf8")).includes(TOKEN));
    }
  }
  const einstellungen = await readFile(join(s.konfigOrdner, "einstellungen.json"), "utf8");
  assert.ok(!einstellungen.includes("Muster"));
  for (const a of s.aufrufe) assert.equal(a.url.origin, "https://api.bexio.com");
});

test("fehlerhafte Belege brechen nicht ab und sind einzeln wiederholbar", async (t) => {
  let defekt = true;
  const s = await aufbau(t, {
    rechnungen: [simRechnung("1", { attachment_ids: [uuid(1)] }), simRechnung("2", { attachment_ids: [uuid(2), uuid(99)] })],
    dateien: [{ nr: 1 }, { nr: 2 }],
    eingriff: (url) => (defekt && url.pathname === "/3.0/files/1/download" ? new Response("kurz") : undefined),
  });
  await s.verbinde();
  await s.exportiere();
  let stand = await s.fertig();
  assert.deepEqual(stand.fehler.map((f) => f.code), ["groesse", "nicht_gefunden"]);
  assert.equal(stand.geladen, 1);
  assert.ok(!(await readdir(stand.ordner)).some((n) => n.endsWith(".part")));
  defekt = false;
  await s.api("POST", "export/wiederholen", { schluessel: [stand.fehler[0]?.schluessel] });
  stand = await s.fertig();
  assert.deepEqual(stand.fehler.map((f) => f.code), ["nicht_gefunden"]);
  const csv = await readFile(join(stand.ordner, "uebersicht.csv"), "utf8");
  assert.match(csv, /01_Muster AG_CHF-15\.00\.pdf;geladen;/);
  assert.match(csv, /;Fehler;Beleg in bexio nicht gefunden/);
});

test("Abbrechen entfernt die angefangene Datei und schreibt die Übersicht", async (t) => {
  let begonnen = () => {};
  const beginn = new Promise<void>((r) => { begonnen = r; });
  const s = await aufbau(t, {
    rechnungen: [1, 2, 3].map((n) => simRechnung(String(n), { attachment_ids: [uuid(n)] })),
    dateien: [1, 2, 3].map((nr) => ({ nr })),
    eingriff: (url, a) => url.pathname !== "/3.0/files/2/download" ? undefined
      : new Response(new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode("Teil"));
            (a.signal as AbortSignal).addEventListener("abort", () => c.error(new Error("abort")));
            begonnen();
          },
        })),
  });
  await s.verbinde();
  await s.exportiere();
  await beginn;
  const { wert } = await s.api<Exportstand>("POST", "export/abbrechen");
  assert.deepEqual([wert.laeuft, wert.abgebrochen, wert.geladen], [false, true, 1]);
  assert.deepEqual(wert.fehler.map((f) => f.code), ["abgebrochen", "abgebrochen"]);
  assert.equal((await readdir(wert.ordner)).length, 2);
  assert.ok(!s.aufrufe.some((a) => a.url.pathname === "/3.0/files/3/download"));
});

test("abgelaufener Token beendet den Export ohne weitere Anfragen", async (t) => {
  const s = await aufbau(t, {
    rechnungen: [1, 2, 3].map((n) => simRechnung(String(n), { attachment_ids: [uuid(n)] })),
    dateien: [1, 2, 3].map((nr) => ({ nr })),
    eingriff: (url) => (url.pathname.endsWith("/download") ? new Response(null, { status: 401 }) : undefined),
  });
  await s.verbinde();
  await s.exportiere();
  assert.deepEqual((await s.fertig()).fehler.map((f) => f.code), ["token", "token", "token"]);
  assert.equal(s.aufrufe.filter((a) => a.url.pathname.endsWith("/download")).length, 1);
});

test("Token: Haftungshinweis, ungültig, ohne Berechtigung, vergessen", async (t) => {
  let sperre = false;
  const s = await aufbau(t, {
    rechnungen: [], dateien: [],
    eingriff: (url) => (sperre && url.pathname === "/3.0/files/search" ? new Response(null, { status: 403 }) : undefined),
  });
  assert.equal((await s.api("POST", "token", { token: TOKEN })).wert.fehler, "haftung");
  assert.equal(s.aufrufe.length, 0);
  await s.api("POST", "haftung");
  assert.equal((await s.api("POST", "token", { token: "falsch" })).wert.fehler, "token");
  assert.equal((await s.api("POST", "token", { token: "a b" })).wert.fehler, "token_format");
  sperre = true;
  assert.equal((await s.api("POST", "token", { token: TOKEN })).wert.fehler, "berechtigung");
  sperre = false;
  await s.verbinde();
  const zustand = (await s.api("GET", "zustand")).wert;
  assert.equal(zustand.verbunden, true);
  assert.ok(!JSON.stringify(zustand).includes(TOKEN));
  await s.api("POST", "token/vergessen");
  const vorher = s.aufrufe.length;
  assert.equal((await s.api("POST", "vorschau", ZEITRAUM)).wert.fehler, "nicht_verbunden");
  assert.equal(s.aufrufe.length, vorher);
});

test("geänderter Haftungshinweis muss neu bestätigt werden", async (t) => {
  const konfigOrdner = await ordner(t);
  const datei = join(konfigOrdner, "einstellungen.json");
  for (const [version, bestaetigt] of [[HAFTUNG_VERSION - 1, false], [HAFTUNG_VERSION, true]] as const) {
    await writeFile(datei, JSON.stringify({ haftungVersion: version }));
    const { server, beende } = await starteProgramm({ konfigOrdner });
    const antwort = await fetch(`${server.ursprung}/api/zustand`, { headers: { "X-Sitzung": server.schluessel } });
    await beende();
    assert.equal(((await antwort.json()) as { haftungBestaetigt: boolean }).haftungBestaetigt, bestaetigt);
  }
});

test("fremde Seiten, falscher Schlüssel und fremder Host werden abgewiesen", async (t) => {
  const s = await aufbau(t, { rechnungen: [], dateien: [] });
  const { ursprung, schluessel, adresse } = s.programm.server;
  assert.equal(adresse, "127.0.0.1");
  for (const kopf of [
    { "X-Sitzung": "" }, { "X-Sitzung": "x".repeat(schluessel.length) }, { Origin: "https://example.com" },
    { Origin: "null" }, { "Sec-Fetch-Site": "cross-site" },
  ]) assert.equal((await s.api("POST", "haftung", {}, kopf)).status, 403, JSON.stringify(kopf));
  assert.equal((await s.api("POST", "haftung", {}, { "Content-Type": "text/plain" })).status, 415);

  const roh = (headers: Record<string, string>, pfad = "/", method = "GET") =>
    new Promise<{ status?: number; kopf: object }>((ok, fehler) =>
      request(ursprung + pfad, { method, headers }, (r) => { r.resume(); ok({ status: r.statusCode, kopf: r.headers }); })
        .on("error", fehler).end());
  const port = new URL(ursprung).port;
  assert.equal((await roh({ Host: `boese.example:${port}` })).status, 403);
  assert.equal((await roh({ Host: `localhost:${port}` })).status, 403);
  // POST ohne Origin, z. B. von einem anderen Programm.
  assert.equal((await roh({ "X-Sitzung": schluessel }, "/api/haftung", "POST")).status, 403);
  const seite = await roh({});
  assert.equal(seite.status, 200);
  assert.ok(!Object.keys(seite.kopf).some((k) => k.startsWith("access-control")));
  assert.match(JSON.stringify(seite.kopf), /default-src 'none'.*no-store|no-store.*default-src 'none'/);
  for (const pfad of ["/ui/../package.json", "/ui/%2e%2e/package.json", "/apps/local/start.js"]) {
    assert.equal((await roh({}, pfad)).status, 404);
  }
  assert.equal((await s.api("GET", "zustand")).wert.haftungBestaetigt, false);
});

test("ungültige Eingaben beim Export", async (t) => {
  const s = await aufbau(t, { rechnungen: [simRechnung("1")], dateien: [] });
  await s.verbinde();
  assert.equal((await s.exportiere(["fremd"])).wert.fehler, "auswahl");
  const mit = (o: object) => s.api("POST", "export", { auswahl: ["1"], vorlage: STANDARDVORLAGE, zielordner: s.ziel, ...o });
  assert.equal((await mit({ zielordner: "relativ" })).wert.fehler, "zielordner");
  assert.equal((await mit({ zielordner: join(s.ziel, "fehlt") })).wert.fehler, "zielordner");
  assert.equal((await mit({ vorlage: { bausteine: ["x"], trennzeichen: "_" } })).wert.fehler, "vorlage");
  assert.equal((await s.api("POST", "vorschau", { ...ZEITRAUM, von: "2027-01-01" })).wert.fehler, "zeitraum");
  assert.deepEqual(await readdir(s.ziel), []);
});

test("beendet sich nach Ruhezeit, aber nicht während eines Exports", async (t) => {
  let weiter = () => {};
  const s = await aufbau(t, {
    rechnungen: [simRechnung("1", { attachment_ids: [uuid(1)] })], dateien: [{ nr: 1 }], ruhezeitMs: 250,
    eingriff: (url) => (url.pathname.endsWith("/download")
      ? new Promise<Response>((r) => { weiter = () => r(new Response("Beleg 1")); }) : undefined),
  });
  await s.verbinde();
  await s.exportiere();
  await new Promise((r) => setTimeout(r, 700));
  assert.equal((await s.api<Exportstand>("GET", "export")).wert.laeuft, true);
  weiter();
  await s.programm.beendet;
  await assert.rejects(fetch(s.programm.server.ursprung));
  const [name] = await readdir(s.ziel);
  assert.equal((await readdir(join(s.ziel, name ?? ""))).length, 2);
});

test("Dateiausgabe überschreibt nichts und bleibt im Ordner", async (t) => {
  const o = await ordner(t);
  await writeFile(join(o, "a.pdf"), "alt");
  const strom = async function* () { yield Buffer.from("neu"); };
  assert.equal(await speichereBeleg({ ordner: o, name: "a.pdf", strom: strom(), groesse: 3 }), "a_2.pdf");
  assert.equal(await readFile(join(o, "a.pdf"), "utf8"), "alt");
  for (const name of ["../a", "x/../../a", "/etc/x", "..", ".", ""]) {
    assert.throws(() => pfadIm(o, name), { code: "speichern" });
  }
  assert.match(await neuerUnterordner(o, "x"), /x$/);
  assert.match(await neuerUnterordner(o, "x"), /x_2$/);
  assert.equal(await pruefeZielordner(join(o, "a.pdf")), null);
});
