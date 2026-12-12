// Tagebuch: Summen, Gruppierung, Einträge aus Rezepten, Entwürfen und Lebensmitteln. Reine Funktionen, ohne DOM.

import { round1, sumMacros, perPortion } from "./macros.js";

export const SLOTS = [
  { id: "fruehstueck", label: "Frühstück" },
  { id: "mittag", label: "Mittag" },
  { id: "abend", label: "Abend" },
  { id: "snack", label: "Snack" },
];

// Passender Slot zur Uhrzeit (0-23): bis 10 Frühstück, 11-14 Mittag, 15-16 Snack, 17-20 Abend, danach Snack.
export function slotForHour(hour) {
  const h = Number(hour);
  if (!Number.isFinite(h)) return "snack";
  if (h < 11) return "fruehstueck";
  if (h < 15) return "mittag";
  if (h < 17) return "snack";
  if (h < 21) return "abend";
  return "snack";
}

const KEYS = ["kcal", "protein", "fat", "carbs", "fiber"];

function num(x) {
  const n = typeof x === "string" ? Number(x.replace(",", ".")) : Number(x);
  return Number.isFinite(n) ? n : 0;
}

function scaleMacros(per, factor) {
  const out = {};
  for (const k of KEYS) out[k] = round1(num(per[k]) * factor);
  return out;
}

export function shiftDate(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

export function weekDates(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sonntag
  const offset = (dow + 6) % 7; // Montag = 0
  const monday = shiftDate(iso, -offset);
  return Array.from({ length: 7 }, (_, i) => shiftDate(monday, i));
}

export function dayTotals(entries) {
  const total = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 };
  for (const entry of entries || []) {
    const m = (entry && entry.macros) || {};
    for (const k of KEYS) total[k] += num(m[k]);
  }
  return total;
}

export function groupBySlot(entries) {
  const groups = { fruehstueck: [], mittag: [], abend: [], snack: [] };
  for (const entry of entries || []) {
    if (entry && Object.prototype.hasOwnProperty.call(groups, entry.slot)) groups[entry.slot].push(entry);
  }
  return groups;
}

export function entryFromRecipe(recipe, portions, slot) {
  const per = perPortion(sumMacros(recipe.ingredients), recipe.portions);
  return {
    slot,
    name: recipe.name,
    recipeId: recipe.id,
    portions,
    macros: scaleMacros(per, num(portions)),
  };
}

export function entryFromDraft(draft, portionsEaten, slot) {
  const per = perPortion(sumMacros(draft.ingredients), draft.portions);
  return {
    slot,
    name: draft.name || "Eigene Mahlzeit",
    recipeId: null,
    portions: portionsEaten,
    macros: scaleMacros(per, num(portionsEaten)),
  };
}

export function entryFromFood(food, grams, slot) {
  const per = food.per100 || {};
  return {
    slot,
    name: food.name,
    recipeId: null,
    portions: null,
    macros: scaleMacros(per, num(grams) / 100),
  };
}

export function diaryStreak(diary, todayISO) {
  const days = diary || {};
  const has = (iso) => Array.isArray(days[iso]) && days[iso].length > 0;
  let cursor = has(todayISO) ? todayISO : shiftDate(todayISO, -1);
  let count = 0;
  while (has(cursor)) {
    count += 1;
    cursor = shiftDate(cursor, -1);
  }
  return count;
}
