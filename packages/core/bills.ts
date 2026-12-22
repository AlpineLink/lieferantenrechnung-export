import type { BexioClient } from "./bexio-client.ts";
import { ExportFehler, istObjekt, type Rechnung, type Signal } from "./typen.ts";

export const STATUSGRUPPEN = ["entwurf", "offen", "ueberfaellig", "bezahlt"] as const;
export type Statusgruppe = (typeof STATUSGRUPPEN)[number];
export const STANDARDGRUPPEN: Statusgruppe[] = ["offen", "ueberfaellig", "bezahlt"];

const text = (wert: unknown): string => (typeof wert === "string" ? wert : "");

function alsRechnung(r: unknown): Rechnung {
  if (!istObjekt(r) || typeof r.id !== "string" || r.id === "" || typeof r.bill_date !== "string") {
    throw new ExportFehler("format");
  }
  const belege = Array.isArray(r.attachment_ids) ? r.attachment_ids : [];
  return {
    id: r.id,
    belegnr: text(r.document_no),
    lieferant: text(r.vendor) || text(r.lastname_company),
    lieferantenref: text(r.vendor_ref),
    titel: text(r.title),
    status: text(r.status),
    ueberfaellig: r.overdue === true,
    waehrung: text(r.currency_code),
    betrag: typeof r.gross === "number" && Number.isFinite(r.gross) ? r.gross : null,
    datum: r.bill_date.slice(0, 10),
    faellig: text(r.due_date).slice(0, 10),
    belege: [...new Set(belege.filter((b) => typeof b === "string").map((b) => b.toLowerCase()))],
  };
}

export async function ladeRechnungen(
  client: BexioClient,
  o: { von: string; bis: string; signal?: Signal },
): Promise<Rechnung[]> {
  const rechnungen = new Map<string, Rechnung>();
  let gemeldet = 0;
  for (let seite = 1, seiten = 1; seite <= seiten; seite++) {
    const { wert } = await client.json("GET", "/4.0/purchase/bills", {
      parameter: {
        bill_date_start: o.von, bill_date_end: o.bis, limit: 500, page: seite, sort: "document_no", order: "asc",
      },
      signal: o.signal,
    });
    if (!istObjekt(wert) || !Array.isArray(wert.data) || !istObjekt(wert.paging)) throw new ExportFehler("format");
    const { page_count, item_count } = wert.paging;
    if (typeof page_count !== "number" || typeof item_count !== "number") throw new ExportFehler("format");
    seiten = page_count;
    gemeldet = item_count;
    for (const eintrag of wert.data) {
      const rechnung = alsRechnung(eintrag);
      rechnungen.set(rechnung.id, rechnung);
    }
  }
  if (rechnungen.size !== gemeldet) throw new ExportFehler("unvollstaendig");
  return [...rechnungen.values()].sort((a, b) =>
    a.datum === b.datum ? a.belegnr.localeCompare(b.belegnr, "de") : a.datum < b.datum ? -1 : 1,
  );
}

export function statusgruppe(r: Rechnung): Statusgruppe {
  if (r.status === "DRAFT") return "entwurf";
  if (r.status === "PAID") return "bezahlt";
  return r.ueberfaellig ? "ueberfaellig" : "offen";
}
