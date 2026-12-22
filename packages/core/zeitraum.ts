export const SCHNELLWAHL = [
  "monat", "letzter_monat", "quartal", "letztes_quartal", "jahr", "vorjahr",
] as const;
export type Schnellwahl = (typeof SCHNELLWAHL)[number];

/** Gültiges Datum im Format JJJJ-MM-TT. */
export function istDatum(wert: unknown): wert is string {
  if (typeof wert !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(wert)) return false;
  const datum = new Date(`${wert}T00:00:00Z`);
  return !Number.isNaN(datum.getTime()) && datum.toISOString().startsWith(wert);
}

/** Monate ab 0 gezählt; Überlauf in Nachbarjahre ist erlaubt. */
function monate(jahr: number, monat: number, anzahl: number): [string, string] {
  const tag = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return [tag(Date.UTC(jahr, monat, 1)), tag(Date.UTC(jahr, monat + anzahl, 0))];
}

export function zeitraum(wahl: Schnellwahl, heute: Date): [string, string] {
  const jahr = heute.getFullYear();
  const monat = heute.getMonth();
  const quartal = monat - (monat % 3);
  switch (wahl) {
    case "monat": return monate(jahr, monat, 1);
    case "letzter_monat": return monate(jahr, monat - 1, 1);
    case "quartal": return monate(jahr, quartal, 3);
    case "letztes_quartal": return monate(jahr, quartal - 3, 3);
    case "jahr": return monate(jahr, 0, 12);
    case "vorjahr": return monate(jahr - 1, 0, 12);
  }
}
