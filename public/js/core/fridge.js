// Kühlschrank: aus dem, was da ist, eine Mahlzeit zusammenstellen, die ein Makro-Ziel trifft.
// Reine Funktionen ohne DOM, deterministisch (gleiche Eingabe, gleiches Ergebnis).
import { suggestFillers } from "./suggest.js";

export const MAX_FRIDGE_ITEMS = 100;
export const MAX_FRIDGE_GRAMS = 20000;
export const MAX_PICKED = 6;      // höchstens so viele Zutaten im Ergebnis
export const STEP = 5;            // Mengenschritt in Gramm
export const MIN_GRAMS = 10;      // kleinere Mengen sind als Hauptzutat sinnlos
export const TOLERANCE = 0.1;     // "erreicht" = höchstens 10 % daneben

const KEYS = ["kcal", "protein", "fat", "carbs", "fiber"];
const SKIP_CATEGORIES = ["gewuerze-sonstiges", "getraenke"];
const CARNIVORE_CATEGORIES = ["fleisch", "fisch", "eier-milch", "fette-oele"];
const LOW_CARB_STYLES = ["keto", "low-carb", "carnivore"];
const MACRO_LABELS = { protein: "Eiweiß", fat: "Fett", carbs: "Kohlenhydrate", kcal: "Energie" };
const PIECE_MIN = 20;             // Stückware: food.units.stueck zwischen 20 und 100 g
const PIECE_MAX = 100;

const num = (x) => {
  const n = typeof x === "string" ? Number(x.replace(",", ".")) : Number(x);
  return Number.isFinite(n) ? n : 0;
};
const round1 = (n) => Math.round(num(n) * 10) / 10 || 0;

function macrosOf(per100, grams) {
  const out = {};
  for (const k of KEYS) out[k] = (num(per100 && per100[k]) * grams) / 100;
  return out;
}

function sumOf(list) {
  const t = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 };
  for (const m of list) for (const k of KEYS) t[k] += m[k];
  return t;
}

function roundMacros(m) {
  const out = {};
  for (const k of KEYS) out[k] = round1(m[k]);
  return out;
}

// Gewichtete relative Abweichung zum Ziel (kleiner ist besser). Überschuss und Mangel zählen gleich.
function cost(total, target) {
  let c = 0;
  for (const [k, w, floor] of [["protein", 1.2, 10], ["fat", 1, 10], ["carbs", 1, 10], ["kcal", 0.8, 100]]) {
    const d = Math.max(num(target[k]), floor);
    const e = (total[k] - num(target[k])) / d;
    c += w * e * e;
  }
  return c;
}

// Passt die Zutat zum Stil und ist sie als Hauptzutat sinnvoll?
function usable(item, food, style) {
  const p = item.per100 || {};
  if (!(num(p.kcal) > 0) || !(num(item.grams) > 0)) return false;
  const cat = food ? food.category : null;
  if (cat && SKIP_CATEGORIES.includes(cat)) return false;
  if (style === "carnivore" && !(cat && CARNIVORE_CATEGORIES.includes(cat))) return false;
  if (LOW_CARB_STYLES.includes(style) && num(p.carbs) > 10) return false;
  return true;
}

// Stückgröße (g) für Stückware, sonst null.
function pieceSize(food) {
  const s = food && food.units ? num(food.units.stueck) : 0;
  return s >= PIECE_MIN && s <= PIECE_MAX ? s : null;
}

/**
 * Stellt aus dem Kühlschrank eine Mahlzeit zusammen.
 * fridge: [{ id, foodId, name, grams, per100, source }]; target: { kcal, protein, fat, carbs }.
 * Ergebnis: { status, items, total, target, ok, gaps, message, fillers }
 *   status: "ok" (Ziel getroffen), "close" (nicht ganz), "empty" (nichts im Kühlschrank), "unusable" (nichts Passendes).
 *   items: [{ id, foodId, name, grams, pieces, per100, source, macros }]
 */
