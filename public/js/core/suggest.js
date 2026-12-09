// Lückenfüller: welche Lebensmittel schließen die Restmenge eines Tages. Reine Funktionen, ohne DOM.

const KEYS = ["kcal", "protein", "fat", "carbs", "fiber"];

const MACRO_LABELS = { protein: "Eiweiß", fat: "Fett", carbs: "Kohlenhydrate", fiber: "Ballaststoffe" };
const MIN_PER100 = { protein: 8, fat: 8, carbs: 8, fiber: 4 };
const EXCLUDED_CATEGORIES = ["gewuerze-sonstiges", "getraenke"];
const CARNIVORE_CATEGORIES = ["fleisch", "fisch", "eier-milch", "fette-oele"];
const FAT_CATEGORIES = ["fleisch", "fisch", "eier-milch", "nuesse-samen", "fette-oele", "gemuese"];
const LOW_CARB_STYLES = ["keto", "low-carb", "carnivore"];

// Eigene Kopie: suggest.js darf nur aus ./macros.js importieren.
function num(x) {
  const n = typeof x === "string" ? Number(x.replace(",", ".")) : Number(x);
  return Number.isFinite(n) ? n : 0;
}

function round1(n) {
  return Math.round(num(n) * 10) / 10 || 0;
}

function fiberTarget(kcal) {
  return Math.max(1, Math.round((14 * num(kcal)) / 1000));
}

function fmtGrams(n) {
  return new Intl.NumberFormat("de-DE", { minimumFractionDigits: 0, maximumFractionDigits: 1 }).format(n);
}

export function remaining(target, eaten) {
  const t = target || {};
  const e = eaten || {};
  const goal = { ...Object.fromEntries(KEYS.map((k) => [k, num(t[k])])) };
  goal.fiber = t.fiber == null ? fiberTarget(t.kcal) : num(t.fiber);
  const out = {};
  for (const k of KEYS) out[k] = Math.max(0, goal[k] - num(e[k]));
  return out;
}

function choosePrimary(gap, style) {
  if (gap.protein >= 10) return "protein";
  if (gap.fat >= 10) return "fat";
  if (gap.carbs >= 15 && !LOW_CARB_STYLES.includes(style)) return "carbs";
  if (gap.fiber >= 5 && style !== "carnivore") return "fiber";
  if (gap.protein >= 5) return "protein";
  return null;
}

function allowed(food, primary, style) {
  const cat = food.category;
  if (EXCLUDED_CATEGORIES.includes(cat)) return false;
  const p = food.per100 || {};
  if (style === "carnivore" && !CARNIVORE_CATEGORIES.includes(cat)) return false;
  if (LOW_CARB_STYLES.includes(style) && num(p.carbs) > 10) return false;
  if (primary !== "fat" && cat === "fette-oele") return false;
  if (primary === "fat" && !FAT_CATEGORIES.includes(cat)) return false;
  return true;
}

export function suggestFillers(gap, foods, opts = {}) {
  const g = gap || {};
  const style = opts.style;
  const limit = opts.limit ?? 4;
  const primary = choosePrimary(
    { protein: num(g.protein), fat: num(g.fat), carbs: num(g.carbs), fiber: num(g.fiber) },
    style,
  );
  if (!primary) return [];

  const candidates = [];
  for (const food of foods || []) {
    if (!food || !food.per100) continue;
    if (!allowed(food, primary, style)) continue;
    const p = food.per100;
    const kcal100 = num(p.kcal) / 100;
    if (kcal100 <= 0) continue;
    const per = num(p[primary]);
    if (per < MIN_PER100[primary]) continue;

    const byMacro = Math.round(num(g[primary]) / (per / 100) / 5) * 5;
    const byKcal = Math.floor(Math.max(num(g.kcal) * 1.1, 80) / kcal100 / 5) * 5;
    const grams = Math.min(byMacro, 250, byKcal);
    const minGrams = food.category === "fette-oele" ? 10 : 20;
    if (grams < minGrams) continue;

    candidates.push({ food, grams, score: per / kcal100 });
  }

  candidates.sort((a, b) => b.score - a.score || a.food.name.localeCompare(b.food.name, "de"));

  const result = [];
  const perCategory = new Map();
  for (const c of candidates) {
    if (result.length >= limit) break;
    const cat = c.food.category;
    if ((perCategory.get(cat) || 0) >= 2) continue;
    perCategory.set(cat, (perCategory.get(cat) || 0) + 1);

    const p = c.food.per100;
    const macros = {};
    for (const k of KEYS) macros[k] = round1((num(p[k]) * c.grams) / 100);
    result.push({
      food: c.food,
      grams: c.grams,
      macros,
      primary,
      reason: `+${fmtGrams(round1(macros[primary]))} g ${MACRO_LABELS[primary]}`,
    });
  }
  return result;
}
