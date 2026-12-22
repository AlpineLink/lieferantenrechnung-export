import type { Abruf, HttpAnfrage, HttpAntwort } from "../../packages/core/bexio-client.ts";
import type { Rechnung } from "../../packages/core/typen.ts";

export const TOKEN = "erfundener-test-token-4711";
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

export interface SimRechnung {
  id: string; document_no: string; vendor: string; status: string; bill_date: string; due_date: string;
  currency_code: string; gross: number; overdue: boolean; attachment_ids: string[]; title?: string; vendor_ref?: string;
}

export const simRechnung = (id: string, o: Partial<SimRechnung> = {}): SimRechnung => ({
  id, document_no: `0${id}`, vendor: "Muster AG", status: "PAID", bill_date: "2026-11-18", due_date: "2026-12-18",
  currency_code: "CHF", gross: 15, overdue: false, attachment_ids: [], ...o,
});

export const rechnung = (o: Partial<Rechnung> = {}): Rechnung => ({
  id: "a", belegnr: "00336", lieferant: "Muster AG", lieferantenref: "", titel: "", status: "PAID", ueberfaellig: false,
  waehrung: "CHF", betrag: 15, datum: "2026-12-18", faellig: "2027-01-17", belege: [], ...o,
});

export interface SimDatei { nr: number; name?: string; extension?: string; inhalt?: string; groesse?: number }

const alsAntwort = (a: Response) => a as unknown as HttpAntwort;

/** Simuliertes bexio. `eingriff` kann einzelne Anfragen anders beantworten. */
export function simuliereBexio(o: {
  rechnungen: SimRechnung[];
  dateien: SimDatei[];
  seitengroesse?: number;
  eingriff?: (url: URL, anfrage: HttpAnfrage) => Response | undefined | Promise<Response | undefined>;
}) {
  const aufrufe: { methode: string; url: URL }[] = [];
  const seite = o.seitengroesse ?? 500;
  const inhalt = (d: SimDatei) => d.inhalt ?? `Beleg ${d.nr}`;
  const objekt = (d: SimDatei) => ({
    id: d.nr, uuid: uuid(d.nr), name: d.name ?? `Scan-${d.nr}`, extension: d.extension ?? "pdf",
    size_in_bytes: d.groesse ?? Buffer.byteLength(inhalt(d)), mime_type: "application/pdf", is_archived: true,
  });

  const abruf: Abruf = async (adresse, anfrage) => {
    const url = new URL(adresse);
    aufrufe.push({ methode: anfrage.method, url });
    (anfrage.signal as AbortSignal | undefined)?.throwIfAborted();
    const eingriff = await o.eingriff?.(url, anfrage);
    if (eingriff) return alsAntwort(eingriff);
    if (anfrage.headers.Authorization !== `Bearer ${TOKEN}`) return alsAntwort(new Response(null, { status: 401 }));
    const { pathname: pfad, searchParams: p } = url;
    if (pfad === "/2.0/company_profile") return alsAntwort(Response.json([{ name: "Testfirma GmbH", mail: "x@example.org" }]));
    if (pfad === "/4.0/purchase/bills") {
      const alle = o.rechnungen.filter(
        (r) => r.bill_date >= (p.get("bill_date_start") ?? "") && r.bill_date <= (p.get("bill_date_end") ?? "9"),
      );
      const nr = Number(p.get("page") ?? 1);
      const limit = Math.min(seite, Number(p.get("limit") ?? 100));
      return alsAntwort(Response.json({
        data: alle.slice((nr - 1) * limit, nr * limit),
        paging: { page: nr, page_size: limit, page_count: Math.ceil(alle.length / limit), item_count: alle.length },
      }));
    }
    if (pfad === "/3.0/files" && anfrage.method === "GET") {
      if (p.get("archived_state") !== "all") return alsAntwort(Response.json([]));
      const ab = Number(p.get("offset"));
      return alsAntwort(Response.json(o.dateien.slice(ab, ab + seite).map(objekt), {
        headers: { "X-Total-Count": String(o.dateien.length) },
      }));
    }
    if (pfad === "/3.0/files/search") {
      const [feld] = JSON.parse(anfrage.body ?? "[]") as { value: string }[];
      return alsAntwort(Response.json(o.dateien.map(objekt).filter((d) => d.uuid === feld?.value)));
    }
    const nr = Number(/^\/3\.0\/files\/(\d+)\/download$/.exec(pfad)?.[1]);
    const datei = o.dateien.find((d) => d.nr === nr);
    return alsAntwort(datei ? new Response(inhalt(datei)) : new Response(null, { status: 404 }));
  };
  return { abruf, aufrufe };
}
