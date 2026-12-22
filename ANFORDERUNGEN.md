# Lieferantenrechnungen-Export für bexio – Anforderungen
 
Stand: 22.12.2026 · Version 2 · Status: Entwurf · Arbeitstitel: lieferantenrechnungen-export.ch
 
**Änderung gegenüber Version 1:** Das Werkzeug läuft lokal beim Kunden statt als Webapplikation mit OAuth und Server. Der Betreiber hat keinen Zugriff auf Token, Rechnungen oder Belege.
 
## 1. Ziel
 
Lokales Programm mit Bedienoberfläche im Browser. bexio-Nutzende laden damit die Belege ihrer Lieferantenrechnungen für einen gewählten Zeitraum gesammelt herunter, mit selbst definierten Dateinamen und einer Liste der Rechnungen ohne Beleg.
 
**Grundsätze**
 
1. Jeder Kunde verwendet seinen eigenen Token auf seinem eigenen Gerät.
2. Daten fliessen nur zwischen bexio und dem Gerät des Kunden.
3. Der Token bleibt im Arbeitsspeicher und verschwindet beim Beenden.
4. Das Programm liest nur und verändert in bexio nichts.
 
**Zielgruppe Etappe 1:** eigener Gebrauch und wenige technisch versierte Bekannte.
**Zielgruppe Etappe 2:** KMU, Vereine und Treuhänder mit eigenem bexio-Zugang.
 
**Nicht im Umfang:** Schreiben oder Löschen in bexio, Aufwendungen, Kundenrechnungen, geplante Exporte, gesetzeskonforme Archivierung, zentrale Benutzerkonten.
 
## 2. Architekturentscheid
 
### Ausgangslage
 
Direkte Anfragen aus einem Browser-Tab an `api.bexio.com` wurden im Test vom 22.12.2026 blockiert (Rechnungen, Dateiliste, Dateisuche, Download; ungültiger Token, Ursprung `https://example.com`). Das Muster entspricht einer fehlenden CORS-Freigabe. Eine lokal geöffnete HTML-Datei unterliegt denselben Regeln. Es braucht deshalb ein Programm, das die Anfragen ausserhalb der Webseite stellt.
 
### Varianten
 
| Variante | Machbar | Bewertung |
|---|---|---|
| Webseite oder HTML-Datei mit Token | Nein, blockiert | Verworfen |
| Webapplikation mit OAuth und Server | Ja | Zurückgestellt, Belege laufen über fremden Server |
| **Lokales Programm mit Browser-Oberfläche** | Voraussichtlich, noch nicht getestet | **Etappe 1** |
| **Browser-Erweiterung** | Voraussichtlich, noch nicht getestet | **Etappe 2**, bei Nachfrage |
 
### Aufbau
 
```text
Gerät des Kunden
+----------------------------------------------------+
| Browser                    Lokales Programm        |        bexio
| http://127.0.0.1:<Port> -> Node.js              ---|---->   api.bexio.com
| Oberfläche              <- Abfragen, Benennung  <--|-----
|                              |                     |
|                              v                     |
|                            Zielordner              |
+----------------------------------------------------+
```
 
- Abfragelogik und Namensregeln liegen in einem eigenen Modul ohne Abhängigkeit von Node.js, damit die Erweiterung sie übernehmen kann.
- Das Schreiben von Dateien ist davon getrennt.
 
## 3. Funktionale Anforderungen
 
Priorität: **M** = Muss, **S** = Soll, **K** = Kann
 
### Start und Token
 
| ID | Anforderung | Prio |
|---|---|---|
| F-01 | Start mit einem Befehl. Die Oberfläche öffnet sich im Standardbrowser. | M |
| F-02 | Eingabe des persönlichen bexio-Tokens in einem Passwortfeld, mit Anleitung und Link auf `https://developer.bexio.com/pat`. | M |
| F-03 | Token nur im Arbeitsspeicher. Kein Speichern in Datei, Cookie oder `localStorage`. | M |
| F-04 | Token bei Eingabe prüfen. Verständliche Meldung bei ungültigem, abgelaufenem oder unzureichend berechtigtem Token. | M |
| F-05 | «Token vergessen» und «Programm beenden» in der Oberfläche. | M |
| F-06 | Name der verbundenen Firma anzeigen, sofern abrufbar. | S |
 
