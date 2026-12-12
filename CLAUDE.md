# Makroküche

Persönliche Ernährungs-App für eine Nutzerin (kein Login). Funktionen: Makro-Ziele aus einem
Fragebogen, Makro-Rechner für Zutaten mit KI-Unterstützung, gespeicherte Rezepte, Einkaufsliste,
Gewichts-Tracker. Ernährungsstile: Ausgewogen, Low Carb, Keto, Primal, Carnivore.

Funktional an Foodpunk angelehnt (Fragebogen → persönliche Makros, Kohlenhydrat-Stufen, Rezepte grammgenau,
Einkaufsliste). Design, Texte, Name und Rezepte sind eigenständig. Nichts von Foodpunk kopieren.

## Umbau 11/2026: reine Browser-App für GitHub Pages

Die App läuft ohne eigenen Server als statische Seite (GitHub Pages, Unterpfad `/<repo>/`).

- **Kein Server-API.** `public/js/api.js` ist eine lokale API (Methoden siehe "Lokale API"):
  Daten über `public/js/store.js` in `localStorage`, KI über `public/js/ai.js` direkt aus dem Browser.
- **Alle Pfade relativ** (`css/app.css`, `js/app.js`, `data/foods.json`, `css/views/x.css`, `sw.js`,
  `manifest.webmanifest`, `icon.svg`). Kein führender Schrägstrich, sonst bricht der Unterpfad.
- **Speicher-Schlüssel:** `makrokueche.state.v1` (State), `makrokueche.settings.v1` (Einstellungen),
  `makrokueche.draft` (sessionStorage, Rechner-Entwurf).
- **Einstellungen:** `Settings = { geminiKey, openrouterKey, geminiModel, openrouterModel }`.
  Die Keys gibt die Nutzerin in der Profil-Ansicht ein. Sie liegen nur im `localStorage` dieses Browsers,
  stehen nie im Repo, nie im Export und gehen nur an Google bzw. OpenRouter.
- **Neue api-Methoden:** `api.getSettings()`, `api.saveSettings(s)`, `api.exportData()`, `api.importData(obj)`.
  - Export: `{ app: "makrokueche", version: 1, exportedAt: ISO, state: State }` (ohne Einstellungen/Keys).
  - Import: prüft `app`/`version` und jeden Teil mit denselben Regeln wie beim Speichern, ersetzt dann den State.
- **store.js:** `createStore(storage = globalThis.localStorage)` mit `getState, saveProfile, setWeight,
  deleteWeight, createRecipe, updateRecipe, deleteRecipe, saveShopping, getSettings, saveSettings,
  exportData, importData`. Synchron, wirft `Error` mit deutschem Text bei ungültigen Eingaben
  (Grenzen stehen in `store.js`). Kaputtes JSON im Speicher: Rohtext unter
  `makrokueche.state.kaputt` sichern, mit leerem State weitermachen.
- **ai.js (Browser):** dieselbe Kette Gemini → OpenRouter → lokaler Parser, dieselbe Nachprüfung.
  Gemini im Browser **ohne** den Header `Api-Revision` (CORS erlaubt nur `x-goog-api-key` und
  `content-type`, per Preflight geprüft). Antwort tolerant lesen: letzter `steps[]`-Eintrag vom Typ
  `model_output`, sonst `outputs[]`/`output_text`. OpenRouter erlaubt Browser-Anfragen (CORS `*`).
- **CSP** als Meta-Tag in `index.html`: `default-src 'self'; connect-src 'self'
  https://generativelanguage.googleapis.com https://openrouter.ai; img-src 'self' data:;
  style-src 'self' 'unsafe-inline'; base-uri 'self'`.
- **Lokale Vorschau:** `server.js` ist nur noch ein kleiner statischer Dateiserver für `public/`.
- **Veröffentlichung:** `.github/workflows/pages.yml` lädt `public/` zu GitHub Pages hoch.

## Umbau 12/2026: "Maison Noir" (installierbare App)

- **Design:** Gold auf Tiefschwarz (Nacht) und Elfenbein, per `data-theme` auf `<html>` (`nacht`, `elfenbein`, sonst automatisch).
  Theme in `state.prefs.theme` und als Text unter `makrokueche.theme`. Nur Variablen aus `app.css`, keine festen Farben in Ansichten.
