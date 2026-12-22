import { spawn } from "node:child_process";
import { starteProgramm } from "./programm.ts";

function oeffneBrowser(adresse: string): void {
  const [befehl, ...argumente] =
    process.platform === "darwin" ? ["open", adresse]
    : process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler", adresse]
    : ["xdg-open", adresse];
  const prozess = spawn(befehl as string, argumente, { stdio: "ignore", detached: true });
  // Klappt das Öffnen nicht, steht die Adresse im Terminal.
  prozess.on("error", () => undefined);
  prozess.unref();
}

if (process.env.CODESPACES === "true") {
  console.error("Bitte auf dem eigenen Gerät starten, nicht im Codespace. Der Token hat Vollzugriff.");
  process.exit(2);
}

try {
  const programm = await starteProgramm();
  const { startadresse } = programm.server;
  console.log("Lieferantenrechnungen-Export läuft auf diesem Gerät.");
  console.log(`Falls sich kein Browser öffnet, diese Adresse aufrufen:\n\n  ${startadresse}\n`);
  console.log("Beenden: in der Oberfläche oder hier mit Ctrl+C.");
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void programm.beende());
  oeffneBrowser(startadresse);
  await programm.beendet;
  console.log("Beendet. Den Token jetzt löschen: https://developer.bexio.com/pat");
  process.exit(0);
} catch {
  console.error("Das Programm konnte nicht gestartet werden.");
  process.exit(1);
}
