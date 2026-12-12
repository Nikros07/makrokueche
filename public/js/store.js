// Persistenz im Browser (localStorage) samt Validierung. Reines ES-Modul, läuft auch in Node (mit Fake-Storage).
// Synchron; ungültige Eingaben werfen Error mit deutschem Text.

const STATE_KEY = 'makrokueche.state.v1';
const BROKEN_KEY = 'makrokueche.state.kaputt';
const SETTINGS_KEY = 'makrokueche.settings.v1';
const DEFAULT_GEMINI_MODEL = 'gemini-3.8-flash';
const DEFAULT_OPENROUTER_MODEL = 'openrouter/free';
const WRITE_ERROR = 'Speichern im Browser nicht möglich. Ist der Speicher voll oder gesperrt?';

export function emptyState() {
  return {
    profile: null, weights: [], recipes: [], shopping: { selections: [], manual: [], checked: {} },
    diary: {}, plan: {}, prefs: defaultPrefs(), fridge: [],
  };
}

function defaultPrefs() {
  return { theme: 'nacht', onboarded: false };
}

// ---------- Validierung ----------

const bad = (msg) => new Error(msg);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const inRange = (v, min, max) => isNum(v) && v >= min && v <= max;

const SEX = ['w', 'm'];
const ACTIVITY = ['sitzend', 'leicht', 'aktiv', 'sehr-aktiv'];
const GOALS = ['abnehmen', 'halten', 'aufbauen'];
const STYLES = ['ausgewogen', 'low-carb', 'keto', 'primal', 'carnivore'];
const SOURCES = ['db', 'ai', 'manual'];
const SLOTS = ['fruehstueck', 'mittag', 'abend', 'snack'];
const THEMES = ['nacht', 'elfenbein', 'auto'];
const MAX_ENTRIES_PER_DAY = 60;
const MAX_DAYS = 800;
const MAX_FRIDGE_ITEMS = 100;
const MAX_FRIDGE_GRAMS = 20000;

export function validateProfile(p) {
  if (!isObj(p)) throw bad('Profil fehlt oder ist ungültig.');
  if (!SEX.includes(p.sex)) throw bad('Geschlecht ist ungültig.');
  if (!(inRange(p.age, 10, 100) && Number.isInteger(p.age))) throw bad('Alter muss zwischen 10 und 100 Jahren liegen.');
  if (!inRange(p.heightCm, 120, 230)) throw bad('Größe muss zwischen 120 und 230 cm liegen.');
  if (!inRange(p.weightKg, 30, 300)) throw bad('Gewicht muss zwischen 30 und 300 kg liegen.');
  if (!ACTIVITY.includes(p.activity)) throw bad('Aktivitätslevel ist ungültig.');
  if (!GOALS.includes(p.goal)) throw bad('Ziel ist ungültig.');
  if (!STYLES.includes(p.style)) throw bad('Ernährungsstil ist ungültig.');
  if (![2, 3, 4].includes(p.meals)) throw bad('Mahlzeiten pro Tag müssen 2, 3 oder 4 sein.');
  const gw = p.goalWeightKg ?? null;
  if (gw !== null && !inRange(gw, 30, 300)) throw bad('Zielgewicht muss zwischen 30 und 300 kg liegen.');
  return {
    sex: p.sex, age: p.age, heightCm: p.heightCm, weightKg: p.weightKg, activity: p.activity,
    goal: p.goal, style: p.style, meals: p.meals, goalWeightKg: gw,
  };
}

export function validateDate(date) {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad('Datum muss im Format JJJJ-MM-TT angegeben werden.');
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) throw bad('Das Datum existiert nicht.');
  return date;
}

export function validateKg(kg) {
  if (!inRange(kg, 30, 300)) throw bad('Gewicht muss zwischen 30 und 300 kg liegen.');
  return kg;
}

