import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { istVorlage, STANDARDVORLAGE, type Vorlage } from "../../packages/core/naming.ts";
import { istObjekt } from "../../packages/core/typen.ts";

/** Bei einer inhaltlichen Änderung des Haftungshinweises erhöhen. */
export const HAFTUNG_VERSION = 1;

/** Enthält bewusst weder Token noch Rechnungsdaten. */
export interface Einstellungen {
  haftungVersion: number;
  vorlage: Vorlage;
  zielordner: string;
}

export function einstellungsordner(): string {
  const name = "lieferantenrechnungen-export";
  if (process.platform === "darwin") return join(homedir(), "Library", "Application Support", name);
  if (process.platform === "win32") return join(process.env.APPDATA ?? join(homedir(), "AppData", "Roaming"), name);
  return join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), name);
}

export async function ladeEinstellungen(ordner: string): Promise<Einstellungen> {
  let roh: unknown;
  try {
    roh = JSON.parse(await readFile(join(ordner, "einstellungen.json"), "utf8"));
  } catch {
    // Fehlende oder beschädigte Datei: Standardwerte.
  }
  const e = istObjekt(roh) ? roh : {};
  return {
    haftungVersion: typeof e.haftungVersion === "number" ? e.haftungVersion : 0,
    vorlage: istVorlage(e.vorlage)
      ? { bausteine: e.vorlage.bausteine, trennzeichen: e.vorlage.trennzeichen }
      : STANDARDVORLAGE,
    zielordner: typeof e.zielordner === "string" && e.zielordner ? e.zielordner : join(homedir(), "Downloads"),
  };
}

export async function speichereEinstellungen(ordner: string, e: Einstellungen): Promise<void> {
  await mkdir(ordner, { recursive: true });
  const ziel = join(ordner, "einstellungen.json");
  await writeFile(`${ziel}.neu`, JSON.stringify(e, null, 2), { mode: 0o600 });
  await rename(`${ziel}.neu`, ziel);
}