- **Routen:** Tabs `#/heute` (Start), `#/rechner`, `#/rezepte/<entdecken|meine|plan>`, `#/einkauf`, `#/ich/<gewicht|profil|einstellungen>`.
  Alias: `#/gewicht`, `#/profil`, `#/plan`. Ohne Profil immer `#/ich/profil` (Willkommens-Assistent). `heute` nimmt auch ein Datum als Unterroute.
- **ctx** zusätzlich: `sub, setSub, today, prefs, starters, applyTheme, install, embedded` (embedded nur in Unteransichten von "Ich").
- **State v2** (additiv): `diary { "YYYY-MM-DD": DiaryEntry[] }`, `plan { datum: { fruehstueck|mittag|abend|snack: {recipeId, portions} } }`,
  `prefs { theme, onboarded }`; Rezepte optional mit `steps, minutes, slot, origin`. Export `version: 2`, Import akzeptiert 1 und 2.
  API neu: `addDiaryEntry, deleteDiaryEntry, setPlanItem, savePrefs`. `deleteRecipe` räumt den Plan auf, Tagebuch bleibt (Schnappschuss).
- **Starter-Rezepte** (`data/recipes.json`, 30 Stück): "Zu meinen Rezepten" legt eine Kopie mit `origin: "starter:<id>"` an (`ensureOwnRecipe`, nie doppelt).
- **Radar** (`core/radar.js`, `ui.radar()`): 6 Achsen Energie, Eiweiß, Fett, Kohlenhydrate, Ballaststoffe, Sättigung; äußerer Ring = 150 % des Ziels.
  `core/suggest.js` schlägt Lückenfüller vor, `core/diary.js` und `core/plan.js` rechnen Tagebuch und Wochenplan.
- **PWA:** Manifest mit Icons und Shortcuts, `sw.js` cached alle Dateien (offline lauffähig). Neue Datei unter `public/` => `SHELL` in `sw.js` ergänzen (`node --test` meldet es).
- **Git:** `.gitignore` darf `public/data/` nicht ausschließen (Muster `/data/` statt `data/`).

## Kühlschrank (12/2026)

Die Nutzerin trägt ein, was sie da hat. Die App rechnet Gramm so, dass eine Mahlzeit (oder der Rest des Tages) die Makro-Ziele trifft.

- **Route** `#/kuehlschrank`, versteckt: gehört per `navId: 'einkauf'` zum Tab Einkauf (Umschalter "Einkauf | Kühlschrank" oben in `einkauf.js`).
- **Dateien:** `core/fridge.js` (reine Logik), `views/kuehlschrank.js`, `css/views/kuehlschrank.css` (Präfix `.ks-`), `test/fridge.test.js`. Alle in `SHELL` von `sw.js`.
- **State:** `fridge: [{ id, foodId, name, grams, per100, source }]`, höchstens 100 Einträge, Gramm 1 bis 20000. API `api.setFridge(list)`; alter State ohne `fridge` lädt als `[]`, Export/Import nehmen das Feld mit.
- **`composeMeal(fridge, target, foods, { style, maxPicked })`** → `{ status: "ok"|"close"|"empty"|"unusable", items, total, gaps, message, fillers }`.
  Schrittweise Verbesserung (5-g-Schritte, Stückware in ganzen Stücken, höchstens 6 Zutaten), Gewürze und Getränke zählen nicht mit, Ergebnis immer höchstens so viel wie im Kühlschrank liegt.
  `cookable(starters, fridge, resolve)` zeigt Starter-Rezepte, bei denen höchstens eine Zutat fehlt.
- **State frisch lesen:** `renderCurrent()` in `app.js` holt bei jedem Rendern `api.getState()`. Ansichten wie Einkauf speichern über die API ohne `ctx.refresh()`; ein alter `ctx.state` würde sonst Änderungen beim Zurücknavigieren verlieren.
- **Filter-Chips** (`chipRow`) lesen `o.value`. Optionen aus `SLOTS` (haben `id`) deshalb immer auf `{ value, label }` abbilden.

## Regeln

