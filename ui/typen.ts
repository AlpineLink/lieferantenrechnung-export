import type { Fehlercode } from "../packages/core/typen.ts";

/** Antwort von GET /api/export. Muss zu apps/local/export.ts passen. */
export interface Exportstand {
  laeuft: boolean;
  abgebrochen: boolean;
  ordner: string;
  total: number;
  erledigt: number;
  geladen: number;
  rechnungen: number;
  ohneBeleg: number;
  csvFehler: Fehlercode | null;
  fehler: { schluessel: string; belegnr: string; lieferant: string; code: Fehlercode }[];
  pause?: number;
}