function validateIngredient(ing, i) {
  const where = `Zutat ${i + 1}`;
  if (!isObj(ing)) throw bad(`${where} ist ungültig.`);
  if (typeof ing.name !== 'string' || !ing.name.trim() || ing.name.length > 120) throw bad(`${where}: Name fehlt oder ist zu lang.`);
  if (!(isNum(ing.grams) && ing.grams > 0 && ing.grams <= 5000)) throw bad(`${where}: Menge muss über 0 und höchstens 5000 g liegen.`);
  if (!SOURCES.includes(ing.source)) throw bad(`${where}: Quelle ist ungültig.`);
  const foodId = ing.foodId ?? null;
  if (foodId !== null && (typeof foodId !== 'string' || foodId.length > 80)) throw bad(`${where}: Lebensmittel-ID ist ungültig.`);
  if (!isObj(ing.per100)) throw bad(`${where}: Nährwerte fehlen.`);
  const per100 = {};
  for (const k of ['kcal', 'protein', 'fat', 'carbs', 'fiber']) {
    const v = ing.per100[k];
    if (!(isNum(v) && v >= 0 && v <= 10000)) throw bad(`${where}: Nährwert „${k}“ ist ungültig.`);
    per100[k] = v;
  }
  const note = ing.note ?? '';
  if (typeof note !== 'string' || note.length > 300) throw bad(`${where}: Hinweis ist ungültig.`);
  return { name: ing.name.trim(), grams: ing.grams, foodId, per100, source: ing.source, note };
}

export function validateRecipeInput(b) {
  if (!isObj(b)) throw bad('Rezept fehlt oder ist ungültig.');
  if (typeof b.name !== 'string' || b.name.trim().length < 1 || b.name.trim().length > 120) throw bad('Der Rezeptname muss 1 bis 120 Zeichen lang sein.');
  if (!(inRange(b.portions, 1, 50) && Number.isInteger(b.portions))) throw bad('Portionen müssen zwischen 1 und 50 liegen.');
  if (!Array.isArray(b.ingredients) || b.ingredients.length > 100) throw bad('Zutaten müssen eine Liste mit höchstens 100 Einträgen sein.');
  const out = { name: b.name.trim(), portions: b.portions, ingredients: b.ingredients.map(validateIngredient) };
  if (b.steps !== undefined && b.steps !== null) {
    if (!Array.isArray(b.steps) || b.steps.length > 12) throw bad('Die Zubereitung darf höchstens 12 Schritte haben.');
    out.steps = b.steps.map((t) => {
      if (typeof t !== 'string' || !t.trim() || t.length > 300) throw bad('Jeder Schritt muss 1 bis 300 Zeichen lang sein.');
      return t.trim();
    });
  }
  if (b.minutes !== undefined && b.minutes !== null) {
    if (!inRange(b.minutes, 1, 600)) throw bad('Die Zubereitungszeit muss zwischen 1 und 600 Minuten liegen.');
    out.minutes = b.minutes;
  }
  if (b.slot !== undefined && b.slot !== null) {
    if (!SLOTS.includes(b.slot)) throw bad('Die Mahlzeit ist ungültig.');
    out.slot = b.slot;
  }
  if (b.origin !== undefined && b.origin !== null) {
    if (typeof b.origin !== 'string' || b.origin.length > 80) throw bad('Die Herkunft ist ungültig (höchstens 80 Zeichen).');
    out.origin = b.origin;
  }
  return out;
}

function validateMacros(m) {
  if (!isObj(m)) throw bad('Die Nährwerte des Eintrags fehlen.');
  const out = {};
  for (const k of ['kcal', 'protein', 'fat', 'carbs', 'fiber']) {
    const max = k === 'kcal' ? 10000 : 2000;
    if (!inRange(m[k], 0, max)) throw bad(`Nährwert „${k}“ des Eintrags ist ungültig.`);
    out[k] = m[k];
  }
  return out;
}