export function composeMeal(fridge, target, foods, opts = {}) {
  const style = opts.style;
  const maxPicked = opts.maxPicked ?? MAX_PICKED;
  const list = Array.isArray(fridge) ? fridge : [];
  const foodById = new Map((foods || []).map((f) => [f.id, f]));
  const tgt = { kcal: num(target && target.kcal), protein: num(target && target.protein), fat: num(target && target.fat), carbs: num(target && target.carbs) };
  const empty = { items: [], total: roundMacros(sumOf([])), target: tgt, ok: false, gaps: [], fillers: [] };
  if (!list.length) return { ...empty, status: "empty", message: "Der Kühlschrank ist leer." };

  // Kandidaten in fester Reihenfolge (Name, dann id), damit das Ergebnis immer gleich ist.
  const cands = [];
  for (const item of list) {
    const food = item.foodId ? foodById.get(item.foodId) : null;
    if (!usable(item, food, style)) continue;
    const piece = pieceSize(food);
    const unit = piece || STEP;
    const maxUnits = Math.floor(num(item.grams) / unit);
    if (maxUnits < 1) continue;
    const minUnits = piece ? 1 : Math.max(1, Math.ceil(MIN_GRAMS / STEP));
    if (maxUnits < minUnits) continue;
    cands.push({ item, unit, piece, maxUnits, minUnits, units: 0 });
  }
  cands.sort((a, b) => String(a.item.name).localeCompare(String(b.item.name), "de") || String(a.item.id).localeCompare(String(b.item.id)));
  if (!cands.length) return { ...empty, status: "unusable", message: "Im Kühlschrank ist nichts, was als Hauptzutat passt." };

  const totalOf = () => sumOf(cands.filter((c) => c.units > 0).map((c) => macrosOf(c.item.per100, c.units * c.unit)));
  const pickedCount = () => cands.filter((c) => c.units > 0).length;

  // Gierige Suche mit Verfeinerung: immer die Änderung nehmen, die den Fehler am stärksten senkt.
  const DELTAS = [1, -1, 4, -4, 12, -12];
  let best = cost(totalOf(), tgt);
  for (let guard = 0; guard < 2000; guard++) {
    let move = null;
    for (const c of cands) {
      for (const d of DELTAS) {
        let next = c.units + d;
        if (next <= 0) next = 0;
        else if (next < c.minUnits) next = d > 0 ? c.minUnits : 0;
        if (next > c.maxUnits) next = c.maxUnits;
        if (next === c.units) continue;
        if (c.units === 0 && pickedCount() >= maxPicked) continue;
        const prev = c.units;
        c.units = next;
        const val = cost(totalOf(), tgt);
        c.units = prev;
        if (val < best - 1e-9 && (!move || val < move.val - 1e-9)) move = { c, next, val };
      }
    }
    if (!move) break;
    move.c.units = move.next;
    best = move.val;
  }

  const chosen = cands.filter((c) => c.units > 0);
  const items = chosen.map((c) => {
    const grams = c.units * c.unit;
    return {
      id: c.item.id, foodId: c.item.foodId ?? null, name: c.item.name, grams,
      pieces: c.piece ? c.units : null, per100: { ...c.item.per100 }, source: c.item.source || "db",
      macros: roundMacros(macrosOf(c.item.per100, grams)),
    };
  });
  const total = roundMacros(sumOf(chosen.map((c) => macrosOf(c.item.per100, c.units * c.unit))));
  const gaps = findGaps(total, tgt);
  const ok = items.length > 0 && gaps.length === 0;
  const fillers = gaps.some((g) => g.short) ? fillersFor(total, tgt, foods, style, gaps) : [];
  return {
    status: !items.length ? "unusable" : ok ? "ok" : "close", items, total, target: tgt, ok, gaps,
    message: describe(items, gaps, tgt), fillers,
  };
}

// Abweichungen über der Toleranz (10 % oder mindestens 3 g bzw. 50 kcal). Zu viel Eiweiß zählt nicht.
function findGaps(total, tgt) {
  const out = [];
  for (const [k, minAbs] of [["protein", 3], ["fat", 3], ["carbs", 3], ["kcal", 50]]) {
    const diff = total[k] - tgt[k];
    const tol = Math.max(tgt[k] * TOLERANCE, minAbs);
    if (k === "protein" && diff > 0) continue; // mehr Eiweiß als gefordert ist kein Mangel und kein Fehler
    if (Math.abs(diff) > tol + 1e-9) out.push({ key: k, label: MACRO_LABELS[k], amount: Math.round(Math.abs(diff)), short: diff < 0 });
  }
  return out;
}

