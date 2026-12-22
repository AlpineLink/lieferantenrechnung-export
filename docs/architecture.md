# Architektur

Grundlage: [ANFORDERUNGEN.md](../ANFORDERUNGEN.md), Version 2.

## Struktur

| Pfad | Inhalt |
|---|---|
| `packages/core` | Abfragen, Rate-Limit, Zuordnung, Namensbausteine, CSV. Ohne Node.js- und DOM-Typen, damit die Browser-Erweiterung es übernehmen kann |
| `apps/local/start.ts` | Startbefehl, öffnet den Browser |
| `apps/local/programm.ts` | Zustand (Token, Vorschau, Export) und Endpunkte der Oberfläche |
| `apps/local/server.ts` | HTTP-Server auf `127.0.0.1` mit allen Zugriffsprüfungen |
| `apps/local/export.ts` | Ablauf eines Exports, Abbruch, Wiederholung |
| `apps/local/dateiausgabe.ts` | Schreiben auf die Festplatte |
| `apps/local/einstellungen.ts` | Gemerkte Vorlage, Zielordner und Bestätigung des Haftungshinweises |
| `ui` | Oberfläche ohne Framework. Texte in `ui/texte.ts`, Fehlertexte in `packages/core/meldungen.ts` |
| `scripts/build.ts` | Übersetzt nach `dist` |
| `tests` | `node:test` und Playwright (`tests/e2e`) gegen ein simuliertes bexio |

`apps/extension` folgt in Etappe 2.

## Entscheide

**Allgemein**
- Keine Laufzeitpakete.
- Fehler werden als Codes weitergereicht, nie als fremde Meldungen, weil diese Token oder Rechnungsdaten enthalten können (N-05).

**Verbindung zu bexio**
- Positivliste aus Methode, Pfad und Parametern in `bexio-client.ts`. Umleitungen werden abgelehnt (N-04).
- Alle Anfragen laufen nacheinander. Bei höchstens 5 verbleibenden Anfragen pausiert das Programm bis zum Reset. Nach `429` wird erst nach dem Reset wiederholt, höchstens dreimal.
- Ein abweichendes bexio lässt sich nur im Testcode übergeben, nicht per Einstellung.

**Lokaler Server**
- Der Sitzungsschlüssel steht im Fragment der Startadresse, das der Browser nie überträgt. Danach liegt er im `sessionStorage`, damit ein Neuladen funktioniert. Der bexio-Token liegt nie im Browser-Speicher.
- `Host` muss exakt stimmen (Schutz vor DNS-Rebinding), `POST` verlangt den eigenen `Origin`.
- Nur die Dateien der Oberfläche sind ohne Schlüssel abrufbar. Sie enthalten keine Daten.

**Haftungshinweis**
- Die Bestätigung wird mit einer Versionsnummer gespeichert (`HAFTUNG_VERSION` in `einstellungen.ts`). Bei geändertem Text erhöhen, dann müssen alle neu bestätigen.

**Dateien**
- Jeder Export erhält einen neuen Unterordner im gewählten Zielordner.
- Belege werden als `.part` geschrieben, mit der Grösse aus bexio verglichen und erst dann umbenannt.
- Namen gelten ohne Rücksicht auf Gross-/Kleinschreibung als gleich, wie unter macOS und Windows üblich.
- Die CSV enthält eine Zeile pro Rechnung. Mehrere Dateinamen sind mit ` | ` getrennt.
- Der Baustein `{waehrung}-{betrag}` ist ein eigener Baustein, weil der Standardname darin einen Bindestrich statt des gewählten Trennzeichens verlangt.
- In bexio nicht auffindbare Belege gelten als Fehler, nicht als «kein Beleg».
- Bei ungültigem Token, wiederholtem Limit oder voller Festplatte stoppt der Export. Die übrigen Belege sind wiederholbar.

## Erkenntnisse zur bexio-API

Mit echtem Konto geprüft am 22.12.2026 (ein Monat, 16 Rechnungen). Das Prüfskript dazu ist entfernt, es steht noch in der Git-Historie (Commit `c9b7bba`).

- Ein persönlicher Token darf Rechnungen, Dateien und Firmenprofil lesen.
- Limit: 1000 Anfragen pro Minute und Firma.
- Alle 16 Belege waren archiviert. Ohne `archived_state=all` fehlen sie.
- `GET /3.0/files` liefert 500 Einträge pro Seite, die Gesamtzahl steht in `X-Total-Count`.
- Die Suche nach `uuid` funktioniert.
- Der Download kommt direkt von `api.bexio.com`, ohne Umleitung. Die Grösse stimmt mit `size_in_bytes` überein.

## Stand der Abnahme

Abgleich von Anzahl und Summe mit dem Excel-Export aus bexio auf macOS mit echtem Konto: stimmt (22.12.2026, bestätigt durch Laurin Berli).

## Noch offen in Etappe 1

- Test unter Windows
- Später: F-33 (Unterordner), F-46 (nur fehlende Belege laden), Kann-Anforderungen
