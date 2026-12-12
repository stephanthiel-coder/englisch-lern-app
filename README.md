# My English – persönliche Englisch-Lern-App

Lokale Web-App (PWA) zum täglichen Lernen von Alltagsenglisch: häufige Wörter, viele Verben, Phrasal Verbs, Wortkombinationen und natürliche Redewendungen, mit Wiederholungssystem, eigenem Wörterbuch und Statistiken.

## Starten

```bash
npm install        # einmalig
npm start          # baut die App und startet sie auf http://localhost:4173
```

Im Heimnetz aufs Handy: `npm run start:lan` und auf dem Handy die angezeigte Adresse `http://<IP-des-Macs>:4173` öffnen (nur solange der Mac läuft; ohne HTTPS keine Installation/Offline-Nutzung auf dem Handy – dafür siehe „Dauerhaft im Internet erreichbar machen“).

Für die Entwicklung: `npm run dev` (ohne Offline-Modus). Tests: `npm test`. Typprüfung: `npm run typecheck`.

**Als App installieren:** http://localhost:4173 in Chrome/Edge öffnen → Installieren-Symbol in der Adressleiste (bzw. Menü → „App installieren“). In Safari (macOS): Ablage → „Zum Dock hinzufügen“. Die App läuft dann in einem eigenen Fenster und funktioniert offline. Der lokale Server muss nur beim ersten Öffnen und für Updates laufen.

**Online-Version:** https://stephanthiel-coder.github.io/englisch-lern-app/ – aktualisieren mit `npm run deploy` (baut, testet und veröffentlicht `dist/` auf dem Branch `gh-pages`).

**Andere Hosting-Möglichkeiten:** Der Ordner `dist/` nach `npm run build` ist eine rein statische Website und kann kostenlos z. B. über GitHub Pages, Netlify oder Cloudflare Pages veröffentlicht werden. Achtung: Die Lerndaten liegen trotzdem nur im jeweiligen Browser – eine andere Adresse bedeutet einen anderen (leeren) Speicher. Vorher Lernstand exportieren und dort wiederherstellen.

## Technik

- React 18 + TypeScript, Vite
- IndexedDB über Dexie (alle Vokabeln, Lernstände, Tagespläne, Lernhistorie, Einstellungen)
- Service Worker + Web-App-Manifest (Offline-Nutzung, Installation)
- PapaParse für CSV, Vitest + fake-indexeddb für Tests
- Optional: `@anthropic-ai/sdk` für KI-Vorschläge (nur mit eigenem API-Schlüssel)

```
src/
  domain/      reine, getestete Logik (keine UI, keine Speicherung)
    types.ts     Datenmodell (eine gemeinsame Item-Struktur für App- und eigene Vokabeln)
    srs.ts       Wiederholungslogik
    plan.ts      Tageslernplan (deterministisch)
    session.ts   Ablauf einer Lerneinheit
    quiz.ts      Abfragetypen
    stats.ts     Statistiken
    csv.ts       CSV-Import/-Export
    backup.ts    JSON-Sicherung, Zusammenführen
    normalize.ts Duplikaterkennung
  db/db.ts     IndexedDB-Schema
  services/    repo.ts (einzige Schnittstelle zur Datenbank), autofill.ts (Vorschläge)
  data/seed/   App-Wortschatz (JSON) und Lernpfad
  ui/          Oberfläche
tests/         Unit- und Integrationstests
```

## Wo liegen die Daten?

Lokal im Browser (IndexedDB der Adresse `localhost:4173`). Kein Konto; optional ein verschlüsselter Abgleich zwischen Geräten (siehe unten). Werden die Browserdaten gelöscht, ist der Lernstand ohne Export verloren. Die App bittet den Browser um „dauerhaften Speicher“; ob er das gewährt, steht in den Einstellungen.

**Sichern:** Einstellungen → „Lernstand exportieren“ (JSON mit allem: Vokabeln, Status, Wiederholungsdaten, Notizen, Historie). Der API-Schlüssel wird nie exportiert.
**Wiederherstellen:** Einstellungen → „Lernstand wiederherstellen …“ → Vorschau → *Zusammenführen* (nichts wird gelöscht, neuerer Lernstand gewinnt, Duplikate werden übersprungen) oder *Vollständig ersetzen* (nur nach Eingabe von „ERSETZEN“).
**CSV:** Export des Wortschatzes für Excel; Import eigener Vokabeln mit Vorschau, Spaltenzuordnung, Prüfung auf unvollständige Zeilen und Duplikate (vorhandene Einträge werden nie überschrieben).

## Lernlogik

