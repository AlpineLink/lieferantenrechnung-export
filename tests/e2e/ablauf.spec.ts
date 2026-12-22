import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test as basis } from "@playwright/test";
import type { Programm, starteProgramm as Starte } from "../../apps/local/programm.ts";
import { simRechnung, simuliereBexio, TOKEN, uuid } from "../hilfe/bexio.ts";

// Geprüft wird das übersetzte Programm, wie es auch ausgeliefert wird.
const { starteProgramm } = (await import(new URL("../../dist/apps/local/programm.js", import.meta.url).href)) as {
  starteProgramm: typeof Starte;
};

const test = basis.extend<{ umgebung: { programm: Programm; ziel: string; bremse: { ms: number } } }>({
  umgebung: async ({ page }, verwende) => {
    const ordner = await mkdtemp(join(tmpdir(), "lre-e2e-"));
    const bremse = { ms: 0 };
    let defekt = true;
    const sim = simuliereBexio({
      rechnungen: [
        simRechnung("1", { attachment_ids: [uuid(1)], gross: 1200.5 }),
        simRechnung("2", { attachment_ids: [uuid(2)], vendor: "<img src=x onerror=alert(1)>", status: "SENT" }),
        simRechnung("3"),
        simRechnung("4", { status: "DRAFT", vendor: "Entwurf AG" }),
      ],
      dateien: [{ nr: 1 }, { nr: 2 }],
      eingriff: async (url) => {
        if (!url.pathname.endsWith("/download")) return undefined;
        await new Promise((r) => setTimeout(r, bremse.ms));
        if (!url.pathname.includes("/2/") || !defekt) return undefined;
        defekt = false;
        return new Response(null, { status: 500 });
      },
    });
    const programm = await starteProgramm({ abruf: sim.abruf, konfigOrdner: join(ordner, "konfig") });
    const meldungen: string[] = [];
    page.on("console", (m) => { if (m.type() === "error" && !m.location().url.endsWith("favicon.ico") && !m.text().startsWith("Failed to load resource")) meldungen.push(m.text()); });
    page.on("pageerror", (f) => meldungen.push(f.message));
    page.on("request", (r) => { if (!r.url().startsWith(programm.server.ursprung)) meldungen.push(r.url()); });
    await page.goto(programm.server.startadresse);
    await verwende({ programm, ziel: ordner, bremse });
    await programm.beende();
    await rm(ordner, { recursive: true, force: true });
    expect(meldungen).toEqual([]);
  },
});

type Seite = Parameters<Parameters<typeof test>[2]>[0]["page"];

async function verbinde(page: Seite): Promise<void> {
  await page.getByLabel("Ich habe den Hinweis gelesen").check();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByLabel("Persönlicher Token").fill(TOKEN);
  await page.getByRole("button", { name: "Verbinden" }).click();
}

async function ladeVorschau(page: Seite): Promise<void> {
  await page.getByLabel("Rechnungsdatum von").fill("2026-11-01");
  await page.getByLabel("bis und mit").fill("2026-11-30");
  await page.getByRole("button", { name: "Vorschau laden" }).click();
}

