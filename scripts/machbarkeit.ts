// Etappe 0: prüft mit einem persönlichen bexio-Token, ob sich Belege laden lassen.
// Eigenständige Datei ohne Abhängigkeiten. Start: node machbarkeit.ts [von] [bis]
// Ausgegeben werden nur Zähler, Statuscodes, Dateitypen und Hostnamen.

const API = "https://api.bexio.com";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_EINZELSUCHEN = 5;

type Abruf = (url: string, init: RequestInit) => Promise<Response>;

export interface Optionen {
  token: string;
  von: string;
  bis: string;
  log: (zeile: string) => void;
  abruf?: Abruf;
  warte?: (ms: number) => Promise<void>;
}

interface Datei {
  id: number;
  uuid: string;
  size_in_bytes?: number;
  mime_type?: string;
  is_archived?: boolean;
}

/** Fehler mit einem Text, der gefahrlos ausgegeben werden kann. */
class PruefFehler extends Error {}

const STATUS_TEXT: Record<number, string> = {
  401: "Token ungültig oder abgelaufen",
  403: "Token hat dafür keine Berechtigung",
};

function istObjekt(wert: unknown): wert is Record<string, unknown> {
  return typeof wert === "object" && wert !== null && !Array.isArray(wert);
}

/** Fremde Werte nur ausgeben, wenn sie wie ein Dateityp aussehen. */
function dateityp(wert: unknown): string {
  return typeof wert === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(wert) ? wert : "unbekannt";
}

function kopfzahl(antwort: Response, name: string): number | undefined {
  const text = antwort.headers.get(name);
  if (text === null || text.trim() === "") return undefined;
  const zahl = Number(text);
  return Number.isFinite(zahl) && zahl >= 0 ? zahl : undefined;
}