- **Status:** Neu → In Wiederholung → Sicher beherrscht (nur durch deinen Klick). Häufiges Anzeigen macht nichts „sicher“.
- **Tagesplan:** wird einmal pro Tag erzeugt und gespeichert (Neuladen ändert ihn nicht). Standard: 25 neue Inhalte aus dem Lernpfad (gemischt: ~7 Verben, 5 Redewendungen, 3 Phrasal Verbs, 4 Substantive, 3 Adjektive/Adverbien, 3 Wortkombinationen je 25), bis zu 5 eingeplante eigene Vokabeln, alle fälligen Wiederholungen (schwierige zuerst). Jede Antwort wird sofort gespeichert – nach dem Schließen geht es an derselben Karte weiter.
- **Neue Inhalte:** erst Vorstellungskarte mit allen Infos, einige Karten später aktive Abfrage (Deutsch→Englisch, Englisch→Deutsch oder Lückentext).
- **Wiederholungsabstände:** gewusst → 1, 2, 4, 7, 14, 30, 60, 120 Tage. „Fällt mir schwer“ → zurück auf Anfang, morgen wieder fällig, als schwierig markiert, und noch heute erneut abgefragt (nach 4 Karten, beim zweiten Mal schon nach 2). Schwierige Wörter steigen nur halb so schnell auf; nach 3 Erfolgen in Folge verschwindet die Markierung. „Kann ich sicher“ → sofort raus aus der Wiederholung, bleibt im Wörterbuch; über „Wieder lernen“ jederzeit zurückholbar.
- **Eigene Vokabeln:** Status „Neu“; Hinzufügen ist kein Lernen. Optionen: sofort lernen / zum nächsten Lerntag / für später. Anzahl pro Tag einstellbar.

## Funktionsumfang Version 1

Vollständig umgesetzt: Tagesplan, Lerneinheit mit drei Abfragetypen und optionaler Tipp-Prüfung, Wiederholungslogik, schwierig/sicher-Markierung, Wörterbuch mit Suche (Englisch, Deutsch, Beispielsätze, Notizen) und Filtern, verwandte Ausdrücke, eigene Vokabeln (Hinzufügen, Bearbeiten, Löschen mit Bestätigung, Duplikaterkennung), Vorschläge aus dem App-Wortschatz (offline), CSV-Import/-Export, JSON-Sicherung/-Wiederherstellung, Statistiken (gelernt/sicher/Wiederholung/schwierig, Verben, Redewendungen, eigene, pro Woche, Verlauf, Lernzeit, Serie), Zusatzübung „schwierige Wörter“, „+10 weitere neue Inhalte“, Offline-Betrieb, Installierbarkeit, Hell/Dunkel-Modus, Tastaturbedienung (Enter = Lösung, 1/2/3 = Bewertung).

**Wortschatz:** 1.253 Einträge – 230 Verben, 199 Phrasal Verbs, 200 Substantive, 219 Adjektive/Adverbien, 230 Redewendungen/Gesprächsformulierungen, 175 Wortkombinationen; jeder mit deutscher Bedeutung, Beispielsatz und Übersetzung, viele mit Verwendung, Kombinationen und Hinweisen (falsche Freunde, US/UK). Die Inhalte wurden KI-generiert und anschließend in einem zweiten Durchgang Eintrag für Eintrag überarbeitet; einzelne holprige Sätze sind trotzdem möglich – jeder Eintrag lässt sich in der App bearbeiten.

**Optional / benötigt Einrichtung:** KI-Ergänzung beim Hinzufügen eigener Vokabeln. Benötigt einen eigenen, kostenpflichtigen Anthropic-API-Schlüssel (console.anthropic.com), einzutragen unter Einstellungen. Ohne Schlüssel ist die Funktion deaktiviert; alles andere funktioniert ohne Internet und ohne Schlüssel.

**Datenquellen-Lizenzen:** siehe Abschnitt B1/B2-Wörterbuch.

**Noch nicht umgesetzt:** Aussprache/Audio, Spracherkennung, Themenlisten (Travel, Work …), Schwierigkeitsstufen, Grammatik, Mini-Dialoge.

## B1/B2-Wörterbuch (ohne KI erzeugt)

Zusätzlich zum kuratierten Alltagswortschatz enthält die App 4.732 Einträge der Stufen B1 (2.161) und B2 (2.571) aus der **CEFR-J Wordlist**; 253 weitere B1/B2-Wörter waren schon im kuratierten Teil und sind dort mit ihrer Stufe markiert. Insgesamt: 2.347 B1- und 2.628 B2-Einträge. Etwa 230 Wörter der Liste fehlen, weil keine der Quellen eine Übersetzung lieferte.

Erzeugt wird alles deterministisch von `tools/build_cefr.py` (Python, keine Abhängigkeiten, keine API/KI):

```bash
sh tools/download_sources.sh raw-data     # lädt die freien Quellen (~130 MB)
python3 tools/build_cefr.py --raw raw-data # schreibt public/data/cefr.json
```