- Keine npm-Abhängigkeiten. Nur Node 24 Bordmittel (`node:http`, `node:fs`, `node:test`, globales `fetch`).
- Sprache der Oberfläche: Deutsch, echte Umlaute. Zahlen im Format `de-DE`.
- `.env` niemals lesen, ausgeben, loggen oder committen. Keys erscheinen in keiner Antwort und keinem Log.
- An die KI geht nur der Zutatentext. Keine Profil-, Gewichts- oder sonstigen persönlichen Daten.
- Nur kostenlose KI-Modelle. Modellnamen kommen aus den Einstellungen der App, Standardwerte siehe "KI-Kette".
- Nährwerte kommen aus `public/data/foods.json`. KI-Schätzungen nur für unbekannte Zutaten, immer als
  Schätzung markiert (`source: "ai"`).
- Kein `innerHTML` mit Nutzerdaten. DOM über `h()` aus `public/js/ui.js` oder `textContent` bauen.
- Inhalte nie mit dem nativen `el.replaceChildren(a, b)` setzen, sondern mit `fill(el, a, b)` aus `ui.js`:
  das native überspringt `null` nicht, sondern schreibt den Text "null" in die Seite.
- Pfade in `server.js` und Tests immer relativ zu `import.meta.dirname`, nie relativ zum Arbeitsverzeichnis.
- Keine Commits oder Pushes ohne Auftrag.

## Start und Test

- Lokale Vorschau: `node server.js` (oder `npm start`), dann http://127.0.0.1:5175 (`PORT`, `HOST` überschreibbar).
- Tests: `node --test` (oder `npm test`). `test/rules.test.js` prüft die Regeln oben (CSP, kein innerHTML,
  fill() statt replaceChildren, reine Kernmodule, keine Keys, keine Abhängigkeiten), `test/foods.test.js` die Lebensmitteltabelle.

## Dateien

```
server.js                  kleiner statischer Dateiserver für public/ (nur lokale Vorschau)
public/index.html          App-Hülle (CSP, Manifest, Splash, theme-boot.js)
public/css/app.css         Design-System "Maison Noir" (Variablen, Themes, Komponenten; Kommentarblock listet alle Klassen)
public/css/views/*.css     Zusatzstile je Ansicht (Präfix .heute- .plan- .einst- usw.)
public/js/app.js           Router, Navigation, ctx, Theme, Installation, Service Worker
public/js/theme-boot.js    setzt data-theme vor dem ersten Zeichnen
public/js/ui.js            h(), fill(), Formatierer, Toast, icon(), radar(), ring(), sparkline(), openSheet(), segmented(), stepper(), countUp()
public/js/api.js, store.js, ai.js   lokale API über localStorage, KI direkt aus dem Browser
public/js/core/*.js        reine Logik: macros, foodmatch, targets, shopping, weight, radar, suggest, diary, plan, starter
public/js/views/*.js       heute, rechner, rezepte, plan (Reiter in Rezepte), einkauf, ich (Container), gewicht, profil, einstellungen
public/data/foods.json     Lebensmitteltabelle;  public/data/recipes.json  30 Starter-Rezepte (nur lesbar)
public/sw.js               Service Worker (Cache-Name `makrokueche-vN`, volle Dateiliste; test/pwa.test.js hält beides aktuell)
public/manifest.webmanifest, public/icon.svg, public/icons/*.png   PWA; PNGs erzeugt von scripts/make-icons.mjs
test/*.test.js             node:test
```

## Datenformen

