// Übersetzt alle Teile nach dist und kopiert die statischen Dateien der Oberfläche.
import { spawnSync } from "node:child_process";
import { cpSync, rmSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
rmSync("dist", { recursive: true, force: true });
for (const teil of ["packages/core", "apps/local", "ui"]) {
  const lauf = spawnSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", teil], { stdio: "inherit" });
  if (lauf.status !== 0) process.exit(1);
}
for (const datei of ["index.html", "style.css"]) cpSync(`ui/${datei}`, `dist/ui/${datei}`);