- **Stufen:** CEFR-J Wordlist 1.5 (Yukio Tono, TUFS; frei nutzbar mit Quellenangabe)
- **Bedeutungen:** deutsches Wiktionary (CC BY-SA 4.0, via kaikki.org), Ersatz: Ding-Wörterbuch TU Chemnitz (GPL). Unter mehreren Kandidaten wird die Bedeutung gewählt, die in echten deutschen Übersetzungen von Sätzen mit dem englischen Wort am häufigsten vorkommt (Tatoeba); Fachbedeutungen ([techn.], [med.] …) werden nachrangig behandelt.
- **Beispielsätze:** Wiktionary, sonst Tatoeba (CC BY 2.0 FR), bevorzugt Sätze, deren Übersetzung die gewählte Bedeutung enthält.
- **Reihenfolge:** innerhalb jeder Stufe nach Häufigkeit; weitere Bedeutungen bereits bekannter Wörter (z. B. „want“ als Substantiv) kommen ans Ende und sind als solche gekennzeichnet.

Die Qualität ist gut, aber automatisch: Einzelne Bedeutungen oder Beispielsätze können unpassend sein – jeder Eintrag ist in der App bearbeitbar (Bearbeitungen werden bei späteren Daten-Updates nicht überschrieben). Nach einem Neubau `CEFR_DATA_VERSION` in `src/data/cefr.ts` und `VERSION` im Skript gemeinsam erhöhen.

In der App: Wörterbuch-Filter **B1**/**B2**, Stufen-Kennzeichnung an jedem Eintrag, Fortschritt je Stufe in der Statistik und unter Einstellungen → „Neue Wörter aus“ die Wahl zwischen Alltagsenglisch-Pfad (danach B1, dann B2), nur B1, nur B2 oder B1+B2.

## Eigene Vokabeln: ein Wort genügt (offline, ohne KI)

Beim Hinzufügen reicht ein englisches **oder** deutsches Wort bzw. eine Redewendung. Die App schlägt passende Einträge vor (Bedeutung, Wortart, Beispielsatz mit Übersetzung); ein Tipp darauf füllt alle Felder aus, danach kann alles bearbeitet werden. Gesucht wird zuerst im App-Wortschatz (markiert mit „schon im Wörterbuch“), dann im Offline-Nachschlagewerk `public/data/lexicon.json` mit rund 30.800 Einträgen, darunter etwa 10.000 Redewendungen und Phrasal Verbs.

Das Nachschlagewerk erzeugt `tools/build_lexicon.py` aus denselben freien Quellen wie das B1/B2-Wörterbuch. Aufgenommen werden alle englischen Stichwörter aus Wiktionary/Ding, die in Alltagssätzen (Tatoeba) tatsächlich vorkommen: Wörter mindestens 3-mal, Wendungen mindestens 2-mal. Die Datei wird beim ersten Öffnen des Formulars geladen und für die Offline-Nutzung zwischengespeichert. Neu erzeugen: `npm run build:lexicon` (nach `sh tools/download_sources.sh raw-data`).

## Wiederholung bis „sicher“

Gewusste Wörter bleiben „In Wiederholung“ und kommen immer wieder: mit wachsendem Abstand (1, 2, 4, 7, 14 … Tage), aber höchstens nach der eingestellten Zeit (Einstellungen → „Gewusste Wörter spätestens wiederholen nach“, Standard 30 Tage). So geht es weiter, bis du sie als „Kann ich sicher“ markierst. Die Startseite zeigt die Tagesauswertung (neu gelernt, gewusst, schwer, sicher) und die Gesamtzahl „In Wiederholung“.

## Geräte synchronisieren

Einstellungen → „Geräte synchronisieren“: auf dem ersten Gerät „Sync einrichten“, auf weiteren den angezeigten Code eingeben. Abgeglichen wird beim Öffnen, alle 3 Minuten bei Änderungen und beim Verlassen. Der Lernstand wird im Browser verschlüsselt (AES-GCM, Schlüssel aus dem Code); der Server (`sync-worker/`, Cloudflare Worker + KV, kostenloser Plan) speichert nur den verschlüsselten Block. Bei Unterschieden gilt je Wort die letzte Änderung, beim Tagesplan der mit mehr Fortschritt. Geht der Code verloren und gibt es kein verbundenes Gerät mehr, sind die Online-Daten nicht wiederherstellbar.

Live-Test gegen den Server: `SYNC_URL=<Adresse> npx vitest run --config vitest.live.config.ts`.

## Wortschatz erweitern

Neue Einträge in die passende Datei unter `src/data/seed/` schreiben, prüfen mit `node scripts/validate-seed.mjs src/data/seed/<datei>.json <präfix>`, dann `SEED_VERSION` in `src/data/seed/index.ts` erhöhen. Bestehende Lernstände bleiben erhalten; von dir bearbeitete Einträge werden nicht überschrieben.
