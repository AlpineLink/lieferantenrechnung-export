import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { access, mkdir, open, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import { ExportFehler, pruefeAbbruch, type Signal } from "../../packages/core/typen.ts";

function fehlercode(fehler: unknown): string | undefined {
  return (fehler as NodeJS.ErrnoException | null)?.code;
}

function alsExportFehler(fehler: unknown): ExportFehler {
  if (fehler instanceof ExportFehler) return fehler;
  return new ExportFehler(fehlercode(fehler) === "ENOSPC" ? "speicher_voll" : "speichern");
}

/** Letzte Sicherung: Ein Name darf nie aus dem Zielordner hinausführen. */
export function pfadIm(ordner: string, name: string): string {
  const pfad = resolve(ordner, name);
  if (name === "" || basename(name) !== name || dirname(pfad) !== resolve(ordner)) {
    throw new ExportFehler("speichern");
  }
  return pfad;
}

/** Prüft den gewählten Ordner. Ergibt den absoluten Pfad oder null. */
export async function pruefeZielordner(eingabe: string): Promise<string | null> {
  const text = eingabe.trim().replace(/^~(?=$|[/\\])/, () => homedir());
  if (!isAbsolute(text) || text.includes("\0")) return null;
  try {
    const pfad = resolve(text);
    if (!(await stat(pfad)).isDirectory()) return null;
    await access(pfad, constants.W_OK);
    return pfad;
  } catch {
    return null;
  }
}

/** Legt immer einen neuen Unterordner an, damit nichts überschrieben wird. */
export async function neuerUnterordner(basis: string, name: string): Promise<string> {
  for (let nr = 1; ; nr++) {
    const pfad = pfadIm(basis, nr === 1 ? name : `${name}_${nr}`);
    try {
      await mkdir(pfad);
      return pfad;
    } catch (fehler) {
      if (fehlercode(fehler) !== "EEXIST") throw alsExportFehler(fehler);
    }
  }
}

/** Reserviert einen freien Namen, ohne eine bestehende Datei anzutasten. */
async function reserviere(ordner: string, wunschname: string): Promise<string> {
  const endung = extname(wunschname);
  const stamm = wunschname.slice(0, wunschname.length - endung.length);
  for (let nr = 1; ; nr++) {
    const name = nr === 1 ? wunschname : `${stamm}_${nr}${endung}`;
    try {
      await (await open(pfadIm(ordner, name), "wx")).close();
      return name;
    } catch (fehler) {
      if (fehlercode(fehler) !== "EEXIST") throw fehler;
    }
  }
}

/** Schreibt einen Beleg fortlaufend auf die Festplatte und ergibt den endgültigen Namen. */
export async function speichereBeleg(o: {
  ordner: string;
  name: string;
  strom: AsyncIterable<Uint8Array>;
  groesse: number | null;
  signal?: Signal;
}): Promise<string> {
  const teil = pfadIm(o.ordner, `.${randomUUID()}.part`);
  try {
    const datei = await open(teil, "wx");
    let bytes = 0;
    const iterator = o.strom[Symbol.asyncIterator]();
    try {
      for (;;) {
        let stueck: IteratorResult<Uint8Array>;
        try {
          stueck = await iterator.next();
        } catch {
          pruefeAbbruch(o.signal);
          throw new ExportFehler("netz");
        }
        pruefeAbbruch(o.signal);
        if (stueck.done) break;
        await datei.writeFile(stueck.value);
        bytes += stueck.value.byteLength;
      }
    } finally {
      await datei.close();
      // Gibt die Verbindung frei, falls nicht alles gelesen wurde.
      await iterator.return?.().catch(() => undefined);
    }
    if (o.groesse === null ? bytes === 0 : bytes !== o.groesse) throw new ExportFehler("groesse");
    const name = await reserviere(o.ordner, o.name);
    try {
      await rename(teil, pfadIm(o.ordner, name));
    } catch (fehler) {
      await rm(pfadIm(o.ordner, name), { force: true });
      throw fehler;
    }
    return name;
  } catch (fehler) {
    await rm(teil, { force: true }).catch(() => undefined);
    throw alsExportFehler(fehler);
  }
}

/** Ersetzt die CSV des eigenen Exports in einem Schritt. */
export async function schreibeCsv(ordner: string, name: string, inhalt: string): Promise<void> {
  const teil = pfadIm(ordner, `.${randomUUID()}.part`);
  try {
    await writeFile(teil, inhalt, { flag: "wx" });
    await rename(teil, pfadIm(ordner, name));
  } catch (fehler) {
    await rm(teil, { force: true }).catch(() => undefined);
    throw alsExportFehler(fehler);
  }
}

export async function entferneTeildateien(ordner: string): Promise<void> {
  const namen = await readdir(ordner).catch(() => []);
  for (const n of namen) {
    if (/^\.[0-9a-f-]{36}\.part$/.test(n)) await rm(join(ordner, n), { force: true }).catch(() => undefined);
  }
}