export function validateDiaryEntry(e) {
  if (!isObj(e)) throw bad('Tagebuch-Eintrag fehlt oder ist ungültig.');
  if (!SLOTS.includes(e.slot)) throw bad('Die Mahlzeit des Eintrags ist ungültig.');
  if (typeof e.name !== 'string' || e.name.trim().length < 1 || e.name.trim().length > 120) throw bad('Der Name des Eintrags muss 1 bis 120 Zeichen lang sein.');
  const recipeId = e.recipeId ?? null;
  if (recipeId !== null && (typeof recipeId !== 'string' || !recipeId || recipeId.length > 80)) throw bad('Die Rezept-ID des Eintrags ist ungültig.');
  const portions = e.portions ?? null;
  if (portions !== null && !inRange(portions, 0.25, 50)) throw bad('Portionen müssen zwischen 0,25 und 50 liegen.');
  let id = e.id;
  if (id === undefined || id === null) id = globalThis.crypto.randomUUID();
  else if (typeof id !== 'string' || !id || id.length > 80) throw bad('Die ID des Eintrags ist ungültig.');
  let createdAt = e.createdAt;
  if (createdAt === undefined || createdAt === null) createdAt = new Date().toISOString();
  else if (typeof createdAt !== 'string' || Number.isNaN(Date.parse(createdAt))) throw bad('Das Datum des Eintrags ist ungültig.');
  return { id, slot: e.slot, name: e.name.trim(), recipeId, portions, macros: validateMacros(e.macros), createdAt };
}

export function validatePlanItem(it) {
  if (!isObj(it) || typeof it.recipeId !== 'string' || !it.recipeId || it.recipeId.length > 80) throw bad('Der Plan-Eintrag ist ungültig.');
  if (!inRange(it.portions, 0.25, 50)) throw bad('Portionen müssen zwischen 0,25 und 50 liegen.');
  return { recipeId: it.recipeId, portions: it.portions };
}

// Kühlschrank: Liste von Zutaten (Form wie im Rezept), Gramm 1 bis 20000, höchstens 100 Einträge.
export function validateFridge(list) {
  if (!Array.isArray(list)) throw bad('Der Kühlschrank ist ungültig.');
  if (list.length > MAX_FRIDGE_ITEMS) throw bad(`Im Kühlschrank sind höchstens ${MAX_FRIDGE_ITEMS} Einträge erlaubt.`);
  const seen = new Set();
  return list.map((x, i) => {
    const where = `Kühlschrank-Eintrag ${i + 1}`;
    if (!isObj(x)) throw bad(`${where} ist ungültig.`);
    // Mengengrenze hier anders als bei Rezepten: Vorrat darf größer sein.
    if (!inRange(x.grams, 1, MAX_FRIDGE_GRAMS)) throw bad(`${where}: Menge muss zwischen 1 und ${MAX_FRIDGE_GRAMS} g liegen.`);
    const ing = validateIngredient({ ...x, grams: Math.min(x.grams, 5000) }, i);
    let id = x.id;
    if (id === undefined || id === null) id = globalThis.crypto.randomUUID();
    else if (typeof id !== 'string' || !id || id.length > 80) throw bad(`${where}: Die ID ist ungültig.`);
    if (seen.has(id)) throw bad(`${where}: Die ID kommt doppelt vor.`);
    seen.add(id);
    return { id, foodId: ing.foodId, name: ing.name, grams: x.grams, per100: ing.per100, source: ing.source };
  });
}

function validateDiary(d) {
  if (!isObj(d)) throw bad('Das Tagebuch ist ungültig.');
  const out = {};
  const keys = Object.keys(d);
  if (keys.length > MAX_DAYS) throw bad(`Das Tagebuch umfasst höchstens ${MAX_DAYS} Tage.`);
  for (const date of keys) {
    validateDate(date);
    if (!Array.isArray(d[date]) || d[date].length > MAX_ENTRIES_PER_DAY) throw bad(`Pro Tag sind höchstens ${MAX_ENTRIES_PER_DAY} Einträge erlaubt.`);
    const list = d[date].map(validateDiaryEntry).sort(byCreated);
    if (list.length) out[date] = list;
  }
  return out;
}

function validatePlanDay(day) {
  if (!isObj(day)) throw bad('Der Plan-Tag ist ungültig.');
  const out = {};
  for (const [slot, item] of Object.entries(day)) {
    if (!SLOTS.includes(slot)) throw bad('Die Mahlzeit im Plan ist ungültig.');
    out[slot] = validatePlanItem(item);
  }
  return out;
}