### Zeitraum und Filter
 
| ID | Anforderung | Prio |
|---|---|---|
| F-10 | Von- und Bis-Datum wählbar, beide Tage eingeschlossen. Massgebend ist das Rechnungsdatum. | M |
| F-11 | Schnellwahl: aktueller Monat, letzter Monat, Quartal, aktuelles Jahr, Vorjahr. | S |
| F-12 | Filter nach Status. Standard: alle ausser Entwürfe. | S |
| F-13 | Filter nach Lieferant. | K |
| F-14 | Fälligkeitsdatum statt Rechnungsdatum als Grundlage. | K |
 
### Vorschau
 
| ID | Anforderung | Prio |
|---|---|---|
| F-20 | Vor dem Export: Anzahl Rechnungen, Anzahl Belege, Anzahl Rechnungen ohne Beleg. | M |
| F-21 | Tabelle mit Datum, Belegnummer, Lieferant, Betrag, Status und künftigem Dateinamen. | M |
| F-22 | Einzelne Rechnungen abwählbar. | S |
 
### Dateinamen aus Bausteinen
 
| ID | Anforderung | Prio |
|---|---|---|
| F-30 | Dateiname aus vorgegebenen Bausteinen zusammenstellbar, Reihenfolge frei wählbar. | M |
| F-31 | Trennzeichen wählbar: `_`, `-` oder Leerzeichen. | M |
| F-32 | Live-Vorschau anhand einer echten Rechnung aus der Auswahl. | M |
| F-33 | Bausteine auch für Unterordner, z. B. `{jahr}/{monat}`. | S |
| F-34 | Namensvorlage und Zielordner lokal merken, ohne Token und Rechnungsdaten. | S |
 
| Baustein | bexio-Feld | Beispiel |
|---|---|---|
| `{datum}` | `bill_date` | `2026-12-18` |
| `{jahr}` / `{monat}` | `bill_date` | `2026` / `12` |
| `{faellig}` | `due_date` | `2027-01-17` |
| `{belegnr}` | `document_no` | `00336` |
| `{lieferant}` | `vendor` | `Muster AG` |
| `{betrag}` | `gross` | `15.00` |
| `{waehrung}` | `currency_code` | `CHF` |
| `{status}` | `status` | `PAID` |
| `{titel}` | `title` | oft leer |
| `{lieferantenref}` | `vendor_ref` | oft leer |
| `{originalname}` | Dateiobjekt `name` | `Invoice-11010213` |
 
Standard: `{datum}_{belegnr}_{lieferant}_{waehrung}-{betrag}` ergibt `2026-12-18_00336_Muster AG_CHF-15.00.pdf`
 
**Regeln**
 
- Leere Bausteine entfallen samt Trennzeichen.
- Unzulässige Zeichen (`/ \ : * ? " < > |` und Steuerzeichen) werden durch `-` ersetzt. Umlaute bleiben erhalten.
- Punkte und Leerzeichen am Ende werden entfernt, reservierte Windows-Namen (z. B. `CON`) abgefangen.
- Maximal 150 Zeichen ohne Endung.
- Mehrere Belege pro Rechnung oder gleiche Namen erhalten `_2`, `_3` usw.
- Die Endung stammt aus dem Dateiobjekt. Belege sind nicht zwingend PDFs, auch JPEG kommt vor.
- Werte aus bexio dürfen nie aus dem Zielordner hinausführen (z. B. `../`).
 
### Export
 
