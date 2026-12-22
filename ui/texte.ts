import type { Statusgruppe } from "../packages/core/bills.ts";
import { FEHLERTEXTE } from "../packages/core/meldungen.ts";
import type { Baustein, Trennzeichen } from "../packages/core/naming.ts";
import type { Schnellwahl } from "../packages/core/zeitraum.ts";

export const TEXTE = {
  titel: "Lieferantenrechnungen-Export für bexio",
  tokenVergessen: "Token vergessen",
  beenden: "Programm beenden",
  weiter: "Weiter",
  haftungTitel: "Bevor du beginnst",
  haftungText:
    "Dies ist ein unabhängiges Werkzeug und kein Angebot der bexio AG. Die Nutzung erfolgt auf eigenes Risiko. " +
    "Prüfe den Export auf Vollständigkeit, bevor du dich darauf verlässt. Dein Token gibt Vollzugriff auf deine " +
    "Firmendaten in bexio: Gib ihn niemandem weiter und lösche ihn nach dem Export im Entwicklerportal. " +
    "Das Programm läuft auf deinem Gerät und sendet deine Daten an niemanden ausser bexio.",
  haftungAusschluss:
    "Die AlpineLink GmbH schliesst jede Haftung für Schäden aus der Nutzung dieses Programms aus, soweit gesetzlich zulässig. " +
    "Das gilt insbesondere für unvollständige oder fehlerhafte Exporte und für Datenverlust.",
  aufbewahrung: "Der Export ist eine Arbeitskopie und kein Nachweis einer gesetzeskonformen Archivierung.",
  haftungBestaetigen: "Ich habe den Hinweis gelesen und bin einverstanden.",
  tokenTitel: "Mit bexio verbinden",
  tokenSchritt1: "bexio-Entwicklerportal öffnen und anmelden",
  tokenSchritt2: "Persönlichen Token erstellen und kopieren",
  tokenSchritt3: "Token hier einfügen",
  tokenFeld: "Persönlicher Token",
  tokenHinweis: "Der Token bleibt im Arbeitsspeicher und verschwindet beim Beenden.",
  verbinden: "Verbinden",
  auswahlTitel: "Rechnungen auswählen",
  schnellwahl: "Zeitraum schnell wählen",
  von: "Rechnungsdatum von",
  bis: "bis und mit",
  status: "Status",
  laden: "Vorschau laden",
  vorschauTitel: "Vorschau",
  namenTitel: "Dateinamen",
  gewaehlt: "Gewählte Bausteine",
  verfuegbar: "Baustein hinzufügen",
  trennzeichen: "Trennzeichen",
  beispiel: "Beispiel:",
  tabelle: "Gefundene Rechnungen",
  zielordner: "Zielordner",
  zielHinweis: "Darin wird für jeden Export ein neuer Unterordner angelegt. Bestehende Dateien bleiben unverändert.",
  exportieren: "Belege exportieren",
  exportTitel: "Export",
  fortschritt: "Fortschritt",
  abbrechen: "Abbrechen",
  ordner: "Gespeichert in",
  fehlerTitel: "Nicht geladene Belege",
  alleWiederholen: "Alle wiederholen",
  neuerExport: "Neuer Export",
  endeTitel: "Programm beendet",
  endeText: "Der Token ist gelöscht. Du kannst diesen Tab schliessen.",
  tokenLoeschen: "Token im bexio-Entwicklerportal löschen",
  fuss:
    "© 2026 AlpineLink GmbH · Unabhängiges Werkzeug, kein Angebot der bexio AG. " +
    "Nutzung auf eigenes Risiko, Haftung ausgeschlossen.",
};

export const LADEN = "Wird geladen …";
export const SPALTEN = ["Datum", "Belegnummer", "Lieferant", "Betrag", "Status", "Dateiname"];
export const ALLE = "Alle Rechnungen auswählen";
export const KEIN_BELEG = "Kein Beleg";
export const NICHT_GEFUNDEN = "Beleg in bexio nicht gefunden";

