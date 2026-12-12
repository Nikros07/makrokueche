# Nachtbericht Makroküche, 11./12.12.2026

**Kurzfassung**
- Neu: **Kühlschrank** (`#/kuehlschrank`, Umschalter „Einkauf | Kühlschrank“): Vorräte eintragen, die App rechnet Gramm für eine Mahlzeit oder den Rest des Tages, dazu „Das könntest du kochen“.
- Zwei **bestehende Fehler** gefunden und an der Wurzel behoben: Rezepte-Filterchips (nach dem Klick war nichts mehr passend) und veralteter Zustand beim Zurücknavigieren (Einkaufshaken gingen verloren).
- Volltest der ganzen App im Browser: Willkommens-Assistent, Heute, Rechner, Rezepte, Wochenplan, Einkauf, Profil, Einstellungen, Kühlschrank, beide Themes, Desktop und 375 px, alte Adressen, Tastatur, Service Worker offline, Manifest, alter Datenstand ohne neue Felder. Keine Konsolenfehler.
- `node --test`: **262 von 262 grün.**
- **Nichts committet, nichts gepusht** (deine Entscheidung). Offen für dich: echte Handy-Installation, echte KI-Keys, Commit und Push.

## Fertig

### Kühlschrank (neu)
- `public/js/core/fridge.js` (Rechenkern), `views/kuehlschrank.js`, `css/views/kuehlschrank.css`, `test/fridge.test.js` (20 Tests), Zustandsfeld `fridge` in `store.js`/`api.js` (max. 100 Einträge, 1 bis 20000 g, Export/Import, alter Zustand lädt als leere Liste), Symbol in `ui.js`, versteckte Route in `app.js`, Umschalter in `einkauf.js`, `sw.js` auf `makrokueche-v4` mit den drei neuen Dateien.
- Verhalten geprüft: Suche und Freitext, leerer Kühlschrank, unbrauchbare Zutaten (nur Gewürze/Getränke), zu wenig Vorrat (ehrliche Meldung mit den zwei größten Lücken und Lückenfüller-Vorschlägen), Stückware in ganzen Stücken, Ziel „Pro Mahlzeit“ und „Rest des Tages“, „Gegessen“, „Im Rechner öffnen“, „Auf die Einkaufsliste“, „Alles leeren“ mit Rückfrage. Ein Ergebnis per Hand nachgerechnet, stimmt überein.
- Der Rechner nimmt nie mehr Gramm, als im Kühlschrank liegen.

### Gefundene und behobene Fehler
1. **Rezepte-Filterchips** (`public/js/views/rezepte.js`): Die Optionen kamen aus `SLOTS` (Feld `id`), die Chipzeile liest aber `value`. Nach dem Klick war der Filter `undefined`, nichts passte, „Kein Rezept passt zur Auswahl“. Jetzt auf `{ value, label }` abgebildet. Geprüft: Abend 8, Snack 6, Frühstück 8, Alle 30, immer nur ein Chip gewählt.
2. **Veralteter Zustand** (`public/js/app.js`, `renderCurrent()`): Einkauf speichert über die API, ohne `ctx.state` nachzuführen. Beim Wechsel zu „Heute“ und zurück wären Haken und eigene Einträge weg gewesen. Jetzt wird bei jedem Rendern frisch gelesen (lokal, synchron, kostet nichts). Geprüft: Haken und eigener Eintrag bleiben erhalten.

### Getestet ohne Befund
- **Alter Datenstand** ohne `diary`, `plan`, `prefs`, `fridge` lädt ohne Verlust.
- **Rechner:** Freitext (mit unbekannter Zutat und Warnung), Suche per Tastatur, eigene Zutat, „Als Rezept speichern“, „Zum Tagebuch“.
- **Rezepte:** 30 Starter, Detailblatt, „Zu meinen Rezepten“ (nie doppelt), „Meine“.
- **Wochenplan:** Rezept in Slot legen, Portionen ±, entfernen, „Als gegessen eintragen“ (zwei Tagebucheinträge), „Woche auf die Einkaufsliste“ mit Rückfrage „Ersetzen“ und Weiterleitung.
- **Einkauf:** Mengen skalieren mit Portionen (4 Portionen = 400 g), Haken, eigener Eintrag, „Haken zurücksetzen“, „Liste leeren“ mit Rückfrage und Abbrechen.
- **Profil:** Ungültiges Alter wird mit Klartext abgelehnt und nicht gespeichert; gültige Änderung (Keto, Abnehmen) wird gespeichert und wirkt auf „Heute“.
- **Alte Adressen:** `#/gewicht` → `#/ich/gewicht`, `#/profil` → `#/ich/profil`, `#/plan` → `#/rezepte/plan`.
- **Tastatur:** Tab erreicht alles, Fokusrahmen sichtbar (2 px Gold), Enter öffnet, Escape schließt Blätter und gibt den Fokus zurück. Alle Bedienelemente haben Namen.
- **Service Worker:** Cache `makrokueche-v4` mit 48 Dateien, alle aus `SHELL` vorhanden. **Offline:** Server gestoppt (Port antwortet nicht), Seite neu geladen, App und Daten laden vollständig.
- **Manifest:** Name, `start_url` und `scope` relativ, standalone, drei PNG-Icons und SVG (alle 200), Apple-Icon, Shortcuts Heute und Rechner.
- **Elfenbein** auf dem Desktop (Heute, Wochenplan) sauber lesbar.

