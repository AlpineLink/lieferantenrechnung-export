import type { RateLimiter } from "./rate-limit.ts";
import { ExportFehler, pruefeAbbruch, type Signal } from "./typen.ts";

export const BEXIO_API = "https://api.bexio.com";

export interface HttpAntwort {
  status: number;
  headers: { get(name: string): string | null };
  body: (AsyncIterable<Uint8Array> & { cancel(): Promise<void> }) | null;
  json(): Promise<unknown>;
}

export interface HttpAnfrage {
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  redirect: "manual";
  signal?: Signal;
}

export type Abruf = (url: string, anfrage: HttpAnfrage) => Promise<HttpAntwort>;
type Parameter = Record<string, string | number>;

/** Einzige erlaubte Anfragen. Die Dateisuche verwendet POST, verändert aber nichts. */
const ERLAUBT: { methode: "GET" | "POST"; pfad: RegExp; parameter: string[] }[] = [
  {
    methode: "GET",
    pfad: /^\/4\.0\/purchase\/bills$/,
    parameter: ["bill_date_start", "bill_date_end", "limit", "page", "sort", "order"],
  },
  { methode: "GET", pfad: /^\/3\.0\/files$/, parameter: ["archived_state", "order_by", "offset"] },
  { methode: "POST", pfad: /^\/3\.0\/files\/search$/, parameter: ["archived_state"] },
  { methode: "GET", pfad: /^\/3\.0\/files\/[1-9]\d*\/download$/, parameter: [] },
  { methode: "GET", pfad: /^\/2\.0\/company_profile$/, parameter: [] },
];

export function istErlaubt(methode: string, pfad: string, parameter: string[]): boolean {
  return ERLAUBT.some(
    (e) => e.methode === methode && e.pfad.test(pfad) && parameter.every((p) => e.parameter.includes(p)),
  );
}

export class BexioClient {
  readonly #abruf: Abruf;
  readonly #limiter: RateLimiter;
  readonly #token: string;

  constructor(o: { abruf: Abruf; limiter: RateLimiter; token: string }) {
    this.#abruf = o.abruf;
    this.#limiter = o.limiter;
    this.#token = o.token;
  }

  /** Liefert nur Antworten mit Status 200, alles andere wird zum ExportFehler. */
  async anfrage(
    methode: "GET" | "POST",
    pfad: string,
    o: { parameter?: Parameter; inhalt?: unknown; signal?: Signal } = {},
  ): Promise<HttpAntwort> {
    const parameter = Object.entries(o.parameter ?? {});
    if (!istErlaubt(methode, pfad, parameter.map(([name]) => name))) throw new ExportFehler("gesperrt");
    const abfrage = parameter.map(([n, w]) => `${n}=${encodeURIComponent(w)}`).join("&");
    const url = BEXIO_API + pfad + (abfrage ? `?${abfrage}` : "");
    const anfrage: HttpAnfrage = {
      method: methode,
      headers: { Accept: "application/json", Authorization: `Bearer ${this.#token}` },
      redirect: "manual",
    };
    if (o.inhalt !== undefined) {
      anfrage.headers["Content-Type"] = "application/json";
      anfrage.body = JSON.stringify(o.inhalt);
    }
    if (o.signal) anfrage.signal = o.signal;

    const antwort = await this.#limiter.ausfuehren(async () => {
      try {
        const a = await this.#abruf(url, anfrage);
        if (a.status !== 200) await a.body?.cancel().catch(() => undefined);
        return a;
      } catch {
        pruefeAbbruch(o.signal);
        throw new ExportFehler("netz");
      }
    }, o.signal);

    const { status } = antwort;
    if (status === 200) return antwort;
    if (status === 401) throw new ExportFehler("token");
    if (status === 403) throw new ExportFehler("berechtigung");
    if (status === 404) throw new ExportFehler("nicht_gefunden");
    if (status >= 300 && status < 400) throw new ExportFehler("umleitung");
    throw new ExportFehler("antwort");
  }

  async json(...args: Parameters<BexioClient["anfrage"]>): Promise<{ wert: unknown; antwort: HttpAntwort }> {
    const antwort = await this.anfrage(...args);
    try {
      return { wert: await antwort.json(), antwort };
    } catch {
      pruefeAbbruch(args[2]?.signal);
      throw new ExportFehler("format");
    }
  }
}
