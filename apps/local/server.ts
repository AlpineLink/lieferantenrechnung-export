import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { ExportFehler, istObjekt } from "../../packages/core/typen.ts";

const ADRESSE = "127.0.0.1";
const MAX_INHALT = 2 * 1024 * 1024;
const WURZEL = new URL("../../", import.meta.url);

/** Feste Liste, damit kein Pfad aus der Anfrage im Dateisystem landet. */
const KERN = ["bills", "meldungen", "naming", "typen", "zeitraum"].map((n) => `/packages/core/${n}.js`);
const STATISCH: ReadonlyMap<string, [datei: string, typ: string]> = new Map([
  ["/", ["ui/index.html", "text/html; charset=utf-8"]],
  ["/ui/style.css", ["ui/style.css", "text/css; charset=utf-8"]],
  ...["/ui/app.js", "/ui/texte.js", ...KERN].map(
    (pfad): [string, [string, string]] => [pfad, [pfad.slice(1), "text/javascript; charset=utf-8"]],
  ),
]);

const KOPF = {
  "Cache-Control": "no-store",
  "Content-Security-Policy":
    "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; " +
    "base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

export type Endpunkte = Record<string, (inhalt: Record<string, unknown>) => Promise<object>>;

/** Fehler in der Anfrage der Oberfläche. Der Code wird dort in einen Text übersetzt. */
export class AnfrageFehler extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

export interface LokalerServer {
  ursprung: string;
  schluessel: string;
  /** Adresse zum Öffnen. Das Fragment wird vom Browser nie übertragen. */
  startadresse: string;
  adresse: string;
  schliesse(): Promise<void>;
}

async function liesInhalt(anfrage: IncomingMessage): Promise<Record<string, unknown>> {
  if (anfrage.headers["content-type"] !== "application/json") throw new AnfrageFehler(415, "format");
  const teile: Buffer[] = [];
  let laenge = 0;
  for await (const teil of anfrage as AsyncIterable<Buffer>) {
    laenge += teil.byteLength;
    if (laenge > MAX_INHALT) throw new AnfrageFehler(413, "format");
    teile.push(teil);
  }
  try {
    const wert: unknown = JSON.parse(Buffer.concat(teile).toString("utf8"));
    if (istObjekt(wert)) return wert;
  } catch {
    // Unten einheitlich behandelt.
  }
  throw new AnfrageFehler(400, "format");
}

export async function starteServer(endpunkte: Endpunkte, beiAktivitaet: () => void): Promise<LokalerServer> {
  const schluessel = randomBytes(32).toString("base64url");
  const erwartet = Buffer.from(schluessel);
  let host = "";

  const schluesselStimmt = (wert: unknown): boolean => {
    const erhalten = Buffer.from(typeof wert === "string" ? wert : "");
    return erhalten.length === erwartet.length && timingSafeEqual(erhalten, erwartet);
  };

  const bearbeite = async (anfrage: IncomingMessage, antwort: ServerResponse): Promise<void> => {
    const { headers } = anfrage;
    const methode = anfrage.method ?? "";
    const pfad = (anfrage.url ?? "").split("?")[0] ?? "";
    // Der Host-Vergleich verhindert Zugriffe über umgebogene Domains (DNS-Rebinding).
    if (headers.host !== host) throw new AnfrageFehler(403, "abgelehnt");

    if (!pfad.startsWith("/api/")) {
      const eintrag = STATISCH.get(pfad);
      if (!eintrag || methode !== "GET") throw new AnfrageFehler(404, "unbekannt");
      const inhalt = await readFile(new URL(eintrag[0], WURZEL));
      antwort.writeHead(200, { ...KOPF, "Content-Type": eintrag[1] }).end(inhalt);
      return;
    }

    const { origin } = headers;
    const fremd = origin === undefined ? methode !== "GET" : origin !== `http://${host}`;
    const seite = headers["sec-fetch-site"];
    if (fremd || (seite !== undefined && seite !== "same-origin")) throw new AnfrageFehler(403, "abgelehnt");
    if (!schluesselStimmt(headers["x-sitzung"])) throw new AnfrageFehler(403, "sitzung");
    const name = `${methode} ${pfad}`;
    const endpunkt = Object.hasOwn(endpunkte, name) ? endpunkte[name] : undefined;
    if (!endpunkt) throw new AnfrageFehler(404, "unbekannt");
    beiAktivitaet();
    sende(antwort, 200, await endpunkt(methode === "POST" ? await liesInhalt(anfrage) : {}));
  };

  const sende = (antwort: ServerResponse, status: number, inhalt: object) => {
    antwort.writeHead(status, { ...KOPF, "Content-Type": "application/json; charset=utf-8" });
    antwort.end(JSON.stringify(inhalt));
  };

  const server = createServer((anfrage, antwort) => {
    bearbeite(anfrage, antwort).catch((fehler: unknown) => {
      if (antwort.headersSent) return void antwort.destroy();
      // Nur Codes weitergeben, nie Meldungen: Sie könnten Rechnungsdaten enthalten.
      if (fehler instanceof AnfrageFehler) sende(antwort, fehler.status, { fehler: fehler.code });
      else if (fehler instanceof ExportFehler) sende(antwort, 502, { fehler: fehler.code });
      else sende(antwort, 500, { fehler: "intern" });
    });
  });
  // Antworten können wegen einer Pause beim Rate-Limit länger dauern.
  server.requestTimeout = 0;
  await new Promise<void>((bereit, fehler) => {
    server.once("error", fehler);
    server.listen(0, ADRESSE, bereit);
  });
  const { port, address } = server.address() as AddressInfo;
  host = `${ADRESSE}:${port}`;
  const ursprung = `http://${host}`;
  return {
    ursprung,
    schluessel,
    startadresse: `${ursprung}/#${schluessel}`,
    adresse: address,
    schliesse: () =>
      new Promise((fertig) => {
        server.close(() => fertig());
        server.closeAllConnections();
      }),
  };
}