### Dokumentation
- `CLAUDE.md` hat jetzt den Abschnitt „Kühlschrank (12/2026)“ (Dateien, Zustand, Rechenkern, Regel „Zustand frisch lesen“, Regel für Filterchips).

## Eve muss prüfen
- **Echte Handy-Installation** (Zum Home-Bildschirm, Offline im Flugmodus): nicht prüfbar, nur Desktop-Browser. Die Installierbarkeit selbst ist über Manifest und Service Worker abgesichert.
- **Echte KI-Keys:** nicht getestet, nur der lokale Parser. Mit Keys prüfen: Einstellungen → „KI testen“ und eine Rechner-Eingabe mit unbekannter Zutat.
- **„Teilen“ in der Einkaufsliste:** im Vorschau-Fenster nicht prüfbar (keine Zwischenablage, die App zeigt dann „Kopieren nicht möglich“). Auf dem Handy sollte das Teilen-Menü aufgehen.
- **Beobachtung:** „Ins Tagebuch“ und „Auf die Einkaufsliste“ bei einem Starter-Rezept legen still eine Kopie unter „Meine“ an. Sieht gewollt aus, ist nicht geändert. Entscheidung in `Desktop/ENTSCHEIDUNGEN.md`.
- **Kleinigkeiten, nicht geändert:** Begrüßung „Guten Abend“ auch bei vergangenen Tagen; der Lückenfüller (z. B. Zander) landet im Slot „Snack“; das Wegklicken des Installationshinweises wurde nicht geprüft.
- **Commit und Push:** nicht gemacht. Geändert: `CLAUDE.md`, `public/js/{api,app,store,ui}.js`, `public/js/views/{einkauf,rezepte}.js`, `public/sw.js`, `test/{pwa,store}.test.js`. Neu: `public/js/core/fridge.js`, `public/js/views/kuehlschrank.js`, `public/css/views/kuehlschrank.css`, `test/fridge.test.js`.
  Zusätzlich liegt ein lokaler, nicht gepushter Commit `685e4af` (Umbau-Sitzung: CLAUDE.md bereinigt, neue Tests). Vorschlag: beides zusammen auf `main` und pushen, danach den neuen Pages-Lauf abwarten. **Nie einen Lauf eines älteren Commits neu starten.** Unberührt geblieben: `.claude/` und `NACHT-BERICHT-2026-12-09.md`.
- Die Vorschau im Browser verliert bei jedem Neustart des Servers ihren lokalen Speicher. Das ist nur beim Testen so, in deinem echten Browser nicht.

## Nachtrag (12.12.2026)
Auftrag der Hauptsitzung, nur lokal, nichts committet:
- **Begrüßung:** `heute.js` zeigt „Guten Morgen/Tag/Abend“ nur noch für das heutige Datum, bei anderen Tagen die neutrale Überschrift „Tagebuch“. Geprüft mit `#/heute/2026-12-11`.
- **Lückenfüller:** landet jetzt im Slot nach Tageszeit statt immer in „Snack“. Neue reine Funktion `slotForHour()` in `core/diary.js` (bis 10 Uhr Frühstück, 11–14 Mittag, 15–16 Snack, 17–20 Abend, ab 21 Snack), 1 neuer Test. Geprüft: um 11 Uhr ging „Zander“ ins Mittag.
- **Installationshinweis wegklicken:** funktioniert, kein Fehler. Hinweis verschwindet, Schlüssel `makrokueche.installDismissed` wird gesetzt, er bleibt nach Navigation und Neuladen weg, nur auf „Heute“ sichtbar.
- `node --test`: **263 von 263 grün.** Konsole ohne Fehler. Vorschau-Server beendet.
- In `ENTSCHEIDUNGEN.md` ist der Punkt „Guten Abend“ damit erledigt.