function validatePlan(p) {
  if (!isObj(p)) throw bad('Der Plan ist ungültig.');
  const out = {};
  const keys = Object.keys(p);
  if (keys.length > MAX_DAYS) throw bad(`Der Plan umfasst höchstens ${MAX_DAYS} Tage.`);
  for (const date of keys) {
    validateDate(date);
    const day = validatePlanDay(p[date]);
    if (Object.keys(day).length) out[date] = day;
  }
  return out;
}

// Teil-Prefs prüfen (nur die genannten Schlüssel).
function validatePrefsPartial(p) {
  if (!isObj(p)) throw bad('Einstellungen fehlen oder sind ungültig.');
  const out = {};
  if (p.theme !== undefined) {
    if (!THEMES.includes(p.theme)) throw bad('Das Design ist ungültig.');
    out.theme = p.theme;
  }
  if (p.onboarded !== undefined) {
    if (typeof p.onboarded !== 'boolean') throw bad('Der Einführungs-Status ist ungültig.');
    out.onboarded = p.onboarded;
  }
  return out;
}

export function validateShopping(s) {
  if (!isObj(s)) throw bad('Einkaufsliste fehlt oder ist ungültig.');
  if (!Array.isArray(s.selections) || s.selections.length > 200) throw bad('Auswahl ist ungültig.');
  const selections = s.selections.map((x) => {
    if (!isObj(x) || typeof x.recipeId !== 'string' || !x.recipeId || x.recipeId.length > 80
      || !(isNum(x.portions) && x.portions > 0 && x.portions <= 500)) throw bad('Eine Rezeptauswahl ist ungültig.');
    return { recipeId: x.recipeId, portions: x.portions };
  });
  if (!Array.isArray(s.manual) || s.manual.length > 200) throw bad('Es sind höchstens 200 eigene Einträge erlaubt.');
  const manual = s.manual.map((x) => {
    if (!isObj(x) || typeof x.id !== 'string' || !x.id || x.id.length > 80) throw bad('Ein eigener Eintrag ist ungültig.');
    if (typeof x.text !== 'string' || !x.text.trim() || x.text.length > 200) throw bad('Ein eigener Eintrag muss 1 bis 200 Zeichen lang sein.');
    if (typeof x.checked !== 'boolean') throw bad('Ein eigener Eintrag ist ungültig.');
    return { id: x.id, text: x.text.trim(), checked: x.checked };
  });
  if (!isObj(s.checked)) throw bad('Abgehakte Einträge sind ungültig.');
  const entries = Object.entries(s.checked);
  if (entries.length > 1000) throw bad('Zu viele abgehakte Einträge.');
  const checked = Object.fromEntries(entries.filter(([k, v]) => v === true && k.length <= 200));
  return { selections, manual, checked };
}

function validateSettings(s) {
  if (!isObj(s)) throw bad('Einstellungen fehlen oder sind ungültig.');
  const labels = {
    geminiKey: 'Gemini-Key', openrouterKey: 'OpenRouter-Key',
    geminiModel: 'Gemini-Modell', openrouterModel: 'OpenRouter-Modell',
  };
  const out = {};
  for (const [k, label] of Object.entries(labels)) {
    const v = s[k] ?? '';
    if (typeof v !== 'string') throw bad(`${label} ist ungültig.`);
    const t = v.trim();
    if (t.length > 300) throw bad(`${label} ist zu lang (höchstens 300 Zeichen).`);
    out[k] = t;
  }
  out.geminiModel ||= DEFAULT_GEMINI_MODEL;
  out.openrouterModel ||= DEFAULT_OPENROUTER_MODEL;
  return out;
}

const byDate = (x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0);
function byCreated(x, y) { return x.createdAt < y.createdAt ? -1 : x.createdAt > y.createdAt ? 1 : 0; }

// ---------- Store ----------