test("vom Token bis zum fertigen Export", async ({ page, umgebung }, info) => {
  expect(page.url()).toBe(`${umgebung.programm.server.ursprung}/`);
  await expect(page.getByText("Die AlpineLink GmbH schliesst jede Haftung")).toBeVisible();
  await expect(page.getByRole("contentinfo")).toHaveText("© 2026 AlpineLink GmbH · Unabhängiges Werkzeug, kein Angebot der bexio AG. Nutzung auf eigenes Risiko, Haftung ausgeschlossen.");
  await verbinde(page);
  await expect(page.getByText("Verbunden mit Testfirma GmbH")).toBeVisible();
  await ladeVorschau(page);

  const zeilen = page.locator("#zeilen tr");
  await expect(zeilen).toHaveCount(3);
  await expect(page.locator("#zahlen")).toContainText("Rechnungen ohne Beleg1");
  await expect(page.locator("#zahlen")).toContainText(/1.230\.50/);
  await expect(page.getByRole("cell", { name: "<img src=x onerror=alert(1)>", exact: true })).toBeVisible();
  await expect(page.locator("#beispiel")).toHaveText("2026-11-18_01_Muster AG_CHF-1200.50.pdf");

  // Bausteine per Tastatur ändern, der Fokus bleibt am Baustein.
  await page.getByRole("button", { name: "Lieferant nach vorne" }).press("Enter");
  await expect(page.locator("#beispiel")).toHaveText("2026-11-18_Muster AG_01_CHF-1200.50.pdf");
  await expect(page.getByRole("button", { name: "Lieferant nach vorne" })).toBeFocused();
  await page.getByRole("button", { name: "Währung-Betrag entfernen" }).click();
  await page.getByLabel("Trennzeichen").selectOption("-");
  await expect(page.locator("#beispiel")).toHaveText("2026-11-18-Muster AG-01.pdf");
  await page.screenshot({ path: info.outputPath("vorschau.png"), fullPage: true });

  await page.getByLabel("Zielordner").fill(umgebung.ziel);
  await page.getByRole("button", { name: "Belege exportieren" }).click();
  await expect(page.locator("#zusammenfassung")).toContainText("3 Rechnungen, 1 Belege geladen, 1 Rechnungen ohne Beleg, 1 Fehler");
  await page.screenshot({ path: info.outputPath("ergebnis.png"), fullPage: true });
  await page.getByRole("button", { name: "Beleg zu Rechnung 02 wiederholen" }).click();
  await expect(page.locator("#zusammenfassung")).toContainText("2 Belege geladen, 1 Rechnungen ohne Beleg, 0 Fehler");
  const ordner = await page.locator("#ordner").innerText();
  expect(await readdir(ordner)).toHaveLength(3);

  // Neu laden behält die Sitzung, im Browser liegt nie der Token.
  await page.reload();
  await expect(page.locator("#zusammenfassung")).toContainText("2 Belege geladen");
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }) + document.cookie)).not.toContain(TOKEN);

  await page.getByRole("button", { name: "Programm beenden" }).click();
  await expect(page.getByRole("heading", { name: "Programm beendet" })).toBeVisible();
  await umgebung.programm.beendet;
});

test("Abwählen, Abbrechen und Token vergessen", async ({ page, umgebung }) => {
  umgebung.bremse.ms = 1500;
  await verbinde(page);
  await ladeVorschau(page);
  await page.getByLabel("Rechnung 03 auswählen").uncheck();
  await expect(page.locator("#zahlen")).toContainText("Rechnungen2");
  await page.getByLabel("Alle Rechnungen auswählen").check();
  await expect(page.locator("#zahlen")).toContainText("Rechnungen3");
  await page.getByLabel("Zielordner").fill(umgebung.ziel);
  await page.getByRole("button", { name: "Belege exportieren" }).click();
  await page.getByRole("button", { name: "Abbrechen" }).click();
  await expect(page.locator("#zusammenfassung")).toContainText("Abgebrochen: 3 Rechnungen");
  await page.getByRole("button", { name: "Token vergessen" }).click();
  await expect(page.getByRole("heading", { name: "Mit bexio verbinden" })).toBeVisible();
});

test("verständliche Fehler und schmale Anzeige", async ({ page, umgebung }) => {
  await page.setViewportSize({ width: 380, height: 800 });
  await page.getByLabel("Ich habe den Hinweis gelesen").check();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByLabel("Persönlicher Token").fill("falsch");
  await page.getByRole("button", { name: "Verbinden" }).click();
  await expect(page.getByRole("alert")).toHaveText("Token ungültig oder abgelaufen.");
  await page.getByLabel("Persönlicher Token").fill(TOKEN);
  await page.getByRole("button", { name: "Verbinden" }).click();
  await ladeVorschau(page);
  await page.getByLabel("Zielordner").fill("Downloads");
  await page.getByRole("button", { name: "Belege exportieren" }).click();
  await expect(page.getByRole("alert")).toContainText("Der Zielordner existiert nicht");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(380);
  expect(umgebung.programm.server.adresse).toBe("127.0.0.1");
});
