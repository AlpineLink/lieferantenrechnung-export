import assert from "node:assert/strict";
import { test } from "node:test";
import { BexioClient, istErlaubt } from "../packages/core/bexio-client.ts";
import { ladeRechnungen, statusgruppe } from "../packages/core/bills.ts";
import { erstelleCsv } from "../packages/core/csv.ts";
import { ordneDateienZu } from "../packages/core/files.ts";
import { istVorlage, namensstamm, planeNamen, STANDARDVORLAGE, type Vorlage } from "../packages/core/naming.ts";
import { RateLimiter } from "../packages/core/rate-limit.ts";
import type { Datei } from "../packages/core/typen.ts";
import { istDatum, zeitraum } from "../packages/core/zeitraum.ts";
import { rechnung, simRechnung, simuliereBexio, TOKEN, uuid } from "./hilfe/bexio.ts";

const datei = (nr: number, o: Partial<Datei> = {}): Datei => ({
  id: nr, uuid: uuid(nr), name: "Invoice-11010213", endung: "pdf", groesse: 1, ...o,
});
const nur = (...bausteine: Vorlage["bausteine"]): Vorlage => ({ bausteine, trennzeichen: "_" });

/** Uhr, die nur durch Warten vorrückt. */
function testuhr() {
  let jetzt = 0;
  const pausen: number[] = [];
  return { pausen, jetzt: () => jetzt, warte: async (ms: number) => { pausen.push(ms); jetzt += ms; } };
}
const klient = (abruf: ReturnType<typeof simuliereBexio>["abruf"], uhr = testuhr()) =>
  new BexioClient({ abruf, limiter: new RateLimiter(uhr), token: TOKEN });

test("Standardname entspricht den Anforderungen", () => {
  assert.equal(namensstamm(rechnung(), datei(1), STANDARDVORLAGE), "2026-12-18_00336_Muster AG_CHF-15.00");
});

test("leere Bausteine entfallen samt Trennzeichen", () => {
  assert.equal(namensstamm(rechnung(), datei(1), nur("titel", "belegnr", "lieferantenref", "originalname")), "00336_Invoice-11010213");
  assert.equal(namensstamm(rechnung({ waehrung: "" }), datei(1), nur("waehrung-betrag")), "15.00");
  assert.equal(namensstamm(rechnung(), datei(1), nur("titel")), "Beleg");
});

test("unzulässige Zeichen, Umlaute, Punkte und reservierte Namen", () => {
  const name = (lieferant: string) => namensstamm(rechnung({ lieferant }), datei(1), nur("lieferant"));
  assert.equal(name('Mü/ll\\er: "A" <b>|?*\n'), "Mü-ll-er- -A- -b-----");
  assert.equal(name("Mu\u0308ller"), "Müller");
  assert.equal(name("Test AG. . "), "Test AG");
  assert.equal(name("../../Test"), "-..-Test");
  assert.equal(name("con"), "_con");
  assert.equal(name("COM1.txt"), "_COM1.txt");
  assert.equal(name("Conrad"), "Conrad");
  assert.equal(name("a\u202efdp"), "a-fdp");
});

test("höchstens 150 Zeichen, auch mit Nummer und ohne halbe Zeichen", () => {
  const r = rechnung({ lieferant: `${"x".repeat(149)}😀y`, belege: [uuid(1), uuid(2)] });
  const namen = [...planeNamen([r], new Map([1, 2].map((n) => [uuid(n), datei(n)])), nur("lieferant")).values()];
  assert.deepEqual(namen, [`${"x".repeat(149)}.pdf`, `${"x".repeat(148)}_2.pdf`]);
});

test("gleiche Namen werden nummeriert, auch bei anderer Schreibweise", () => {
  const dateien = new Map([1, 2, 3].map((n) => [uuid(n), datei(n)]));
  const namen = planeNamen(
    [rechnung({ belege: [uuid(1), uuid(2)] }), rechnung({ id: "b", lieferant: "MUSTER AG", belege: [uuid(3)] })],
    dateien, nur("lieferant"),
  );
  assert.deepEqual([...namen.values()], ["Muster AG.pdf", "Muster AG_2.pdf", "MUSTER AG_3.pdf"]);
});

