import { type Abruf, BEXIO_API, BexioClient } from "../../packages/core/bexio-client.ts";
import { ladeRechnungen, statusgruppe, STATUSGRUPPEN, type Statusgruppe } from "../../packages/core/bills.ts";
import { ordneDateienZu, sucheDatei } from "../../packages/core/files.ts";
import { istVorlage } from "../../packages/core/naming.ts";
import { RateLimiter, type Zeit } from "../../packages/core/rate-limit.ts";
import { type Datei, ExportFehler, istObjekt, type Rechnung } from "../../packages/core/typen.ts";
import { istDatum } from "../../packages/core/zeitraum.ts";
import { neuerUnterordner, pruefeZielordner } from "./dateiausgabe.ts";
import {
  type Einstellungen, einstellungsordner, HAFTUNG_VERSION, ladeEinstellungen, speichereEinstellungen,
} from "./einstellungen.ts";
import { Export } from "./export.ts";
import { AnfrageFehler, type Endpunkte, type LokalerServer, starteServer } from "./server.ts";

const LEERE_UUID = "00000000-0000-4000-8000-000000000000";
const RUHEZEIT_MS = 30 * 60 * 1000;

const bexioAbruf: Abruf = async (url, anfrage) => {
  if (new URL(url).origin !== BEXIO_API) throw new ExportFehler("gesperrt");
  return (await fetch(url, anfrage as RequestInit)) as unknown as Awaited<ReturnType<Abruf>>;
};

const echteZeit: Zeit = {
  jetzt: () => performance.now(),
  warte: (ms, signal) =>
    new Promise((fertig) => {
      const s = signal as AbortSignal | undefined;
      const ende = () => {
        clearTimeout(uhr);
        s?.removeEventListener("abort", ende);
        fertig();
      };
      const uhr = setTimeout(ende, ms);
      s?.addEventListener("abort", ende);
      if (s?.aborted) ende();
    }),
};

interface Vorschau {
  von: string;
  bis: string;
  rechnungen: Rechnung[];
  dateien: Map<string, Datei>;
}

interface Verbindung {
  client: BexioClient;
  firma: string | null;
  abbruch: AbortController;
}

export interface Programm {
  server: LokalerServer;
  /** Wird erfüllt, sobald das Programm vollständig beendet ist. */
  beendet: Promise<void>;
  beende(): Promise<void>;
}