/** Führt alle Prüfungen aus. Ergibt true, wenn ein Beleg vollständig geladen wurde. */
export async function pruefe(o: Optionen): Promise<boolean> {
  const abruf: Abruf = o.abruf ?? fetch;
  const warte = o.warte ?? ((ms: number) => new Promise<void>((ok) => setTimeout(ok, ms)));
  const { log } = o;
  let anfragen = 0;
  let pauseSekunden = 0;
  let limitGemeldet = false;

  async function anfrage(pfad: string, suche?: unknown): Promise<Response> {
    if (pauseSekunden > 0) {
      log(`  Pause ${pauseSekunden} s, Rate-Limit fast erreicht`);
      await warte(pauseSekunden * 1000);
      pauseSekunden = 0;
    }
    anfragen++;
    const init: RequestInit = {
      method: suche === undefined ? "GET" : "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${o.token}`,
        ...(suche === undefined ? {} : { "Content-Type": "application/json" }),
      },
      redirect: "manual",
      signal: AbortSignal.timeout(120_000),
    };
    if (suche !== undefined) init.body = JSON.stringify(suche);
    const antwort = await abruf(API + pfad, init);

    const limit = kopfzahl(antwort, "RateLimit-Limit");
    const rest = kopfzahl(antwort, "RateLimit-Remaining");
    const reset = kopfzahl(antwort, "RateLimit-Reset");
    if (!limitGemeldet) {
      limitGemeldet = true;
      log(`  Rate-Limit: Limit ${limit ?? "fehlt"}, übrig ${rest ?? "fehlt"}, Reset in ${reset ?? "?"} s`);
    }
    if (antwort.status === 429) {
      throw new PruefFehler(`Rate-Limit erreicht (429). Frühestens in ${reset ?? 60} s neu starten.`);
    }
    if (rest !== undefined && rest <= 2) pauseSekunden = (reset ?? 60) + 1;
    return antwort;
  }

  async function json(antwort: Response, zweck: string): Promise<unknown> {
    if (antwort.status !== 200) {
      await antwort.body?.cancel();
      const text = STATUS_TEXT[antwort.status];
      throw new PruefFehler(`${zweck}: Status ${antwort.status}${text ? ` (${text})` : ""}`);
    }
    try {
      return await antwort.json();
    } catch {
      throw new PruefFehler(`${zweck}: Antwort ist kein lesbares JSON`);
    }
  }

  function alsDateien(wert: unknown, zweck: string): Datei[] {
    if (!Array.isArray(wert)) throw new PruefFehler(`${zweck}: unerwartetes Format`);
    return wert.filter(
      (d): d is Datei => istObjekt(d) && Number.isSafeInteger(d.id) && typeof d.uuid === "string",
    );
  }

  log(`Zeitraum ${o.von} bis ${o.bis}`);

  log("1. Lieferantenrechnungen");
  const rechnungen = new Map<string, string[]>();
  let gemeldet = 0;
  for (let seite = 1, seiten = 1; seite <= seiten; seite++) {
    const parameter = new URLSearchParams({
      bill_date_start: o.von,
      bill_date_end: o.bis,
      limit: "500",
      page: String(seite),
      sort: "document_no",
      order: "asc",
    });
    const inhalt = await json(await anfrage(`/4.0/purchase/bills?${parameter}`), "Rechnungen");
    if (!istObjekt(inhalt) || !Array.isArray(inhalt.data) || !istObjekt(inhalt.paging)) {
      throw new PruefFehler("Rechnungen: unerwartetes Format");
    }
    seiten = Number(inhalt.paging.page_count) || 0;
    gemeldet = Number(inhalt.paging.item_count) || 0;
    for (const r of inhalt.data as unknown[]) {
      if (!istObjekt(r) || typeof r.id !== "string") continue;
      const belege = Array.isArray(r.attachment_ids) ? r.attachment_ids : [];
      rechnungen.set(r.id, belege.filter((b): b is string => typeof b === "string" && UUID.test(b)));
    }
  }
  const gesucht = new Set([...rechnungen.values()].flat().map((u) => u.toLowerCase()));
  const ohneBeleg = [...rechnungen.values()].filter((b) => b.length === 0).length;
  log(`  Geladen ${rechnungen.size}, von bexio gemeldet ${gemeldet}`);
  log(`  Zugeordnete Belege ${gesucht.size}, Rechnungen ohne Beleg ${ohneBeleg}`);

  log("2. Firmenprofil");
  const profil = await anfrage("/2.0/company_profile");
  await profil.body?.cancel();
  log(`  Status ${profil.status}${profil.status === 200 ? ", lesbar" : ", nicht lesbar (nicht zwingend nötig)"}`);

  if (gesucht.size === 0) {
    log("ERGEBNIS: Im Zeitraum gibt es keine Belege. Bitte mit einem anderen Zeitraum wiederholen.");
    return false;
  }

  log("3. Dateiliste (archived_state=all)");
  const gefunden = new Map<string, Datei>();
  let versatz = 0;
  let listenseiten = 0;
  let total: number | undefined;
  while (gefunden.size < gesucht.size) {
    const antwort = await anfrage(`/3.0/files?archived_state=all&order_by=id_desc&offset=${versatz}`);
    total = kopfzahl(antwort, "X-Total-Count") ?? total;
    const roh = await json(antwort, "Dateiliste");
    const dateien = alsDateien(roh, "Dateiliste");
    listenseiten++;
    if (dateien.length === 0) break;
    versatz += (roh as unknown[]).length;
    for (const d of dateien) {
      const uuid = d.uuid.toLowerCase();
      if (gesucht.has(uuid)) gefunden.set(uuid, d);
    }
    if (total !== undefined && versatz >= total) break;
  }
  const archiviert = [...gefunden.values()].filter((d) => d.is_archived === true).length;
  log(`  Durchsucht ${versatz} Dateien auf ${listenseiten} Seiten, total laut bexio ${total ?? "unbekannt"}`);
  log(`  Belege gefunden ${gefunden.size} von ${gesucht.size}, davon archiviert ${archiviert}`);

  log("4. Dateisuche per UUID");
  const sucheNach = async (uuid: string): Promise<Datei | undefined> => {
    const antwort = await anfrage("/3.0/files/search?archived_state=all", [
      { field: "uuid", value: uuid, criteria: "=" },
    ]);
    return alsDateien(await json(antwort, "Dateisuche"), "Dateisuche").find(
      (d) => d.uuid.toLowerCase() === uuid,
    );
  };
  const fehlend = [...gesucht].filter((u) => !gefunden.has(u));
  const stichprobe = fehlend.length > 0 ? fehlend.slice(0, MAX_EINZELSUCHEN) : [...gesucht].slice(0, 1);
  let treffer = 0;
  try {
    for (const uuid of stichprobe) {
      const datei = await sucheNach(uuid);
      if (!datei) continue;
      treffer++;
      gefunden.set(uuid, datei);
    }
    const art = fehlend.length > 0 ? "in der Liste fehlende" : "bereits bekannte";
    log(`  ${treffer} von ${stichprobe.length} gefunden (${art} Belege)`);
  } catch (fehler) {
    // Ohne Suche geht es über die Liste weiter, ausser beim Rate-Limit.
    if (!(fehler instanceof PruefFehler) || fehler.message.includes("429")) throw fehler;
    log(`  ${fehler.message}`);
  }

  log("5. Download eines Belegs");
  const datei = [...gefunden.values()][0];
  if (!datei) throw new PruefFehler("Kein Beleg konnte einer file_id zugeordnet werden");
  const download = await anfrage(`/3.0/files/${datei.id}/download`);
  if (download.status >= 300 && download.status < 400) {
    const ziel = download.headers.get("Location");
    await download.body?.cancel();
    const host = ziel && URL.canParse(ziel, API) ? new URL(ziel, API).hostname : "unbekannt";
    throw new PruefFehler(`Download leitet um auf Host ${host}. Nicht gefolgt, Entscheid nötig (N-04).`);
  }
  if (download.status !== 200) {
    await download.body?.cancel();
    throw new PruefFehler(`Download: Status ${download.status}`);
  }
  let bytes = 0;
  if (download.body) for await (const teil of download.body) bytes += teil.byteLength;
  const erwartet = datei.size_in_bytes;
  const vollstaendig = bytes > 0 && bytes === erwartet;
  log(`  Dateityp ${dateityp(datei.mime_type)}, Antworttyp ${dateityp(download.headers.get("Content-Type")?.split(";")[0])}`);
  log(`  ${bytes} Bytes geladen, erwartet ${typeof erwartet === "number" ? erwartet : "unbekannt"}`);

  log(`Anfragen insgesamt: ${anfragen}`);
  const offen = gesucht.size - gefunden.size;
  if (!vollstaendig) log("ERGEBNIS: Download möglich, aber die Grösse stimmt nicht überein.");
  else if (offen > 0) log(`ERGEBNIS: Download funktioniert, aber ${offen} Belege sind nicht zugeordnet.`);
  else log("ERGEBNIS: Alles in Ordnung, Belege lassen sich laden.");
  return vollstaendig;
}

