import type { Datei, Rechnung } from "./typen.ts";

export const BAUSTEINE = [
  "datum", "jahr", "monat", "faellig", "belegnr", "lieferant", "waehrung-betrag",
  "betrag", "waehrung", "status", "titel", "lieferantenref", "originalname",
] as const;
export type Baustein = (typeof BAUSTEINE)[number];
export const TRENNZEICHEN = ["_", "-", " "] as const;
export type Trennzeichen = (typeof TRENNZEICHEN)[number];

export interface Vorlage {
  bausteine: Baustein[];
  trennzeichen: Trennzeichen;
}

export const STANDARDVORLAGE: Vorlage = {
  bausteine: ["datum", "belegnr", "lieferant", "waehrung-betrag"],
  trennzeichen: "_",
};

export const CSV_NAME = "uebersicht.csv";
const MAX_LAENGE = 150;
const RESERVIERT = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?=\s*(\.|$))/i;
// Verbotene Zeichen, Steuerzeichen und unsichtbare Zeichen zur Umkehr der Leserichtung.
const UNZULAESSIG = /[/\\:*?"<>|\u0000-\u001f\u007f-\u009f\u200e\u200f\u2028-\u202e\u2066-\u2069]/g;

export function istVorlage(wert: unknown): wert is Vorlage {
  if (typeof wert !== "object" || wert === null) return false;
  const { bausteine, trennzeichen } = wert as Record<string, unknown>;
  return (
    Array.isArray(bausteine) && bausteine.length > 0 && bausteine.length <= BAUSTEINE.length &&
    new Set(bausteine).size === bausteine.length &&
    bausteine.every((b) => (BAUSTEINE as readonly unknown[]).includes(b)) &&
    (TRENNZEICHEN as readonly unknown[]).includes(trennzeichen)
  );
}

function rohwert(baustein: Baustein, r: Rechnung, d: Datei): string {
  const betrag = r.betrag === null ? "" : r.betrag.toFixed(2);
  switch (baustein) {
    case "datum": return r.datum;
    case "jahr": return r.datum.slice(0, 4);
    case "monat": return r.datum.slice(5, 7);
    case "faellig": return r.faellig;
    case "belegnr": return r.belegnr;
    case "lieferant": return r.lieferant;
    case "waehrung-betrag": return [r.waehrung, betrag].filter(Boolean).join("-");
    case "betrag": return betrag;
    case "waehrung": return r.waehrung;
    case "status": return r.status;
    case "titel": return r.titel;
    case "lieferantenref": return r.lieferantenref;
    case "originalname": {
      const endung = `.${d.endung}`;
      return d.name.toLowerCase().endsWith(endung) ? d.name.slice(0, -endung.length) : d.name;
    }
  }
}

function kuerze(text: string, laenge: number): string {
  let kurz = text.slice(0, laenge);
  // Kein halbes Zeichen (z. B. Emoji) am Ende stehen lassen.
  if (/[\ud800-\udbff]$/.test(kurz)) kurz = kurz.slice(0, -1);
  return kurz.replace(/[. ]+$/, "");
}

/** Dateiname ohne Endung. */
export function namensstamm(r: Rechnung, d: Datei, v: Vorlage): string {
  const name = v.bausteine
    .map((b) => rohwert(b, r, d).toWellFormed().normalize("NFC").replace(UNZULAESSIG, "-").trim())
    .filter((teil) => teil !== "")
    .join(v.trennzeichen)
    .replace(/^[. ]+/, "")
    .replace(RESERVIERT, "_$1");
  return kuerze(name, MAX_LAENGE) || "Beleg";
}

/** Vergibt Namen so, dass sie auch unter macOS und Windows verschieden sind. */
export class Namensregister {
  readonly #vergeben = new Set<string>([CSV_NAME]);

  vergib(stamm: string, endung: string): string {
    for (let nr = 1; ; nr++) {
      const zusatz = nr === 1 ? "" : `_${nr}`;
      const name = `${kuerze(stamm, MAX_LAENGE - zusatz.length)}${zusatz}.${endung}`;
      const schluessel = name.normalize("NFC").toLowerCase();
      if (this.#vergeben.has(schluessel)) continue;
      this.#vergeben.add(schluessel);
      return name;
    }
  }
}

export const belegSchluessel = (rechnungId: string, uuid: string): string => `${rechnungId}/${uuid}`;

/** Namen aller auffindbaren Belege, von Vorschau und Export gemeinsam verwendet. */
export function planeNamen(
  rechnungen: Rechnung[],
  dateien: ReadonlyMap<string, Datei>,
  vorlage: Vorlage,
  register = new Namensregister(),
): Map<string, string> {
  const namen = new Map<string, string>();
  for (const r of rechnungen) {
    for (const uuid of r.belege) {
      const datei = dateien.get(uuid);
      if (datei) namen.set(belegSchluessel(r.id, uuid), register.vergib(namensstamm(r, datei, vorlage), datei.endung));
    }
  }
  return namen;
}