```js
// Nährwerte je 100 g. carbs = verwertbare Kohlenhydrate OHNE Ballaststoffe (EU-Konvention).
Per100 = { kcal, protein, fat, carbs, fiber }            // Zahlen, g bzw. kcal

Food = {
  id: "rinderhack",                 // kleinbuchstaben, a-z 0-9 und "-", eindeutig
  name: "Rinderhackfleisch",
  aliases: ["Rinderhack", "Hackfleisch vom Rind"],
  category: "fleisch",              // siehe CATEGORIES
  per100: Per100,
  units: { stueck: 60, el: 14 }     // optional: Einheit → Gramm. Schlüssel: stueck, el, tl, scheibe,
}                                   // becher, tasse, handvoll, zehe, dose, bund, prise, ml (g je ml)

CATEGORIES = ["fleisch","fisch","eier-milch","gemuese","obst","nuesse-samen","fette-oele",
              "getreide-beilagen","huelsenfruechte","gewuerze-sonstiges","getraenke"]

Ingredient = {
  name: "Rinderhack",               // Anzeigename
  grams: 200,
  foodId: "rinderhack" | null,
  per100: Per100,                   // immer gefüllt (aus DB kopiert, von KI geschätzt oder manuell)
  source: "db" | "ai" | "manual",
  note: ""                          // optional, z. B. "KI-Schätzung, kcal korrigiert"
}

Recipe  = { id, name, portions, ingredients: Ingredient[], createdAt,   // id: crypto.randomUUID()
            steps?, minutes?, slot?, origin? }                     // optional seit Maison Noir
Profile = { sex: "w"|"m", age, heightCm, weightKg,
            activity: "sitzend"|"leicht"|"aktiv"|"sehr-aktiv",
            goal: "abnehmen"|"halten"|"aufbauen",
            style: "ausgewogen"|"low-carb"|"keto"|"primal"|"carnivore",
            meals: 2|3|4, goalWeightKg: number|null }
WeightEntry = { date: "YYYY-MM-DD", kg }                  // ein Eintrag je Datum
Shopping = { selections: [{ recipeId, portions }],        // welche Rezepte, wie viele Portionen
             manual: [{ id, text, checked }],             // freie Einträge
             checked: { [key]: true } }                   // abgehakte berechnete Einträge
State = { profile: Profile|null, weights: WeightEntry[], recipes: Recipe[], shopping: Shopping,
          diary, plan, prefs }                              // v2-Felder siehe "Maison Noir"
```

## Lokale API (`public/js/api.js`)

`api = createApi()`; alle Methoden sind `async` und reichen an `store.js` bzw. `ai.js` durch. Ungültige
Eingaben werfen `Error` mit deutschem Klartext. Maßgeblich ist der Code, die Tabelle nennt die Kernmethoden.

| Methode | Antwort |
|---|---|
| `health()` | `{ ok: true, ai: { gemini: bool, openrouter: bool } }` (nur ob ein Key gesetzt ist) |
| `getState()` | `State` |
| `saveProfile(p)` | `Profile` |
| `setWeight(date, kg)`, `deleteWeight(date)` | `WeightEntry[]` (sortiert nach Datum) |
| `createRecipe(r)`, `updateRecipe(id, r)` | `Recipe` (`r = { name, portions, ingredients, … }`) |
| `deleteRecipe(id)` | `{ ok: true }`, räumt den Wochenplan auf |
| `saveShopping(s)` | `Shopping` |
| `addDiaryEntry(date, entry)`, `deleteDiaryEntry(date, id)` | Tagebuch des Tages |
| `setPlanItem(date, slot, item)`, `savePrefs(partial)` | Plan des Tages bzw. Prefs |
| `getSettings()`, `saveSettings(s)` | `Settings` (Keys nur im Browser) |
| `exportData()`, `importData(obj)` | Export-Objekt bzw. neuer State |
| `parseIngredients(text)` | `{ ingredients: Ingredient[], provider: "gemini"|"openrouter"|"lokal", warnings: string[] }` |

`parseIngredients`: Text 1 bis 2000 Zeichen, höchstens 20 KI-Anfragen je Minute, sonst `Error`.
`foods.json` wird beim ersten Aufruf einmal geladen.

## Kernmodule (`public/js/core/`, reine ES-Module, keine DOM- oder Node-APIs)

