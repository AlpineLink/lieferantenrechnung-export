import type { Exportstand } from "./typen.ts";
import { STANDARDGRUPPEN, statusgruppe, STATUSGRUPPEN } from "../packages/core/bills.ts";
import {
  type Baustein, BAUSTEINE, belegSchluessel, planeNamen, TRENNZEICHEN, type Trennzeichen, type Vorlage,
} from "../packages/core/naming.ts";
import type { Datei, Rechnung } from "../packages/core/typen.ts";
import { SCHNELLWAHL, zeitraum } from "../packages/core/zeitraum.ts";
import * as T from "./texte.ts";

interface Zustand {
  haftungBestaetigt: boolean;
  verbunden: boolean;
  firma: string | null;
  vorlage: Vorlage;
  zielordner: string;
  export: Exportstand | null;
}

class ApiFehler extends Error {}

function el<E extends HTMLElement = HTMLElement>(id: string): E {
  const element = document.getElementById(id);
  if (!element) throw new Error(id);
  return element as E;
}

/** Erzeugt Elemente ausschliesslich mit Textinhalt, nie mit HTML. */
function neu<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", klasse = ""): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  if (klasse) element.className = klasse;
  return element;
}

function knopf(text: string, beiKlick: () => void, label = ""): HTMLButtonElement {
  const k = neu("button", text);
  k.type = "button";
  if (label) k.setAttribute("aria-label", label);
  k.addEventListener("click", beiKlick);
  return k;
}

// Der Sitzungsschlüssel (nicht der Token) überlebt so ein Neuladen des Tabs.
if (location.hash.length > 1) {
  sessionStorage.setItem("sitzung", location.hash.slice(1));
  history.replaceState(null, "", "/");
}
const sitzung = sessionStorage.getItem("sitzung") ?? "";

async function api<A = object>(methode: "GET" | "POST", pfad: string, inhalt: object = {}): Promise<A> {
  let antwort: Response;
  try {
    antwort = await fetch(`/api/${pfad}`, {
      method: methode,
      headers: { "X-Sitzung": sitzung, ...(methode === "POST" ? { "Content-Type": "application/json" } : {}) },
      ...(methode === "POST" ? { body: JSON.stringify(inhalt) } : {}),
    });
  } catch {
    throw new ApiFehler("verbindung");
  }
  const wert = (await antwort.json().catch(() => ({}))) as A & { fehler?: string };
  if (!antwort.ok) throw new ApiFehler(wert.fehler ?? "intern");
  return wert;
}

const ANSICHTEN = ["haftung", "token", "auswahl", "vorschau", "export", "ende"] as const;
type Ansicht = (typeof ANSICHTEN)[number];

function zeige(...sichtbar: Ansicht[]): void {
  for (const a of ANSICHTEN) el(`s-${a}`).hidden = !sichtbar.includes(a);
  const verbunden = !sichtbar.some((a) => a === "haftung" || a === "token" || a === "ende");
  el("vergessen").hidden = !verbunden;
  el("firma").hidden = !verbunden;
  el("beenden").hidden = sichtbar.includes("ende");
  const letzte = sichtbar.at(-1);
  if (letzte) el(`h-${letzte}`).focus();
}

function melde(text: string | null): void {
  el("meldung").textContent = text ?? "";
  el("meldung").hidden = text === null;
}

/** Führt eine Aktion aus, sperrt solange den Knopf und zeigt Fehler an. */
async function fuehreAus(k: HTMLButtonElement | null, aktion: () => Promise<void>): Promise<void> {
  melde(null);
  const beschriftung = k?.textContent ?? "";
  if (k) {
    k.disabled = true;
    k.textContent = T.LADEN;
  }
  try {
    await aktion();
  } catch (fehler) {
    const code = fehler instanceof ApiFehler ? fehler.message : "intern";
    if (code === "nicht_verbunden" || (code === "token" && el("s-token").hidden)) {
      await api("POST", "token/vergessen").catch(() => undefined);
      leereVorschau();
      zeige("token");
    }
    melde(`${T.fehlertext(code)}.`);
  } finally {
    if (k) {
      k.disabled = false;
      k.textContent = beschriftung;
    }
  }
}

function beiFormular(id: string, aktion: () => Promise<void>): void {
  const formular = el<HTMLFormElement>(id);
  formular.addEventListener("submit", (e) => {
    e.preventDefault();
    void fuehreAus(formular.querySelector<HTMLButtonElement>("button.haupt"), aktion);
  });
}

// --- Zustand der Seite ---

