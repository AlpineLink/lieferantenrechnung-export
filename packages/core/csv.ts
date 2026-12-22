import { FEHLERTEXTE } from "./meldungen.ts";
import type { Fehlercode, Rechnung } from "./typen.ts";

export interface CsvZeile {
  rechnung: Rechnung;
  dateinamen: string[];
  fehler: Fehlercode[];
}

const SPALTEN = [
  "Rechnungsdatum", "Fälligkeitsdatum", "Belegnummer", "Lieferant", "Lieferantenreferenz", "Titel",
  "Währung", "Betrag", "Status", "Anzahl Belege", "Dateinamen", "Ergebnis", "Fehlergrund",
];

function zelle(wert: string): string {
  return /[;"\r\n]/.test(wert) ? `"${wert.replaceAll('"', '""')}"` : wert;
}

/** Textfeld, das Excel nicht als Formel ausführen darf. */
function textzelle(wert: string): string {
  return zelle(/^\s*[=+\-@]/.test(wert) || /^[\t\r]/.test(wert) ? `'${wert}` : wert);
}

export function erstelleCsv(zeilen: CsvZeile[]): string {
  const inhalt = zeilen.map(({ rechnung: r, dateinamen, fehler }) => {
    const ergebnis = r.belege.length === 0 ? "kein Beleg" : fehler.length > 0 ? "Fehler" : "geladen";
    return [
      textzelle(r.datum), textzelle(r.faellig), textzelle(r.belegnr), textzelle(r.lieferant),
      textzelle(r.lieferantenref), textzelle(r.titel), textzelle(r.waehrung),
      r.betrag === null ? "" : r.betrag.toFixed(2),
      textzelle(r.status), String(r.belege.length), textzelle(dateinamen.join(" | ")), ergebnis,
      zelle([...new Set(fehler)].map((f) => FEHLERTEXTE[f]).join(" | ")),
    ].join(";");
  });
  return `\ufeff${[SPALTEN.join(";"), ...inhalt].join("\r\n")}\r\n`;
}