export function createStore(storage = globalThis.localStorage) {
  function readRaw(key) {
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  }

  function write(key, value) {
    try {
      storage.setItem(key, JSON.stringify(value));
    } catch {
      throw new Error(WRITE_ERROR);
    }
  }

  function load() {
    const raw = readRaw(STATE_KEY);
    if (raw === null || raw === undefined) return emptyState();
    try {
      const parsed = JSON.parse(raw);
      if (!isObj(parsed)) throw new Error('Form');
      const base = emptyState();
      const state = {
        profile: isObj(parsed.profile) ? parsed.profile : null,
        weights: Array.isArray(parsed.weights) ? parsed.weights : base.weights,
        recipes: Array.isArray(parsed.recipes) ? parsed.recipes : base.recipes,
        shopping: { ...base.shopping, ...(isObj(parsed.shopping) ? parsed.shopping : {}) },
        diary: isObj(parsed.diary) ? parsed.diary : base.diary,
        plan: isObj(parsed.plan) ? parsed.plan : base.plan,
        prefs: { ...base.prefs, ...(isObj(parsed.prefs) ? parsed.prefs : {}) },
        fridge: Array.isArray(parsed.fridge) ? parsed.fridge : base.fridge,
      };
      return state;
    } catch {
      try { storage.setItem(BROKEN_KEY, String(raw)); } catch { /* ignorieren */ }
      return emptyState();
    }
  }

  // Lesen-Ändern-Schreiben: fn bekommt eine Kopie; wirft fn, bleibt der Speicher unverändert.
  function update(fn) {
    const draft = load();
    const result = fn(draft);
    write(STATE_KEY, draft);
    return structuredClone(result);
  }

  function getState() {
    return structuredClone(load());
  }

  function saveProfile(p) {
    const profile = validateProfile(p);
    return update((s) => { s.profile = profile; return profile; });
  }

  function setWeight(date, kg) {
    const d = validateDate(date);
    const v = validateKg(kg);
    return update((s) => {
      s.weights = s.weights.filter((w) => w.date !== d);
      s.weights.push({ date: d, kg: v });
      s.weights.sort(byDate);
      return s.weights;
    });
  }

  function deleteWeight(date) {
    const d = validateDate(date);
    return update((s) => {
      s.weights = s.weights.filter((w) => w.date !== d);
      s.weights.sort(byDate);
      return s.weights;
    });
  }

  function createRecipe(r) {
    const input = validateRecipeInput(r);
    const recipe = { id: globalThis.crypto.randomUUID(), ...input, createdAt: new Date().toISOString() };
    return update((s) => { s.recipes.push(recipe); return recipe; });
  }

  function updateRecipe(id, r) {
    const input = validateRecipeInput(r);
    return update((s) => {
      const i = s.recipes.findIndex((x) => x.id === id);
      if (i < 0) throw new Error('Rezept nicht gefunden.');
      s.recipes[i] = { ...s.recipes[i], ...input };
      return s.recipes[i];
    });
  }

  function deleteRecipe(id) {
    return update((s) => {
      const i = s.recipes.findIndex((x) => x.id === id);
      if (i < 0) throw new Error('Rezept nicht gefunden.');
      s.recipes.splice(i, 1);
      for (const date of Object.keys(s.plan)) {
        for (const slot of Object.keys(s.plan[date])) {
          if (s.plan[date][slot]?.recipeId === id) delete s.plan[date][slot];
        }
        if (!Object.keys(s.plan[date]).length) delete s.plan[date];
      }
      return { ok: true };
    });
  }

  function saveShopping(sh) {
    const shopping = validateShopping(sh);
    return update((s) => { s.shopping = shopping; return shopping; });
  }

  function addDiaryEntry(date, entry) {
    const d = validateDate(date);
    const e = validateDiaryEntry(entry);
    return update((s) => {
      const list = Array.isArray(s.diary[d]) ? s.diary[d] : [];
      if (list.length >= MAX_ENTRIES_PER_DAY) throw bad(`Pro Tag sind höchstens ${MAX_ENTRIES_PER_DAY} Einträge erlaubt.`);
      if (!(d in s.diary) && Object.keys(s.diary).length >= MAX_DAYS) throw bad(`Das Tagebuch umfasst höchstens ${MAX_DAYS} Tage.`);
      list.push(e);
      list.sort(byCreated);
      s.diary[d] = list;
      return list;
    });
  }

  function deleteDiaryEntry(date, id) {
    const d = validateDate(date);
    return update((s) => {
      const list = (Array.isArray(s.diary[d]) ? s.diary[d] : []).filter((x) => x.id !== id);
      if (list.length) s.diary[d] = list; else delete s.diary[d];
      return list;
    });
  }

  function setPlanItem(date, slot, item) {
    const d = validateDate(date);
    if (!SLOTS.includes(slot)) throw bad('Die Mahlzeit im Plan ist ungültig.');
    const it = item === null || item === undefined ? null : validatePlanItem(item);
    return update((s) => {
      const day = isObj(s.plan[d]) ? s.plan[d] : {};
      if (it) {
        if (!(d in s.plan) && Object.keys(s.plan).length >= MAX_DAYS) throw bad(`Der Plan umfasst höchstens ${MAX_DAYS} Tage.`);
        day[slot] = it;
      } else delete day[slot];
      if (Object.keys(day).length) s.plan[d] = day; else delete s.plan[d];
      return day;
    });
  }

  function savePrefs(partial) {
    const p = validatePrefsPartial(partial);
    return update((s) => { s.prefs = { ...s.prefs, ...p }; return s.prefs; });
  }

  // Ersetzt den ganzen Kühlschrank (die Ansicht hält die Liste und schreibt sie komplett zurück).
  function setFridge(list) {
    const fridge = validateFridge(list);
    return update((s) => { s.fridge = fridge; return fridge; });
  }

  function getSettings() {
    const raw = readRaw(SETTINGS_KEY);
    let parsed = {};
    if (raw) {
      try { parsed = JSON.parse(raw); } catch { parsed = {}; }
    }
    try {
      return validateSettings(isObj(parsed) ? parsed : {});
    } catch {
      return validateSettings({});
    }
  }

  function saveSettings(s) {
    const settings = validateSettings(s);
    write(SETTINGS_KEY, settings);
    return structuredClone(settings);
  }

  function exportData() {
    return { app: 'makrokueche', version: 2, exportedAt: new Date().toISOString(), state: getState() };
  }

  function importData(obj) {
    if (!isObj(obj) || obj.app !== 'makrokueche' || (obj.version !== 1 && obj.version !== 2)) throw bad('Das ist keine Makroküche-Sicherung.');
    const st = obj.state;
    if (!isObj(st)) throw bad('Die Sicherung enthält keinen gültigen Zustand.');
    // Erst alles prüfen, dann ersetzen.
    const profile = st.profile === null || st.profile === undefined ? null : validateProfile(st.profile);
    if (!Array.isArray(st.weights)) throw bad('Die Gewichtsliste in der Sicherung ist ungültig.');
    const byDay = new Map();
    for (const w of st.weights) {
      if (!isObj(w)) throw bad('Ein Gewichtseintrag in der Sicherung ist ungültig.');
      const date = validateDate(w.date);
      byDay.set(date, { date, kg: validateKg(w.kg) });
    }
    const weights = [...byDay.values()].sort(byDate);
    if (!Array.isArray(st.recipes)) throw bad('Die Rezeptliste in der Sicherung ist ungültig.');
    const recipes = st.recipes.map((r) => {
      const input = validateRecipeInput(r);
      const id = typeof r.id === 'string' && r.id && r.id.length <= 80 ? r.id : globalThis.crypto.randomUUID();
      const createdAt = typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : new Date().toISOString();
      return { id, ...input, createdAt };
    });
    const shopping = validateShopping(st.shopping ?? emptyState().shopping);
    const diary = validateDiary(st.diary ?? {});
    const plan = validatePlan(st.plan ?? {});
    const prefs = { ...defaultPrefs(), ...validatePrefsPartial(st.prefs ?? {}) };
    const fridge = validateFridge(st.fridge ?? []);
    const next = { profile, weights, recipes, shopping, diary, plan, prefs, fridge };
    write(STATE_KEY, next);
    return structuredClone(next);
  }

  return {
    getState, saveProfile, setWeight, deleteWeight, createRecipe, updateRecipe, deleteRecipe,
    saveShopping, addDiaryEntry, deleteDiaryEntry, setPlanItem, savePrefs, setFridge, getSettings, saveSettings, exportData, importData,
  };
}