```js
// macros.js
round1(n)                              // auf 1 Nachkommastelle
atwaterKcal(per100)                    // 4*protein + 4*carbs + 9*fat + 2*fiber
checkPer100(per100)                    // → { ok, problems: string[], fixed: Per100 }
                                       //   Regeln: alle Werte ≥ 0, Makros ≤ 100, kcal ≤ 900,
                                       //   protein+fat+carbs+fiber ≤ 102,
                                       //   |kcal − atwater| ≤ max(25, 20 % von atwater), sonst
                                       //   fixed.kcal = gerundeter Atwater-Wert
ingredientMacros(ing)                  // → { kcal, protein, fat, carbs, fiber } für ing.grams
sumMacros(ingredients)                 // → Summe
perPortion(total, portions)            // → geteilt, portions < 1 wird wie 1 behandelt
macroPercents(m)                       // → { protein, fat, carbs } Energie-% (Summe ≈ 100, bei 0 kcal alles 0)

// foodmatch.js
normalize(str)                         // klein, ä→ae ö→oe ü→ue ß→ss, Satzzeichen weg, Mehrfach-Leerzeichen weg
findFood(query, foods)                 // → Food|null, bester Treffer über name + aliases (exakt > Wortanfang
                                       //   > enthält > einfache Plural-/Wortüberschneidung), null wenn unsicher
searchFoods(query, foods, limit = 8)   // → Food[] für Autovervollständigung
parseLine(text)                        // "200 g Rinderhack" | "2 Eier" | "1 EL Butter" | "1/2 Avocado" |
                                       // "1,5 l Milch" | "eine Prise Salz" → { amount, unit, name }
                                       // unit ∈ "g","kg","ml","l","stueck","el","tl","scheibe","becher",
                                       // "tasse","handvoll","zehe","dose","bund","prise" oder null
toGrams(parsed, food)                  // → Gramm|null (g/kg direkt, ml/l über food.units.ml oder 1 g/ml,
                                       //   sonst food.units[unit], ohne Einheit food.units.stueck)
splitIngredients(text)                 // Freitext an Zeilenumbruch, Komma, Semikolon, " und " trennen
parseIngredientsLocal(text, foods)     // → { ingredients: Ingredient[], warnings: string[] }
                                       //   unbekannte Zutat oder unbekannte Menge → Warnung, Zutat auslassen

// targets.js
STYLES                                 // Tabelle der Stile, siehe unten
calcTargets(profile)                   // → { bmr, tdee, kcal, protein, fat, carbs,
                                       //     perMeal: { kcal, protein, fat, carbs }, warnings: string[] }
styleFit(perPortionMacros, targets)    // → { fits: bool, label: string } Kohlenhydrate je Portion gegen perMeal.carbs

// shopping.js
buildShoppingList(recipes, selections, foods)
                                       // → [{ key, name, grams, category, fromRecipes: string[] }]
                                       //   Zutaten skaliert mit selection.portions / recipe.portions,
                                       //   zusammengefasst über foodId (sonst normalize(name)),
                                       //   key = foodId oder "x:" + normalize(name),
                                       //   category aus Food, sonst "gewuerze-sonstiges",
                                       //   sortiert nach CATEGORIES-Reihenfolge, dann Name
formatAmount(grams, food)              // → "250 g", "1,2 kg", bei food.units.stueck zusätzlich "≈ 3 Stück"
CATEGORY_LABELS                        // { fleisch: "Fleisch", ... } deutsche Überschriften
CATEGORIES                             // Reihenfolge wie oben

// weight.js
sortEntries(entries)                   // → nach Datum aufsteigend, neue Liste
movingAverage(entries, days = 7)       // → [{ date, kg }] Mittel der Einträge der letzten `days` Kalendertage
weightStats(entries, profile)          // → { start, current, change, bmi, weeklyRate, toGoal } oder null
                                       //   weeklyRate: kg je Woche aus den letzten 28 Tagen (lineare Regression),
                                       //   null bei unter 2 Einträgen; bmi/toGoal null ohne Profil bzw. Zielgewicht
```

### Zielberechnung (`calcTargets`)

- BMR nach Mifflin-St Jeor: `10*kg + 6.25*cm − 5*alter + (m ? 5 : −161)`.
- TDEE = BMR × PAL: sitzend 1.4, leicht 1.55, aktiv 1.7, sehr-aktiv 1.9.
- Ziel: abnehmen −15 %, halten 0, aufbauen +10 %.
- Schutzregeln (jede löst einen Eintrag in `warnings` aus):
  - BMI unter 18.5 und Ziel abnehmen → wird wie halten gerechnet.
  - Alter unter 18 und Ziel abnehmen → Defizit höchstens 10 %.
  - kcal nie unter BMR.
- Referenzgewicht für Eiweiß: `min(weightKg, 25 * (heightCm/100)^2)`.
- `STYLES[style] = { label, carbsGrams | carbsPercent, proteinPerKg: { abnehmen, halten, aufbauen }, hint }`
  - ausgewogen: carbsPercent 45, Eiweiß 1.6 / 1.4 / 1.8
  - low-carb: 50 g, Eiweiß 1.8 / 1.6 / 2.0
  - keto: 30 g, Eiweiß 1.7 / 1.5 / 1.8
  - primal: 100 g, Eiweiß 1.8 / 1.6 / 2.0
  - carnivore: 10 g, Eiweiß 2.0 / 1.8 / 2.2