let vorlage: Vorlage;
let rechnungen: Rechnung[] = [];
let dateien = new Map<string, Datei>();
let abgewaehlt = new Set<string>();

const gewaehlte = () => rechnungen.filter((r) => !abgewaehlt.has(r.id));
const datumText = (d: string) => d.split("-").reverse().join(".");
const betragText = (b: number) => b.toLocaleString("de-CH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function leereVorschau(): void {
  rechnungen = [];
  dateien = new Map();
  abgewaehlt = new Set();
  el("zeilen").replaceChildren();
  el("zahlen").replaceChildren();
  el("beispiel").textContent = "";
}

function zeigeFirma(firma: string | null): void {
  el("firma").textContent = firma ? T.verbundenMit(firma) : T.VERBUNDEN;
}

// --- Vorschau ---

function zeichneBausteine(fokus?: string): void {
  const verschiebe = (von: number, nach: number, ziel: string) => {
    const bausteine = [...vorlage.bausteine];
    bausteine.splice(nach, 0, ...bausteine.splice(von, 1));
    vorlage = { ...vorlage, bausteine };
    zeichneBausteine(ziel);
    zeichneNamen();
  };
  el("bausteine").replaceChildren(
    ...vorlage.bausteine.map((b, i) => {
      const name = T.BAUSTEINNAMEN[b];
      const li = neu("li", name);
      const vor = knopf("←", () => verschiebe(i, i - 1, `vor-${b}`), T.nachVorne(name));
      const zurueck = knopf("→", () => verschiebe(i, i + 1, `zurueck-${b}`), T.nachHinten(name));
      const weg = knopf("×", () => {
        vorlage = { ...vorlage, bausteine: vorlage.bausteine.filter((x) => x !== b) };
        zeichneBausteine(`dazu-${b}`);
        zeichneNamen();
      }, T.entfernen(name));
      vor.id = `vor-${b}`;
      zurueck.id = `zurueck-${b}`;
      weg.id = `weg-${b}`;
      vor.disabled = i === 0;
      zurueck.disabled = i === vorlage.bausteine.length - 1;
      weg.disabled = vorlage.bausteine.length === 1;
      li.append(vor, zurueck, weg);
      return li;
    }),
  );
  el("verfuegbar").replaceChildren(
    ...BAUSTEINE.filter((b) => !vorlage.bausteine.includes(b)).map((b: Baustein) => {
      const k = knopf(`+ ${T.BAUSTEINNAMEN[b]}`, () => {
        vorlage = { ...vorlage, bausteine: [...vorlage.bausteine, b] };
        zeichneBausteine(`weg-${b}`);
        zeichneNamen();
      });
      k.id = `dazu-${b}`;
      return k;
    }),
  );
  if (!fokus) return;
  // Am Rand ist der Knopf gesperrt, dann zum nächsten Knopf desselben Bausteins.
  const ziel = el<HTMLButtonElement>(fokus);
  (ziel.disabled ? ziel.parentElement?.querySelector<HTMLButtonElement>("button:enabled") : ziel)?.focus();
}

function zeichneNamen(): void {
  const auswahl = gewaehlte();
  const namen = planeNamen(auswahl, dateien, vorlage);
  el("beispiel").textContent = namen.values().next().value ?? "–";

  for (const r of rechnungen) {
    const zeile = el(`r-${r.id}`);
    const aktiv = !abgewaehlt.has(r.id);
    zeile.classList.toggle("abgewaehlt", !aktiv);
    zeile.querySelector(".name")?.replaceChildren(
      ...(!aktiv ? [neu("div", "–")]
        : r.belege.length === 0 ? [neu("div", T.KEIN_BELEG, "warnung")]
        : r.belege.map((uuid) => {
            const name = namen.get(belegSchluessel(r.id, uuid));
            return name ? neu("div", name) : neu("div", T.NICHT_GEFUNDEN, "warnung");
          })),
    );
  }

  const belege = auswahl.reduce((n, r) => n + r.belege.length, 0);
  const summen = new Map<string, number>();
  // In Rappen rechnen, damit keine Rundungsfehler entstehen.
  for (const r of auswahl) summen.set(r.waehrung, (summen.get(r.waehrung) ?? 0) + Math.round((r.betrag ?? 0) * 100));
  const zahlen: [string, string][] = [
    [T.ZAHLEN.rechnungen, String(auswahl.length)],
    [T.ZAHLEN.belege, String(belege)],
    [T.ZAHLEN.ohneBeleg, String(auswahl.filter((r) => r.belege.length === 0).length)],
    ...(belege > namen.size ? [[T.ZAHLEN.nichtGefunden, String(belege - namen.size)] as [string, string]] : []),
    ...[...summen].map(([w, s]): [string, string] => [`${T.ZAHLEN.summe} ${w}`, betragText(s / 100)]),
  ];
  el("zahlen").replaceChildren(
    ...zahlen.map(([titel, wert]) => {
      const gruppe = neu("div");
      gruppe.append(neu("dt", titel), neu("dd", wert));
      return gruppe;
    }),
  );
  const alle = el<HTMLInputElement>("alle");
  alle.checked = abgewaehlt.size === 0;
  alle.indeterminate = abgewaehlt.size > 0 && auswahl.length > 0;
  el<HTMLButtonElement>("exportieren").disabled = auswahl.length === 0;
}

