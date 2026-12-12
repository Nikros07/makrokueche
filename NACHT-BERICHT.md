# NACHT-BERICHT – Makroküche

Datum: 2026-12-12 (Lauf 04:00 UTC, Cloud) · Start-Commit: `604be41` (main) · Branch: `claude/nacht`
Tests: `node --test` vorher 216 grün → nachher **253 grün**. GitHub Pages baut nur `main`, die Live-Seite ist unverändert.

## Fertig

- **Fehler** beschädigter localStorage (`weights: [null]`, `shopping.selections: null`) brach App mit TypeErrors ab → Form wird beim Laden repariert (`01da66d`).
- **Fehler** doppelte Rezept-IDs beim Import: Bearbeiten/Löschen traf immer das erste → Doppelte bekommen neue ID (`01da66d`).
- **Fehler** `#/heute/2026-02-31` zeigte den 3. März, Speichern scheiterte → `isValidISODate`, ungültig = heute (`18dc7fb`); Grenzfall-Tests (leere Rezepte, Portionen 0, Schalttag, Jahreswechsel).
- **Kühlschrank-Funktion**: Reiter `#/rezepte/kuehlschrank` (Kurzform `#/kuehlschrank`). Vorrat per Freitext/Vorschlägen/Schnellknöpfen, abschaltbare Basisvorräte (Salz, Pfeffer, Öle, Senf, Essig, Brühe), Rangliste eigener + Starter-Rezepte nach Abdeckung mit „Fehlt noch: …", Stil- und Restbudget-Chips, Filter, „Fehlendes auf die Einkaufsliste", Detailansicht mit Radar und „Gekocht – ins Tagebuch" (`ecec9b0`, `36b7e28`). Logik in `core/fridge.js` mit Tests; `pantry` im State, Export Version 3 (Import nimmt 1–3), Cache `makrokueche-v4`.
- **Doku**: CLAUDE.md-Abschnitt Kühlschrank, Dateiliste (`9d256ba`).
- Im headless Chromium angesehen (390 px dunkel, 1280 px hell): keine Konsolenfehler.

## Eve muss prüfen

- Am Handy: passen die vier Reiter in die Leiste (unter 420 px enger gesetzt)?
- Nach dem Merge nach `main`: erscheint „Neue Version aktiv" (Cache v4)?
- Ist die Reihenfolge der Rezepte mit deinem echten Vorrat sinnvoll? Gefällt der Text der Einkaufslisten-Einträge („Tomatenmark – 20 g (Rezeptname)")?

## Entscheidungen

| Projekt | Frage | Empfehlung |
|:--|:--|:--|
| Makroküche | „Käse" wird Gouda zugeordnet; Rezept mit Feta zählt als fehlend. Oberbegriffe einführen? | Erst so lassen; die Vorschläge zeigen Feta/Cheddar direkt |
| Makroküche | Fehlende Mengen gelten für die Grundportionen. Nach gewählten Portionen skalieren? | Nur bei Bedarf nachrüsten |
| Makroküche | Export v3 wird von älteren App-Fassungen abgelehnt | Lassen (eine Nutzerin, PWA aktualisiert sich) |
| Makroküche | `claude/nacht` nach `main` mergen (= Live-Seite ausrollen)? | Ja, nach kurzem Blick am Handy |