- Fett = `(kcal − 4*protein − 4*carbs) / 9`, mindestens `0.6 g × Referenzgewicht`. Reicht die Energie nicht,
  werden zuerst die Kohlenhydrate gekürzt (nicht unter 0), dann Warnung.
- Alle Gramm auf ganze Zahlen, kcal auf 10 runden. `perMeal` = Tageswerte / `profile.meals`.

## KI-Kette (`public/js/ai.js`, läuft im Browser)

Reihenfolge: Gemini → OpenRouter → lokaler Parser (`parseIngredientsLocal`). Jeder Anbieter mit 20 s Timeout.
Fehlt ein Key, wird der Anbieter übersprungen. Scheitern beide, antwortet der lokale Parser mit
`provider: "lokal"` und einer Warnung.

Die KI bekommt: Anweisung, die Liste `id|name` aller Foods, den Zutatentext. Sie liefert JSON nach Schema:

```json
{ "items": [ { "name": "", "grams": 0, "foodId": "", "kcal": 0, "protein": 0, "fat": 0, "carbs": 0, "fiber": 0 } ] }
```

`foodId` ist eine id aus der Liste oder `""`. Die Nährwerte sind ihre Schätzung je 100 g.
`ai.js` vertraut der KI nur bei Name, Gramm und Zuordnung:

- gültige `foodId` → `per100` aus foods.json, `source: "db"`.
- sonst zuerst `findFood(name)` versuchen, erst dann KI-Schätzung durch `checkPer100`, `source: "ai"`,
  bei Korrektur Hinweis in `note` und in `warnings`.
- `grams` muss > 0 und ≤ 5000 sein, sonst Zutat verwerfen und warnen.

Gemini (Stand 11/2026, Interactions API):

```
POST https://generativelanguage.googleapis.com/v1beta/interactions
Header: x-goog-api-key: <key>, Content-Type: application/json   (kein Api-Revision, CORS)
Body:   { "model": GEMINI_MODEL, "input": "<Anweisung + Liste + Text>",
          "response_format": { "type": "text", "mime_type": "application/json", "schema": <JSON-Schema> } }
Antwort: { "steps": [ ..., { "type": "model_output", "content": [ { "type": "text", "text": "<JSON>" } ] } ] }
         (tolerant: sonst outputs[] bzw. output_text)
```

OpenRouter:

```
POST https://openrouter.ai/api/v1/chat/completions
Header: Authorization: Bearer <key>, Content-Type: application/json
Body:   { "model": OPENROUTER_MODEL, "messages": [ { "role": "user", "content": "..." } ],
          "response_format": { "type": "json_schema",
                               "json_schema": { "name": "zutaten", "strict": true, "schema": <JSON-Schema> } } }
Antwort: choices[0].message.content (JSON, eventuell in ```-Zaun oder mit Vortext: erstes {...} herausziehen)
```

Keys und Modelle kommen aus den Einstellungen (`Settings`): `geminiKey`, `openrouterKey`, `geminiModel`
(Standard `gemini-3.8-flash`), `openrouterModel` (Standard `openrouter/free`). `api.js` reicht sie intern als
`env`-Objekt an `ai.js` weiter; es gibt keine Umgebungsvariablen für die KI. Timeout je Anbieter 20 s.

## Frontend-Vertrag

- Hash-Routen: siehe "Maison Noir" (Start `#/heute`).
- Jede Ansicht: `export async function render(root, ctx)`. `root` ist leer und gehört der Ansicht.
- `ctx = { state, foods, targets, api, navigate(hash), refresh(), toast(text, kind), sub, setSub, today,
  prefs, starters, applyTheme, install, embedded }`
  - `state`: letzter Stand von `api.getState()`, `foods`: Food[], `targets`: `calcTargets(profile)` oder null.
  - `refresh()`: lädt State neu und rendert die aktuelle Ansicht neu.
  - `kind`: "ok" | "warn" | "error".
- `ui.js`: `h(tag, attrs, ...children)`, `fill(el, ...children)`, `fmt(n, digits = 0)`, `fmtKg(n)`, `todayISO()`,
  `formatDate(iso)` und die Bausteine aus der Dateiliste.
- CSS-Klassen stehen in `public/css/app.css` (Kommentarblock am Dateianfang listet alle Bausteine).