function zeichneVorschau(): void {
  el("mit-rechnungen").hidden = rechnungen.length === 0;
  el("zeilen").replaceChildren(
    ...rechnungen.map((r) => {
      const zeile = neu("tr");
      zeile.id = `r-${r.id}`;
      const wahl = neu("input");
      wahl.type = "checkbox";
      wahl.checked = true;
      wahl.setAttribute("aria-label", T.rechnungWaehlen(r.belegnr));
      wahl.addEventListener("change", () => {
        if (wahl.checked) abgewaehlt.delete(r.id);
        else abgewaehlt.add(r.id);
        zeichneNamen();
      });
      const erste = neu("td");
      erste.append(wahl);
      zeile.append(
        erste,
        neu("td", datumText(r.datum), "datum"),
        neu("td", r.belegnr),
        neu("td", r.lieferant),
        neu("td", r.betrag === null ? "–" : `${r.waehrung} ${betragText(r.betrag)}`, "zahl"),
        neu("td", T.STATUS[statusgruppe(r)]),
        neu("td", "", "name"),
      );
      return zeile;
    }),
  );
  zeichneBausteine();
  zeichneNamen();
}

// --- Export ---

function zeichneStand(s: Exportstand): void {
  const balken = el<HTMLProgressElement>("balken");
  balken.max = Math.max(1, s.total);
  balken.value = s.total === 0 ? 1 : s.erledigt;
  el("fortschritt").textContent = T.stand(s.erledigt, s.total);
  el("pause").textContent = s.laeuft && s.pause ? T.pausiert(s.pause) : "";
  el("abbrechen").hidden = !s.laeuft;
  el("ergebnis").hidden = s.laeuft;
  if (s.laeuft) return;
  el("zusammenfassung").textContent = T.zusammenfassung({ ...s, fehler: s.fehler.length });
  el("ordner").textContent = s.ordner;
  el("fehlerbereich").hidden = s.fehler.length === 0;
  el("fehlerliste").replaceChildren(
    ...s.fehler.map((f) => {
      const li = neu("li");
      li.append(
        neu("span", `${f.belegnr}, ${f.lieferant}: ${T.fehlertext(f.code)}`),
        knopf(T.WIEDERHOLEN, () => wiederhole([f.schluessel]), T.wiederholen(f.belegnr)),
      );
      return li;
    }),
  );
  el("alle-wiederholen").onclick = () => wiederhole(s.fehler.map((f) => f.schluessel));
  if (s.csvFehler) melde(T.csvFehler(T.fehlertext(s.csvFehler)));
}

let verfolgung = 0;

async function verfolge(): Promise<void> {
  const nr = ++verfolgung;
  for (;;) {
    const s = await api<Partial<Exportstand>>("GET", "export");
    if (nr !== verfolgung || s.ordner === undefined) return;
    zeichneStand(s as Exportstand);
    if (!s.laeuft) return el("h-export").focus();
    await new Promise((weiter) => setTimeout(weiter, 400));
  }
}

function wiederhole(schluessel: string[]): void {
  void fuehreAus(null, async () => {
    await api("POST", "export/wiederholen", { schluessel });
    await verfolge();
  });
}

// --- Aufbau ---