| ID | Anforderung | Prio |
|---|---|---|
| F-40 | Belege im Originalformat in den Zielordner schreiben. Standard: neuer Unterordner im Download-Ordner. | M |
| F-41 | Bestehende Dateien nie still überschreiben. | M |
| F-42 | `uebersicht.csv` mit allen gewählten Rechnungen, Dateinamen und Ergebnis (geladen, kein Beleg, Fehler). UTF-8 mit BOM, Trennzeichen `;`. | M |
| F-43 | CSV-Textfelder, die mit `=`, `+`, `-` oder `@` beginnen, werden entschärft (Formel-Injection). | M |
| F-44 | Fortschrittsanzeige und Abbrechen. Unvollständige Dateien werden entfernt. | M |
| F-45 | Ein fehlerhafter Beleg bricht den Export nicht ab. Fehler werden aufgelistet und sind einzeln wiederholbar. | M |
| F-46 | Erneuter Lauf in denselben Ordner lädt nur fehlende Belege. Abgleich über die Datei-UUID in einer lokalen Indexdatei. | S |
| F-47 | Zusätzlich als ZIP ausgeben. | K |
| F-48 | Alle Belege in einem einzigen PDF zusammenführen. | K |
 
## 4. bexio-Schnittstelle
 
| Zweck | Endpunkt |
|---|---|
| Rechnungen | `GET /4.0/purchase/bills` |
| Dateiliste | `GET /3.0/files?archived_state=all` |
| Datei per UUID suchen | `POST /3.0/files/search` |
| Download | `GET /3.0/files/{file_id}/download` |
 
Das Programm lässt ausschliesslich diese Endpunkte zu, plus einen lesenden Endpunkt für den Firmennamen (F-06). Die Dateisuche verwendet `POST`, verändert aber nichts.
 
**Ablauf**
 
1. Rechnungen mit `bill_date_start`, `bill_date_end`, `limit` (maximal 500) und `page` laden, bis `paging.page_count` erreicht ist.
2. `attachment_ids` sammeln. Das sind UUIDs, der Download verlangt aber eine ganzzahlige `file_id`.
3. UUID über die Dateiliste oder Dateisuche der `id` zuordnen. `archived_state=all` setzen, sonst fehlen voraussichtlich zugeordnete Belege.
4. Belege laden, benennen, speichern.
 
**Statusfilter:** Der API-Parameter `status` kennt `DRAFTS`, `TODO`, `PAID` und `OVERDUE`. Die Rechnungen selbst tragen feinere Werte wie `CREATED`, `SENT` oder `PAID`.
 
**Token (PAT):** 60 Tage gültig, Vollzugriff auf die Firmendaten, nur für den persönlichen Gebrauch, darf nicht geteilt werden. Der Widerruf kann bis zu einer Stunde dauern.
 
**Rate-Limit:** Gilt pro Firma und Minute. `RateLimit-Remaining` und `RateLimit-Reset` auswerten und vor Erreichen des Limits pausieren. Nach einem `429` keine Anfrage bis zum Reset, sonst sperrt bexio automatisch.
 
## 5. Nichtfunktionale Anforderungen
 
### Sicherheit
 
| ID | Anforderung | Prio |
|---|---|---|
| N-01 | Der lokale Server ist nur über `127.0.0.1` erreichbar, nie aus dem Netzwerk. Freier Port wird automatisch gewählt. | M |
| N-02 | Beim Start wird ein zufälliger Sitzungsschlüssel erzeugt. Anfragen ohne ihn werden abgelehnt. | M |
| N-03 | `Host` und `Origin` werden geprüft, damit fremde Webseiten im selben Browser das Programm nicht ansprechen können. Keine CORS-Freigabe. | M |
| N-04 | Verbindungen nach aussen nur zu `https://api.bexio.com`. Keine Telemetrie, keine externen Skripte oder Schriften. | M |
| N-05 | Token, Rechnungsdaten und Dateinamen erscheinen in keinem Log und keiner Fehlermeldung zum Weiterleiten. | M |
| N-06 | Werte aus bexio werden in der Oberfläche als Text ausgegeben, nie als HTML. Strikte Content Security Policy. | M |
| N-07 | Automatisches Beenden nach 30 Minuten ohne Aktivität, nicht während eines Exports. | S |
| N-08 | Quellcode öffentlich, damit das Verhalten überprüfbar ist. | S |
 
