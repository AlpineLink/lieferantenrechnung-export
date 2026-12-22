export interface Rechnung {
  id: string;
  belegnr: string;
  lieferant: string;
  lieferantenref: string;
  titel: string;
  status: string;
  ueberfaellig: boolean;
  waehrung: string;
  betrag: number | null;
  datum: string;
  faellig: string;
  /** UUIDs der zugeordneten Belege, klein geschrieben und ohne Doppel. */
  belege: string[];
}

export interface Datei {
  id: number;
  uuid: string;
  name: string;
  endung: string;
  groesse: number | null;
}

/** Fehlercodes statt Texte, damit nie Rechnungsdaten in Meldungen geraten. */
export type Fehlercode =
  | "token"
  | "berechtigung"
  | "limit"
  | "umleitung"
  | "antwort"
  | "format"
  | "unvollstaendig"
  | "netz"
  | "nicht_gefunden"
  | "groesse"
  | "speichern"
  | "speicher_voll"
  | "abgebrochen"
  | "gesperrt";

export class ExportFehler extends Error {
  readonly code: Fehlercode;
  constructor(code: Fehlercode) {
    super(code);
    this.name = "ExportFehler";
    this.code = code;
  }
}

/** Kleinster gemeinsamer Nenner von AbortSignal, ohne DOM- oder Node-Typen. */
export interface Signal {
  readonly aborted: boolean;
}

export function pruefeAbbruch(signal?: Signal): void {
  if (signal?.aborted) throw new ExportFehler("abgebrochen");
}

export function istObjekt(wert: unknown): wert is Record<string, unknown> {
  return typeof wert === "object" && wert !== null && !Array.isArray(wert);
}