// Mangel in Prozent des Ziels (für die Reihenfolge der Meldung und der Kaufvorschläge).
function shortages(gaps, tgt) {
  return gaps.filter((g) => g.short && g.key !== "kcal")
    .map((g) => ({ ...g, rel: g.amount / Math.max(tgt[g.key], 10) }))
    .sort((x, y) => y.rel - x.rel || x.key.localeCompare(y.key));
}

function describe(items, gaps, tgt) {
  if (!items.length) return "Daraus lässt sich keine Mahlzeit zusammenstellen.";
  if (!gaps.length) return "Das Ziel ist gut getroffen.";
  // Größte Lücken zuerst, höchstens zwei nennen.
  const short = shortages(gaps, tgt).slice(0, 2);
  if (short.length) return `Es fehlen noch ca. ${short.map((g) => `${g.amount} g ${g.label}`).join(" und ")}.`;
  const kcalShort = gaps.find((g) => g.short);
  if (kcalShort) return `Es fehlen noch ca. ${kcalShort.amount} kcal.`;
  const order = ["protein", "fat", "carbs", "kcal"];
  const over = [...gaps].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key))[0];
  return `Etwas zu viel ${over.label}: ca. ${over.amount} ${over.key === "kcal" ? "kcal" : "g"} über dem Ziel.`;
}

// Vorschläge zum Kaufen für die größte Lücke (passt der Stil nicht, die nächstkleinere). Ballaststoffe bleiben außen vor.
function fillersFor(total, tgt, foods, style, gaps) {
  const kcal = Math.max(0, tgt.kcal - total.kcal);
  for (const g of shortages(gaps, tgt)) {
    const gap = { kcal, protein: 0, fat: 0, carbs: 0, fiber: 0, [g.key]: Math.max(0, tgt[g.key] - total[g.key]) };
    const found = suggestFillers(gap, foods, { style, limit: 2 });
    if (found.length) return found;
  }
  return [];
}

/** Zieht verbrauchte Mengen ab. used: [{ id, grams }]. Null Gramm oder weniger = Eintrag entfällt. */
export function subtractUsed(fridge, used) {
  const take = new Map();
  for (const u of used || []) take.set(u.id, (take.get(u.id) || 0) + num(u.grams));
  const out = [];
  for (const item of fridge || []) {
    const left = Math.round((num(item.grams) - (take.get(item.id) || 0)) * 10) / 10;
    if (left > 0) out.push({ ...item, grams: left });
  }
  return out;
}

/** Zutaten-Entwurf für Rechner und Tagebuch (Form wie bei Rezepten). */
export function draftFromResult(result, name = "Aus dem Kühlschrank") {
  return {
    recipeId: null, name, portions: 1,
    ingredients: result.items.map((it) => ({
      name: it.name, grams: it.grams, foodId: it.foodId, per100: { ...it.per100 }, source: it.source, note: "",
    })),
  };
}

/**
 * Was lässt sich kochen? Starter-Rezepte, deren Zutaten (je Portion x portions) im Kühlschrank liegen.
 * Fehlt höchstens eine Zutat, steht sie in missing. resolve(starter) liefert { recipe: { ingredients, portions, name } }.
 */
export function cookable(starters, fridge, resolve, opts = {}) {
  const maxMissing = opts.maxMissing ?? 1;
  const have = new Map();
  for (const f of fridge || []) {
    if (f.foodId) have.set(f.foodId, (have.get(f.foodId) || 0) + num(f.grams));
  }
  const out = [];
  for (const starter of starters || []) {
    const res = resolve(starter);
    if (!res || !res.recipe || !Array.isArray(res.recipe.ingredients) || !res.recipe.ingredients.length) continue;
    const need = new Map();
    for (const ing of res.recipe.ingredients) {
      if (!ing.foodId) continue;
      need.set(ing.foodId, { name: ing.name, grams: (need.get(ing.foodId)?.grams || 0) + num(ing.grams) });
    }
    const missing = [];
    for (const [foodId, n] of need) {
      const got = have.get(foodId) || 0;
      if (got + 1e-9 < n.grams) missing.push({ foodId, name: n.name, grams: Math.ceil(n.grams - got) });
    }
    if (missing.length > maxMissing || missing.length === need.size) continue;
    out.push({ starter, recipe: res.recipe, missing });
  }
  out.sort((a, b) => a.missing.length - b.missing.length || String(a.recipe.name).localeCompare(String(b.recipe.name), "de"));
  return out;
}