### Betrieb und Bedienung
 
| ID | Anforderung | Prio |
|---|---|---|
| N-10 | Läuft unter aktuellem macOS und Windows. | M |
| N-11 | Etappe 1: aktuelle Node.js-LTS-Version vorausgesetzt, keine weiteren Laufzeitpakete. | M |
| N-12 | Export von 1000 Belegen ohne Abbruch. Belege werden einzeln auf die Festplatte geschrieben, nicht gesamthaft im Speicher gehalten. | M |
| N-13 | Oberfläche Deutsch (Schweiz), Texte für weitere Sprachen ausgelagert. | S |
| N-14 | Per Tastatur bedienbar, Kontraste nach WCAG 2.2 AA. | S |
 
## 6. Verteilung
 
### Etappe 1: Lokales Programm
 
- Bezug über GitHub, Start über das Terminal.
- Keine Verteilung als unsigniertes Programm an Kunden. macOS und meist auch Windows zeigen dabei Sicherheitswarnungen, und Kunden sollen nicht lernen, diese zu umgehen.
- Fertige Programme für macOS und Windows nur mit Signatur. Kosten und Aufwand vorher klären.
 
### Etappe 2: Browser-Erweiterung
 
- Manifest V3, Host-Berechtigung nur für `https://api.bexio.com/*`.
- Token in `chrome.storage.session` (Arbeitsspeicher, weg beim Schliessen des Browsers).
- Ausgabe als ZIP oder über die Download-Funktion des Browsers.
- Veröffentlichung im Chrome Web Store.
- lieferantenrechnungen-export.ch dient als Infoseite mit Anleitung, Datenschutzhinweis und Link.
 
## 7. Rechtliches und Hinweise
 
- **Haftungshinweis:** Beim ersten Start sichtbar und aktiv zu bestätigen. Nach Art. 100 OR lässt sich die Haftung für Absicht und grobe Fahrlässigkeit nicht im Voraus wegbedingen.
- **Datenschutz:** Der Betreiber erhält keine Kundendaten. Das muss technisch stimmen und auf der Infoseite so beschrieben sein.
- **bexio-AGB Marketplace, Ziffer 4.4:** Wer auf Grundlage der API ein eigenständiges Geschäftsmodell mit mindestens fünf verbundenen bexio-Konten betreibt, muss dies melden. Ob das für ein lokales Werkzeug mit kundeneigenen Tokens gilt, ist offen und vor Etappe 2 mit marketplace@bexio.com zu klären.
- **Marke:** Klar als unabhängiges Angebot kennzeichnen, kein bexio-Logo ohne Erlaubnis.
- **Aufbewahrung:** Der Export ist eine Arbeitskopie, kein Nachweis einer gesetzeskonformen Archivierung.
 
Textentwurf, vor der Veröffentlichung juristisch prüfen:
 
> Dies ist ein unabhängiges Werkzeug und kein Angebot der bexio AG. Die Nutzung erfolgt auf eigenes Risiko. Prüfe den Export auf Vollständigkeit, bevor du dich darauf verlässt. Dein Token gibt Vollzugriff auf deine Firmendaten in bexio: Gib ihn niemandem weiter und lösche ihn nach dem Export im Entwicklerportal. Das Programm läuft auf deinem Gerät und sendet deine Daten an niemanden ausser bexio.
>
> Die AlpineLink GmbH schliesst jede Haftung für Schäden aus der Nutzung dieses Programms aus, soweit gesetzlich zulässig. Das gilt insbesondere für unvollständige oder fehlerhafte Exporte und für Datenverlust.

Fusszeile auf jeder Ansicht:

> © 2026 AlpineLink GmbH · Unabhängiges Werkzeug, kein Angebot der bexio AG. Nutzung auf eigenes Risiko, Haftung ausgeschlossen.
 
## 8. Umsetzung
 
### Etappe 0: Machbarkeit
 