export const ZAHLEN = {
  rechnungen: "Rechnungen",
  belege: "Belege",
  ohneBeleg: "Rechnungen ohne Beleg",
  nichtGefunden: "Belege nicht gefunden",
  summe: "Summe",
};

export const STATUS: Record<Statusgruppe, string> = {
  entwurf: "Entwurf", offen: "Offen", ueberfaellig: "Überfällig", bezahlt: "Bezahlt",
};

export const ZEITRAEUME: Record<Schnellwahl, string> = {
  monat: "Aktueller Monat", letzter_monat: "Letzter Monat", quartal: "Aktuelles Quartal",
  letztes_quartal: "Letztes Quartal", jahr: "Aktuelles Jahr", vorjahr: "Vorjahr",
};

export const BAUSTEINNAMEN: Record<Baustein, string> = {
  datum: "Rechnungsdatum", jahr: "Jahr", monat: "Monat", faellig: "Fälligkeit", belegnr: "Belegnummer",
  lieferant: "Lieferant", "waehrung-betrag": "Währung-Betrag", betrag: "Betrag", waehrung: "Währung",
  status: "Status", titel: "Titel", lieferantenref: "Lieferantenreferenz", originalname: "Originalname",
};

export const TRENNER: Record<Trennzeichen, string> = {
  _: "Unterstrich _", "-": "Bindestrich -", " ": "Leerzeichen",
};

export const nachVorne = (name: string) => `${name} nach vorne`;
export const nachHinten = (name: string) => `${name} nach hinten`;
export const entfernen = (name: string) => `${name} entfernen`;
export const rechnungWaehlen = (nr: string) => `Rechnung ${nr} auswählen`;
export const verbundenMit = (firma: string) => `Verbunden mit ${firma}`;
export const VERBUNDEN = "Mit bexio verbunden";
export const stand = (erledigt: number, total: number) => `${erledigt} von ${total} Belegen verarbeitet`;
export const pausiert = (s: number) => `Pause wegen des Anfragelimits von bexio, noch ${s} Sekunden`;
export const wiederholen = (nr: string) => `Beleg zu Rechnung ${nr} wiederholen`;
export const WIEDERHOLEN = "Wiederholen";
export const zusammenfassung = (s: {
  abgebrochen: boolean; geladen: number; rechnungen: number; ohneBeleg: number; fehler: number;
}) =>
  `${s.abgebrochen ? "Abgebrochen" : "Abgeschlossen"}: ${s.rechnungen} Rechnungen, ${s.geladen} Belege geladen, ` +
  `${s.ohneBeleg} Rechnungen ohne Beleg, ${s.fehler} Fehler.`;
export const csvFehler = (grund: string) =>
  `Die Datei uebersicht.csv konnte nicht geschrieben werden: ${grund}. Ist sie in Excel geöffnet?`;

const ANFRAGEFEHLER: Record<string, string> = {
  nicht_verbunden: "Es ist kein Token hinterlegt",
  export_laeuft: "Es läuft bereits ein Export",
  haftung: "Bitte zuerst den Hinweis bestätigen",
  token_format: "Der Token enthält unzulässige Zeichen, bitte erneut kopieren",
  zeitraum: "Der Zeitraum ist ungültig, das Von-Datum muss vor dem Bis-Datum liegen",
  status: "Bitte mindestens einen Status wählen",
  keine_vorschau: "Bitte zuerst die Vorschau laden",
  vorlage: "Bitte mindestens einen Baustein wählen",
  auswahl: "Bitte mindestens eine Rechnung wählen",
  zielordner: "Der Zielordner existiert nicht oder ist nicht beschreibbar. Bitte den vollständigen Pfad angeben",
  sitzung: "Diese Seite gehört zu einem früheren Start. Bitte die Adresse aus dem Terminal öffnen",
  verbindung: "Das Programm antwortet nicht. Vermutlich wurde es beendet, bitte neu starten",
};

export function fehlertext(code: string): string {
  const texte: Record<string, string> = { ...ANFRAGEFEHLER, ...FEHLERTEXTE };
  return Object.hasOwn(texte, code) ? (texte[code] as string) : "Unerwarteter Fehler";
}
