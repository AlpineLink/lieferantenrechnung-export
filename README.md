# Lieferantenrechnungen-Export für bexio

Lädt die Belege von bexio-Lieferantenrechnungen für einen Zeitraum gesammelt herunter, mit eigenen Dateinamen und einer Übersicht als CSV. Das Programm läuft auf dem eigenen Gerät und spricht nur mit bexio. Es liest nur und verändert in bexio nichts.

Unabhängiges Werkzeug, kein Angebot der bexio AG. Der Export ist eine Arbeitskopie, kein Nachweis einer gesetzeskonformen Archivierung.

## Installation

Voraussetzung: [Node.js](https://nodejs.org) 24 LTS oder neuer.

Getestet auf macOS. **Unter Windows ist das Programm noch nicht getestet.**

Im Terminal in den Projektordner wechseln und einmalig ausführen:

```sh
npm ci
```

## Verwendung

```sh
npm start
```

1. Die Oberfläche öffnet sich im Standardbrowser. Falls nicht, die Adresse aus dem Terminal öffnen.
2. Token einfügen: [Anleitung](docs/token-anleitung.md)
3. Zeitraum und Status wählen, Vorschau laden. Massgebend ist das Rechnungsdatum.
4. Dateinamen zusammenstellen, Zielordner prüfen, exportieren.
5. Anzahl und Summe je Währung mit bexio vergleichen.
6. «Programm beenden» wählen und den Token in bexio löschen.

Für jeden Export entsteht ein neuer Unterordner. `uebersicht.csv` enthält jede gewählte Rechnung, auch ohne Beleg. Fehlgeschlagene Belege lassen sich einzeln wiederholen.

Nach 30 Minuten ohne Aktivität beendet sich das Programm, nie während eines Exports. Namensvorlage und Zielordner werden lokal gemerkt, Token und Rechnungsdaten nicht.

## Entwicklung

```sh
npm run typecheck
npm test
npx playwright install chromium   # einmalig
npm run test:e2e
```

Die Tests verwenden ein simuliertes bexio mit erfundenen Daten. Im Codespace startet das Programm absichtlich nicht, weil der Token nur auf das eigene Gerät gehört.

Aufbau und Entscheide: [docs/architecture.md](docs/architecture.md)

## Copyright, Lizenz und Haftung

© 2026 AlpineLink GmbH. Lizenziert unter der [MIT-Lizenz](LICENSE).

Unabhängiges Werkzeug, kein Angebot der bexio AG. Die Nutzung erfolgt auf eigenes Risiko. Die AlpineLink GmbH schliesst jede Haftung für Schäden aus der Nutzung dieses Programms aus, soweit gesetzlich zulässig. Das gilt insbesondere für unvollständige oder fehlerhafte Exporte und für Datenverlust.