test("Beleg kann die Übersicht nicht verdrängen", () => {
  const d = datei(1, { name: "Uebersicht", endung: "csv" });
  const namen = planeNamen([rechnung({ belege: [uuid(1)] })], new Map([[uuid(1), d]]), nur("originalname"));
  assert.deepEqual([...namen.values()], ["Uebersicht_2.csv"]);
});

test("Vorlagen werden geprüft", () => {
  assert.ok(istVorlage(STANDARDVORLAGE));
  for (const v of [null, {}, { bausteine: [], trennzeichen: "_" }, { bausteine: ["datum"], trennzeichen: "/" },
    { bausteine: ["datum", "datum"], trennzeichen: "_" }, { bausteine: ["../"], trennzeichen: "_" }]) {
    assert.ok(!istVorlage(v));
  }
});

test("CSV: BOM, Trennung, Formelschutz und Ergebnis", () => {
  const csv = erstelleCsv([
    { rechnung: rechnung({ lieferant: '=1+1;"x"', betrag: -5, belege: ["u"] }), dateinamen: ["a.pdf"], fehler: [] },
    { rechnung: rechnung({ lieferant: " @a" }), dateinamen: [], fehler: [] },
    { rechnung: rechnung({ belege: ["u", "v"] }), dateinamen: ["a.pdf"], fehler: ["groesse"] },
  ]);
  const zeilen = csv.split("\r\n");
  assert.ok(csv.startsWith("\ufeffRechnungsdatum;"));
  assert.match(zeilen[1] ?? "", /;"'=1\+1;""x""";.*;-5\.00;PAID;1;a\.pdf;geladen;$/);
  assert.match(zeilen[2] ?? "", /;' @a;.*;kein Beleg;$/);
  assert.match(zeilen[3] ?? "", /;Fehler;Beleg wurde unvollständig geladen$/);
});

test("Zeiträume und Datum", () => {
  const heute = new Date(2027, 0, 15);
  assert.deepEqual(zeitraum("letzter_monat", heute), ["2026-12-01", "2026-12-31"]);
  assert.deepEqual(zeitraum("letztes_quartal", heute), ["2026-10-01", "2026-12-31"]);
  assert.deepEqual(zeitraum("quartal", heute), ["2027-01-01", "2027-03-31"]);
  assert.deepEqual(zeitraum("vorjahr", heute), ["2026-01-01", "2026-12-31"]);
  assert.deepEqual(zeitraum("monat", new Date(2028, 1, 9)), ["2028-02-01", "2028-02-29"]);
  assert.ok(!istDatum("2026-02-30") && !istDatum(5) && istDatum("2026-02-28"));
});

test("nur die vorgesehenen Endpunkte sind erlaubt", async () => {
  assert.ok(istErlaubt("GET", "/3.0/files/12/download", []));
  for (const [m, p, q] of [
    ["POST", "/4.0/purchase/bills", []], ["DELETE", "/3.0/files/1", []], ["GET", "/3.0/files/1", []],
    ["GET", "/3.0/files/../users/download", []], ["GET", "/3.0/files/1/download\n", []],
    ["GET", "/2.0/contact", []], ["GET", "/3.0/files", ["fremd"]],
  ] as [string, string, string[]][]) assert.ok(!istErlaubt(m, p, q), `${m} ${p}`);
  const sim = simuliereBexio({ rechnungen: [], dateien: [] });
  await assert.rejects(klient(sim.abruf).anfrage("POST", "/3.0/files"), { code: "gesperrt" });
  assert.equal(sim.aufrufe.length, 0);
});

test("alle Rechnungsseiten werden geladen, fehlende fallen auf", async () => {
  const rechnungen = Array.from({ length: 5 }, (_, i) => simRechnung(String(i)));
  const o = { von: "2026-11-01", bis: "2026-11-30" };
  assert.equal((await ladeRechnungen(klient(simuliereBexio({ rechnungen, dateien: [], seitengroesse: 2 }).abruf), o)).length, 5);
  const doppelt = simuliereBexio({ rechnungen: [...rechnungen, simRechnung("0")], dateien: [] });
  await assert.rejects(ladeRechnungen(klient(doppelt.abruf), o), { code: "unvollstaendig" });
});

test("Statusgruppen", () => {
  assert.equal(statusgruppe(rechnung({ status: "DRAFT" })), "entwurf");
  assert.equal(statusgruppe(rechnung({ status: "SENT" })), "offen");
  assert.equal(statusgruppe(rechnung({ status: "SENT", ueberfaellig: true })), "ueberfaellig");
});

test("Dateien: blättern, einzeln nachsuchen, Unauffindbares bleibt weg", async () => {
  const sim = simuliereBexio({ rechnungen: [], dateien: [1, 2, 3].map((nr) => ({ nr, extension: "JPEG" })), seitengroesse: 1 });
  const gefunden = await ordneDateienZu(klient(sim.abruf), [uuid(2), uuid(99)]);
  assert.deepEqual([...gefunden.keys()], [uuid(2)]);
  assert.equal(gefunden.get(uuid(2))?.endung, "jpeg");
  assert.equal(sim.aufrufe.filter((a) => a.methode === "POST").length, 1);
});

test("429: keine Anfrage vor dem Reset, nach drei Versuchen Schluss", async () => {
  const uhr = testuhr();
  const zeiten: number[] = [];
  const sim = simuliereBexio({ rechnungen: [], dateien: [], eingriff: () => {
    zeiten.push(uhr.jetzt());
    return zeiten.length < 3 ? new Response(null, { status: 429, headers: zeiten.length === 1 ? { "RateLimit-Reset": "20" } : {} }) : undefined;
  } });
  await klient(sim.abruf, uhr).anfrage("GET", "/2.0/company_profile");
  assert.deepEqual(zeiten, [0, 21_000, 82_000]);
  const immer = simuliereBexio({ rechnungen: [], dateien: [], eingriff: () => new Response(null, { status: 429 }) });
  await assert.rejects(klient(immer.abruf).anfrage("GET", "/2.0/company_profile"), { code: "limit" });
  assert.equal(immer.aufrufe.length, 3);
});

test("Pause schon vor Erreichen des Limits", async () => {
  const uhr = testuhr();
  const sim = simuliereBexio({ rechnungen: [], dateien: [], eingriff: () =>
    Response.json([], { headers: { "RateLimit-Remaining": "5", "RateLimit-Reset": "9" } }) });
  const c = klient(sim.abruf, uhr);
  await Promise.all([c.anfrage("GET", "/2.0/company_profile"), c.anfrage("GET", "/2.0/company_profile")]);
  assert.deepEqual(uhr.pausen, [10_000]);
});

test("Statuscodes werden zu Fehlercodes, Umleitungen nicht verfolgt", async () => {
  for (const [status, code] of [[401, "token"], [403, "berechtigung"], [404, "nicht_gefunden"], [302, "umleitung"], [500, "antwort"]] as const) {
    const sim = simuliereBexio({ rechnungen: [], dateien: [], eingriff: () => new Response(null, { status }) });
    await assert.rejects(klient(sim.abruf).anfrage("GET", "/2.0/company_profile"), { code });
    assert.equal(sim.aufrufe.length, 1);
  }
  const netz = simuliereBexio({ rechnungen: [], dateien: [], eingriff: () => { throw new Error(TOKEN); } });
  await assert.rejects(klient(netz.abruf).anfrage("GET", "/2.0/company_profile"), { code: "netz", message: "netz" });
});