- [ ] Persönlichen Token erstellen und prüfen, ob er Lieferantenrechnungen und Dateien lesen darf
- [ ] Einen Beleg vollständig laden: Rechnung → UUID → `file_id` → Datei
- [ ] Prüfen, ob `archived_state=all` alle zugeordneten Belege liefert
- [ ] Rate-Limit aus den Headern ablesen
 
**Abbruchkriterium:** Lassen sich Belege mit einem persönlichen Token nicht laden, Architektur neu beurteilen.
 
### Etappe 1: Lokales Programm
 
- [ ] Alle Muss-Anforderungen
- [x] Test mit dem eigenen bexio-Konto, Abgleich mit dem Excel-Export
- [ ] Test auf macOS und Windows
- [ ] README mit Installation, Token-Anleitung und Token-Löschung
 
### Etappe 2: Browser-Erweiterung (bei Nachfrage)
 
- [ ] Antwort von bexio zu Ziffer 4.4 liegt vor
- [ ] Prototyp: Zugriff auf `api.bexio.com` aus der Erweiterung bestätigt
- [ ] Kernmodul übernommen, Ausgabe angepasst
- [ ] Infoseite, Datenschutzhinweis, geprüfter Haftungshinweis
- [ ] Test mit drei bis fünf externen Firmen
 
## 9. Abnahmekriterien Etappe 1
 
- [x] Für einen Testmonat stimmen Anzahl und Summe je Währung mit dem Excel-Export aus bexio überein.
- [ ] Jede gewählte Rechnung steht in der CSV, auch ohne Beleg.
- [ ] Zwei Rechnungen mit gleichem erzeugtem Namen ergeben zwei Dateien.
- [ ] Ein Lieferantenname wie `../../Test` schreibt keine Datei ausserhalb des Zielordners.
- [ ] Ein simulierter `429` führt zu einer Pause, nicht zu sofortiger Wiederholung.
- [ ] Nach Beenden ist der Token in keiner vom Programm geschriebenen Datei auffindbar.
- [ ] Von einem zweiten Gerät im selben Netzwerk ist die Oberfläche nicht erreichbar.
- [ ] Eine fremde Webseite im selben Browser kann keine Abfrage auslösen.
- [ ] Das Programm stellt keine Anfragen ausserhalb der Liste in Kapitel 4.
 
## 10. Technischer Vorschlag
 
- **Sprache:** TypeScript, für die Ausführung nach JavaScript übersetzt
- **Lokales Programm:** Node.js mit eingebautem HTTP-Server und `fetch`
- **Oberfläche:** HTML, CSS und JavaScript ohne Framework
- **Tests:** `node:test` für Namensregeln und Zuordnung, Playwright für den Ablauf, bexio simuliert
- **Testdaten:** ausschliesslich erfunden, keine echten Belege und Tokens im Repository
 
```text
/packages/core     Abfragen, Zuordnung, Namensbausteine, CSV
/apps/local        lokaler Server, Dateiausgabe
/apps/extension    Browser-Erweiterung (Etappe 2)
/ui                gemeinsame Oberfläche
/docs              Anforderungen, Token-Anleitung
```
 
## 11. Offene Fragen
 
1. Soll das Angebot gratis bleiben, und wer leistet Support?
2. ~~Unter welcher Lizenz wird der Quellcode veröffentlicht?~~ Entschieden am 22.12.2026: MIT.
3. ~~Tritt die AlpineLink GmbH als Herausgeberin auf?~~ Entschieden am 22.12.2026: Ja.
4. Gilt Ziffer 4.4 der Marketplace-AGB für kundeneigene Tokens?
5. Reicht Chrome und Edge für Etappe 2, oder braucht es auch Firefox und Safari?
 
## Quellen
 
- bexio API-Dokumentation: https://docs.bexio.com/ (abgerufen am 22.12.2026)
- bexio AGB Marketplace, November 2024: https://cdn.www.bexio.com/assets/content/documents/legal/bexio_marketplace_agb_DE.pdf
 