/** Die Optionen dienen nur den Tests. Das Programm selbst verwendet immer die Standardwerte. */
export async function starteProgramm(
  o: { abruf?: Abruf; zeit?: Zeit; konfigOrdner?: string; ruhezeitMs?: number } = {},
): Promise<Programm> {
  const zeit = o.zeit ?? echteZeit;
  const abruf = o.abruf ?? bexioAbruf;
  const konfigOrdner = o.konfigOrdner ?? einstellungsordner();
  const ruhezeit = o.ruhezeitMs ?? RUHEZEIT_MS;
  let einstellungen = await ladeEinstellungen(konfigOrdner);
  // Bleibt über einen Token-Wechsel bestehen, weil das Limit pro Firma gilt.
  const limiter = new RateLimiter(zeit);
  let verbindung: Verbindung | null = null;
  let vorschau: Vorschau | null = null;
  let lauf: Export | null = null;
  let startet = false;

  const merke = async (neu: Partial<Einstellungen>) => {
    einstellungen = { ...einstellungen, ...neu };
    // Nicht speicherbare Einstellungen sollen den Export nicht verhindern.
    await speichereEinstellungen(konfigOrdner, einstellungen).catch(() => undefined);
  };
  const verbunden = (): Verbindung => {
    if (!verbindung) throw new AnfrageFehler(409, "nicht_verbunden");
    return verbindung;
  };
  const keinExport = () => {
    if (startet || lauf?.laeuft) throw new AnfrageFehler(409, "export_laeuft");
  };
  const vergiss = async () => {
    verbindung?.abbruch.abort();
    verbindung = null;
    vorschau = null;
    const alter = lauf;
    lauf = null;
    await alter?.abbrechen();
  };

  const endpunkte: Endpunkte = {
    "GET /api/zustand": async () => ({
      haftungBestaetigt: einstellungen.haftungVersion >= HAFTUNG_VERSION,
      verbunden: verbindung !== null,
      firma: verbindung?.firma ?? null,
      vorlage: einstellungen.vorlage,
      zielordner: einstellungen.zielordner,
      export: lauf?.stand ?? null,
    }),

    "POST /api/haftung": async () => {
      await merke({ haftungVersion: HAFTUNG_VERSION });
      return {};
    },

    "POST /api/token": async (inhalt) => {
      if (einstellungen.haftungVersion < HAFTUNG_VERSION) throw new AnfrageFehler(409, "haftung");
      keinExport();
      const token = typeof inhalt.token === "string" ? inhalt.token.trim() : "";
      if (!/^[\x21-\x7e]{1,8192}$/.test(token)) throw new AnfrageFehler(400, "token_format");
      await vergiss();
      const abbruch = new AbortController();
      const { signal } = abbruch;
      const client = new BexioClient({ abruf, limiter, token });
      await client.json("GET", "/4.0/purchase/bills", { parameter: { limit: 1 }, signal });
      await sucheDatei(client, LEERE_UUID, signal);
      let firma: string | null = null;
      try {
        const { wert } = await client.json("GET", "/2.0/company_profile", { signal });
        const profil: unknown = Array.isArray(wert) ? wert[0] : null;
        if (istObjekt(profil) && typeof profil.name === "string") firma = profil.name;
      } catch {
        // Der Firmenname ist nur eine Anzeige.
      }
      verbindung = { client, firma, abbruch };
      return { firma };
    },

    "POST /api/token/vergessen": async () => {
      await vergiss();
      return {};
    },

    "POST /api/vorschau": async (inhalt) => {
      const v = verbunden();
      keinExport();
      const { von, bis, gruppen } = inhalt;
      if (!istDatum(von) || !istDatum(bis) || von > bis) throw new AnfrageFehler(400, "zeitraum");
      if (!Array.isArray(gruppen) || !gruppen.every((g) => (STATUSGRUPPEN as readonly unknown[]).includes(g))) {
        throw new AnfrageFehler(400, "status");
      }
      vorschau = null;
      const { signal } = v.abbruch;
      const rechnungen = (await ladeRechnungen(v.client, { von, bis, signal })).filter((r) =>
        (gruppen as Statusgruppe[]).includes(statusgruppe(r)),
      );
      const dateien = await ordneDateienZu(v.client, rechnungen.flatMap((r) => r.belege), signal);
      if (verbindung !== v) throw new AnfrageFehler(409, "nicht_verbunden");
      vorschau = { von, bis, rechnungen, dateien };
      return { rechnungen, dateien: [...dateien.values()] };
    },

    "POST /api/export": async (inhalt) => {
      const v = verbunden();
      keinExport();
      if (!vorschau) throw new AnfrageFehler(409, "keine_vorschau");
      const { auswahl, vorlage, zielordner } = inhalt;
      if (!istVorlage(vorlage)) throw new AnfrageFehler(400, "vorlage");
      const ids = new Set(Array.isArray(auswahl) ? (auswahl as unknown[]) : []);
      const { von, bis, dateien, rechnungen: alle } = vorschau;
      const rechnungen = alle.filter((r) => ids.has(r.id));
      if (rechnungen.length === 0 || rechnungen.length !== ids.size) throw new AnfrageFehler(400, "auswahl");
      startet = true;
      try {
        const basis = typeof zielordner === "string" ? await pruefeZielordner(zielordner) : null;
        if (!basis) throw new AnfrageFehler(400, "zielordner");
        const ordner = await neuerUnterordner(basis, `Lieferantenrechnungen_${von}_bis_${bis}`);
        await merke({
          vorlage: { bausteine: vorlage.bausteine, trennzeichen: vorlage.trennzeichen }, zielordner: basis,
        });
        if (verbindung !== v) throw new AnfrageFehler(409, "nicht_verbunden");
        lauf = new Export({ client: v.client, rechnungen, dateien, vorlage, ordner });
        lauf.start();
        return lauf.stand;
      } finally {
        startet = false;
      }
    },

    "GET /api/export": async () => ({ ...(lauf?.stand ?? {}), pause: limiter.pause }),

    "POST /api/export/abbrechen": async () => {
      await lauf?.abbrechen();
      return lauf?.stand ?? {};
    },

    "POST /api/export/wiederholen": async (inhalt) => {
      verbunden();
      keinExport();
      const schluessel = new Set(Array.isArray(inhalt.schluessel) ? (inhalt.schluessel as string[]) : []);
      if (!lauf?.wiederhole(schluessel)) throw new AnfrageFehler(400, "auswahl");
      return lauf.stand;
    },

    "POST /api/beenden": async () => {
      // Zuerst antworten, dann beenden.
      setTimeout(() => void beende(), 100);
      return {};
    },
  };

  let ruheUhr: NodeJS.Timeout | undefined;
  const aktiv = () => {
    clearTimeout(ruheUhr);
    ruheUhr = setTimeout(() => (lauf?.laeuft ? aktiv() : void beende()), ruhezeit);
  };

  const server = await starteServer(endpunkte, aktiv);
  aktiv();

  const ende = Promise.withResolvers<void>();
  let endet = false;
  const beende = async () => {
    if (!endet) {
      endet = true;
      clearTimeout(ruheUhr);
      await vergiss();
      await server.schliesse();
      clearTimeout(ruheUhr);
      ende.resolve();
    }
    return ende.promise;
  };
  return { server, beendet: ende.promise, beende };
}
