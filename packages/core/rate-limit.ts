import { ExportFehler, pruefeAbbruch, type Signal } from "./typen.ts";

interface Antwort {
  status: number;
  headers: { get(name: string): string | null };
}

export interface Zeit {
  jetzt(): number;
  /** Muss bei Abbruch vorzeitig zurückkehren oder fehlschlagen. */
  warte(ms: number, signal?: Signal): Promise<void>;
}

/** So viele Anfragen bleiben für andere Programme derselben Firma frei. */
const RESERVE = 5;
const OHNE_HEADER_SEKUNDEN = 60;
const MAX_VERSUCHE = 3;

function kopfzahl(antwort: Antwort, name: string): number | null {
  const text = antwort.headers.get(name);
  if (text === null || text.trim() === "") return null;
  const zahl = Number(text);
  return Number.isFinite(zahl) && zahl >= 0 ? zahl : null;
}

/** Stellt Anfragen nacheinander und pausiert, bevor bexio sperrt. */
export class RateLimiter {
  readonly #zeit: Zeit;
  #gesperrtBis = 0;
  #letzte: Promise<unknown> = Promise.resolve();

  constructor(zeit: Zeit) {
    this.#zeit = zeit;
  }

  /** Verbleibende Pause in Sekunden, 0 ohne Pause. */
  get pause(): number {
    return Math.max(0, Math.ceil((this.#gesperrtBis - this.#zeit.jetzt()) / 1000));
  }

  ausfuehren<A extends Antwort>(anfrage: () => Promise<A>, signal?: Signal): Promise<A> {
    const lauf = this.#letzte.then(() => this.#versuche(anfrage, signal));
    this.#letzte = lauf.catch(() => undefined);
    return lauf;
  }

  async #versuche<A extends Antwort>(anfrage: () => Promise<A>, signal?: Signal): Promise<A> {
    for (let versuch = 1; ; versuch++) {
      pruefeAbbruch(signal);
      while (this.#gesperrtBis > this.#zeit.jetzt()) {
        await this.#zeit.warte(this.#gesperrtBis - this.#zeit.jetzt(), signal);
        pruefeAbbruch(signal);
      }
      const antwort = await anfrage();
      const rest = kopfzahl(antwort, "RateLimit-Remaining");
      if (antwort.status === 429 || (rest !== null && rest <= RESERVE)) {
        const sekunden = kopfzahl(antwort, "RateLimit-Reset") ?? OHNE_HEADER_SEKUNDEN;
        this.#gesperrtBis = this.#zeit.jetzt() + (sekunden + 1) * 1000;
      }
      if (antwort.status !== 429) return antwort;
      if (versuch >= MAX_VERSUCHE) throw new ExportFehler("limit");
    }
  }
}
