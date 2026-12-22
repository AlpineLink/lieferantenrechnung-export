import type { Fehlercode } from "./typen.ts";

export const FEHLERTEXTE: Record<Fehlercode, string> = {
  token: "Token ungültig oder abgelaufen",
  berechtigung: "Token hat dafür keine Berechtigung",
  limit: "Anfragelimit von bexio wiederholt erreicht",
  umleitung: "bexio leitet auf einen nicht erlaubten Host um",
  antwort: "bexio hat die Anfrage mit einem Fehler beantwortet",
  format: "Unerwartete Antwort von bexio",
  unvollstaendig: "bexio hat nicht alle Rechnungen geliefert, bitte erneut laden",
  netz: "Keine Verbindung zu bexio",
  nicht_gefunden: "Beleg in bexio nicht gefunden",
  groesse: "Beleg wurde unvollständig geladen",
  speichern: "Datei konnte nicht gespeichert werden",
  speicher_voll: "Kein Speicherplatz mehr frei",
  abgebrochen: "Abgebrochen",
  gesperrt: "Anfrage ist nicht erlaubt",
};