/** Text für unerwartete Fehler. Fremde Meldungen werden nie ausgegeben. */
export function fehlertext(fehler: unknown): string {
  if (fehler instanceof PruefFehler) return fehler.message;
  if (!(fehler instanceof Error)) return "Unbekannter Fehler";
  const code = istObjekt(fehler.cause) ? fehler.cause.code : undefined;
  return `Technischer Fehler: ${fehler.name}${typeof code === "string" ? ` (${code})` : ""}`;
}

export function istDatum(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const datum = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(datum.getTime()) && datum.toISOString().startsWith(text);
}

/** Vormonat als Standardzeitraum. */
export function vormonat(heute: Date): [string, string] {
  const tag = (d: Date) => d.toISOString().slice(0, 10);
  const jahr = heute.getFullYear();
  const monat = heute.getMonth();
  return [tag(new Date(Date.UTC(jahr, monat - 1, 1))), tag(new Date(Date.UTC(jahr, monat, 0)))];
}

function liesVerdeckt(frage: string): Promise<string> {
  const { stdin, stdout } = process;
  stdout.write(frage);
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  return new Promise((fertig) => {
    let text = "";
    const beiEingabe = (stueck: string) => {
      for (const zeichen of stueck) {
        if (zeichen === "\u0003" || zeichen === "\r" || zeichen === "\n") {
          stdin.off("data", beiEingabe);
          stdin.setRawMode(false);
          stdin.pause();
          stdout.write("\n");
          if (zeichen === "\u0003") process.exit(130);
          return fertig(text);
        }
        if (zeichen === "\u007f" || zeichen === "\b") text = text.slice(0, -1);
        else text += zeichen;
      }
    };
    stdin.on("data", beiEingabe);
  });
}

async function start(): Promise<number> {
  if (process.env.CODESPACES === "true") {
    console.error("Bitte auf dem eigenen Gerät ausführen, nicht im Codespace. Der Token hat Vollzugriff.");
    return 2;
  }
  if (!process.stdin.isTTY) {
    console.error("Bitte direkt in einem Terminal starten, damit der Token verdeckt eingegeben werden kann.");
    return 2;
  }
  const standard = vormonat(new Date());
  const von = process.argv[2] ?? standard[0];
  const bis = process.argv[3] ?? (process.argv[2] ? "" : standard[1]);
  if (!istDatum(von) || !istDatum(bis) || von > bis) {
    console.error("Aufruf: node machbarkeit.ts 2026-11-01 2026-11-30");
    return 2;
  }
  const eingabe = await liesVerdeckt("bexio-Token einfügen (bleibt unsichtbar), dann Enter: ");
  // Terminals umrahmen eingefügten Text teils mit Steuerfolgen.
  const token = eingabe.replace(/\u001b\[20[01]~/g, "").trim();
  if (!/^[\x21-\x7e]+$/.test(token)) {
    console.error("Der Token ist leer oder enthält unzulässige Zeichen.");
    return 2;
  }
  try {
    return (await pruefe({ token, von, bis, log: console.log })) ? 0 : 1;
  } catch (fehler) {
    console.log(`ERGEBNIS: Abgebrochen. ${fehlertext(fehler)}`);
    return 1;
  }
}

if (import.meta.main) process.exitCode = await start();