function baueSeite(): void {
  const texte = T.TEXTE as Record<string, string>;
  for (const e of document.querySelectorAll<HTMLElement>("[data-text]")) e.textContent = texte[e.dataset.text ?? ""] ?? "";
  for (const e of document.querySelectorAll<HTMLElement>("[data-label]")) {
    e.setAttribute("aria-label", texte[e.dataset.label ?? ""] ?? "");
  }

  const setzeZeitraum = (wahl: (typeof SCHNELLWAHL)[number]) => {
    const [von, bis] = zeitraum(wahl, new Date());
    el<HTMLInputElement>("von").value = von;
    el<HTMLInputElement>("bis").value = bis;
  };
  el("schnellwahl").append(...SCHNELLWAHL.map((w) => knopf(T.ZEITRAEUME[w], () => setzeZeitraum(w))));
  setzeZeitraum("letzter_monat");

  el("gruppen").append(
    ...STATUSGRUPPEN.map((g) => {
      const label = neu("label", "", "wahl");
      const feld = neu("input");
      feld.type = "checkbox";
      feld.value = g;
      feld.checked = STANDARDGRUPPEN.includes(g);
      label.append(feld, ` ${T.STATUS[g]}`);
      return label;
    }),
  );

  const trenner = el<HTMLSelectElement>("trennzeichen");
  trenner.append(...TRENNZEICHEN.map((t) => new Option(T.TRENNER[t], t)));
  trenner.addEventListener("change", () => {
    vorlage = { ...vorlage, trennzeichen: trenner.value as Trennzeichen };
    zeichneNamen();
  });

  const alle = neu("input");
  alle.type = "checkbox";
  alle.id = "alle";
  alle.setAttribute("aria-label", T.ALLE);
  alle.addEventListener("change", () => {
    abgewaehlt = new Set(alle.checked ? [] : rechnungen.map((r) => r.id));
    for (const feld of el("zeilen").querySelectorAll<HTMLInputElement>("input")) feld.checked = alle.checked;
    zeichneNamen();
  });
  const ersteSpalte = neu("th");
  ersteSpalte.append(alle);
  el("spalten").append(ersteSpalte, ...T.SPALTEN.map((s, i) => neu("th", s, i === 3 ? "zahl" : "")));
}

function verbindeAktionen(): void {
  beiFormular("f-haftung", async () => {
    await api("POST", "haftung");
    zeige("token");
  });
  beiFormular("f-token", async () => {
    const feld = el<HTMLInputElement>("token");
    const token = feld.value;
    feld.value = "";
    const { firma } = await api<{ firma: string | null }>("POST", "token", { token });
    zeigeFirma(firma);
    zeige("auswahl");
  });
  beiFormular("f-auswahl", async () => {
    const gruppen = [...el("gruppen").querySelectorAll<HTMLInputElement>("input:checked")].map((f) => f.value);
    if (gruppen.length === 0) throw new ApiFehler("status");
    leereVorschau();
    zeige("auswahl");
    const v = await api<{ rechnungen: Rechnung[]; dateien: Datei[] }>("POST", "vorschau", {
      von: el<HTMLInputElement>("von").value, bis: el<HTMLInputElement>("bis").value, gruppen,
    });
    rechnungen = v.rechnungen;
    dateien = new Map(v.dateien.map((d) => [d.uuid, d]));
    zeichneVorschau();
    zeige("auswahl", "vorschau");
  });
  beiFormular("f-export", async () => {
    await api("POST", "export", {
      auswahl: gewaehlte().map((r) => r.id), vorlage, zielordner: el<HTMLInputElement>("zielordner").value,
    });
    zeige("export");
    await verfolge();
  });
  el("abbrechen").addEventListener("click", () =>
    void fuehreAus(el<HTMLButtonElement>("abbrechen"), async () => void (await api("POST", "export/abbrechen"))),
  );
  el("neu").addEventListener("click", () => {
    melde(null);
    leereVorschau();
    zeige("auswahl");
  });
  el("vergessen").addEventListener("click", () =>
    void fuehreAus(null, async () => {
      verfolgung++;
      await api("POST", "token/vergessen");
      leereVorschau();
      zeige("token");
    }),
  );
  el("beenden").addEventListener("click", () =>
    void fuehreAus(null, async () => {
      verfolgung++;
      await api("POST", "beenden");
      sessionStorage.removeItem("sitzung");
      leereVorschau();
      zeige("ende");
    }),
  );
}

baueSeite();
verbindeAktionen();
void fuehreAus(null, async () => {
  const z = await api<Zustand>("GET", "zustand");
  vorlage = z.vorlage;
  el<HTMLSelectElement>("trennzeichen").value = z.vorlage.trennzeichen;
  el<HTMLInputElement>("zielordner").value = z.zielordner;
  zeigeFirma(z.firma);
  if (!z.haftungBestaetigt) zeige("haftung");
  else if (!z.verbunden) zeige("token");
  else if (z.export) {
    zeige("export");
    await verfolge();
  } else zeige("auswahl");
});
