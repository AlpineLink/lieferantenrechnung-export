import type { BexioClient } from "../../packages/core/bexio-client.ts";
import { type CsvZeile, erstelleCsv } from "../../packages/core/csv.ts";
import { ordneDateienZu } from "../../packages/core/files.ts";
import {
  belegSchluessel, CSV_NAME, Namensregister, planeNamen, type Vorlage,
} from "../../packages/core/naming.ts";
import {
  type Datei, ExportFehler, type Fehlercode, pruefeAbbruch, type Rechnung,
} from "../../packages/core/typen.ts";
import { entferneTeildateien, schreibeCsv, speichereBeleg } from "./dateiausgabe.ts";

interface Position {
  schluessel: string;
  rechnung: Rechnung;
  uuid: string;
  name: string | null;
  fehler: Fehlercode | null;
  erledigt: boolean;
}

export interface Exportstand {
  laeuft: boolean;
  abgebrochen: boolean;
  ordner: string;
  total: number;
  erledigt: number;
  geladen: number;
  rechnungen: number;
  ohneBeleg: number;
  /** Fehler beim Schreiben der CSV. */
  csvFehler: Fehlercode | null;
  fehler: { schluessel: string; belegnr: string; lieferant: string; code: Fehlercode }[];
}

/** Bei diesen Fehlern scheitern auch alle weiteren Belege. */
const STOPP: ReadonlySet<Fehlercode> = new Set(["token", "limit", "speicher_voll", "abgebrochen"]);

const code = (fehler: unknown): Fehlercode => (fehler instanceof ExportFehler ? fehler.code : "speichern");

export class Export {
  readonly ordner: string;
  readonly #client: BexioClient;
  readonly #rechnungen: Rechnung[];
  readonly #dateien: Map<string, Datei>;
  readonly #vorlage: Vorlage;
  readonly #register = new Namensregister();
  readonly #positionen: Position[];
  readonly #namen: Map<string, string>;
  #aktuell: Position[] = [];
  #abbruch = new AbortController();
  #laeuft = false;
  #csvFehler: Fehlercode | null = null;
  #ende: Promise<void> = Promise.resolve();

  constructor(o: {
    client: BexioClient; rechnungen: Rechnung[]; dateien: Map<string, Datei>; vorlage: Vorlage; ordner: string;
  }) {
    this.#client = o.client;
    this.#rechnungen = o.rechnungen;
    this.#dateien = new Map(o.dateien);
    this.#vorlage = o.vorlage;
    this.ordner = o.ordner;
    this.#namen = planeNamen(o.rechnungen, o.dateien, o.vorlage, this.#register);
    this.#positionen = o.rechnungen.flatMap((rechnung) =>
      rechnung.belege.map((uuid) => ({
        schluessel: belegSchluessel(rechnung.id, uuid), rechnung, uuid, name: null, fehler: null, erledigt: false,
      })),
    );
  }

  get laeuft(): boolean {
    return this.#laeuft;
  }

  get stand(): Exportstand {
    return {
      laeuft: this.#laeuft,
      abgebrochen: this.#abbruch.signal.aborted,
      ordner: this.ordner,
      total: this.#aktuell.length,
      erledigt: this.#aktuell.filter((p) => p.erledigt).length,
      geladen: this.#positionen.filter((p) => p.name !== null).length,
      rechnungen: this.#rechnungen.length,
      ohneBeleg: this.#rechnungen.filter((r) => r.belege.length === 0).length,
      csvFehler: this.#csvFehler,
      fehler: this.#positionen.flatMap((p) =>
        p.fehler
          ? [{ schluessel: p.schluessel, belegnr: p.rechnung.belegnr, lieferant: p.rechnung.lieferant, code: p.fehler }]
          : [],
      ),
    };
  }

  start(): void {
    this.#beginne(this.#positionen);
  }

  /** Wiederholt fehlgeschlagene Belege. Ergibt false, wenn es nichts zu tun gibt. */
  wiederhole(schluessel: ReadonlySet<string>): boolean {
    const auswahl = this.#positionen.filter((p) => p.fehler !== null && schluessel.has(p.schluessel));
    if (this.#laeuft || auswahl.length === 0) return false;
    this.#beginne(auswahl);
    return true;
  }

  async abbrechen(): Promise<void> {
    if (this.#laeuft) this.#abbruch.abort();
    await this.#ende;
  }

  #beginne(positionen: Position[]): void {
    this.#abbruch = new AbortController();
    this.#laeuft = true;
    this.#aktuell = positionen;
    for (const p of positionen) {
      p.fehler = null;
      p.erledigt = false;
    }
    this.#ende = this.#lauf(positionen).finally(() => {
      this.#laeuft = false;
    });
  }

  async #lauf(positionen: Position[]): Promise<void> {
    let stopp: Fehlercode | null = null;
    for (const p of positionen) {
      if (stopp === null) {
        try {
          p.name = await this.#lade(p);
        } catch (fehler) {
          p.fehler = code(fehler);
          if (STOPP.has(p.fehler)) stopp = p.fehler;
        }
      } else {
        p.fehler = stopp;
      }
      p.erledigt = true;
    }
    await entferneTeildateien(this.ordner);
    try {
      await schreibeCsv(this.ordner, CSV_NAME, erstelleCsv(this.#csvZeilen()));
      this.#csvFehler = null;
    } catch (fehler) {
      this.#csvFehler = code(fehler);
    }
  }

  async #lade(p: Position): Promise<string> {
    const { signal } = this.#abbruch;
    pruefeAbbruch(signal);
    let datei = this.#dateien.get(p.uuid);
    if (!datei) {
      datei = (await ordneDateienZu(this.#client, [p.uuid], signal)).get(p.uuid);
      if (!datei) throw new ExportFehler("nicht_gefunden");
      this.#dateien.set(p.uuid, datei);
    }
    let name = this.#namen.get(p.schluessel);
    if (!name) {
      const einzeln = { ...p.rechnung, belege: [p.uuid] };
      name = planeNamen([einzeln], this.#dateien, this.#vorlage, this.#register).get(p.schluessel);
      if (!name) throw new ExportFehler("nicht_gefunden");
      this.#namen.set(p.schluessel, name);
    }
    const antwort = await this.#client.anfrage("GET", `/3.0/files/${datei.id}/download`, { signal });
    if (!antwort.body) throw new ExportFehler("groesse");
    return speichereBeleg({ ordner: this.ordner, name, strom: antwort.body, groesse: datei.groesse, signal });
  }

  #csvZeilen(): CsvZeile[] {
    const jeRechnung = Map.groupBy(this.#positionen, (p) => p.rechnung.id);
    return this.#rechnungen.map((rechnung) => {
      const positionen = jeRechnung.get(rechnung.id) ?? [];
      return {
        rechnung,
        dateinamen: positionen.flatMap((p) => (p.name === null ? [] : [p.name])),
        fehler: positionen.flatMap((p) => (p.fehler === null ? [] : [p.fehler])),
      };
    });
  }
}
