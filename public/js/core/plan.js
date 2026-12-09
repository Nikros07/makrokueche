// Wochenplan: Einkaufsmengen und Tagessummen. Reine Funktionen, ohne DOM.

import { round1, sumMacros, perPortion } from "./macros.js";

const SLOT_ORDER = ["fruehstueck", "mittag", "abend", "snack"];
const KEYS = ["kcal", "protein", "fat", "carbs", "fiber"];

function num(x) {
  const n = typeof x === "string" ? Number(x.replace(",", ".")) : Number(x);
  return Number.isFinite(n) ? n : 0;
}

export function planSelections(plan, dates) {
  const sums = new Map();
  for (const date of dates || []) {
    const day = (plan && plan[date]) || {};
    for (const slot of SLOT_ORDER) {
      const item = day[slot];
      if (!item || !item.recipeId) continue;
      sums.set(item.recipeId, (sums.get(item.recipeId) || 0) + num(item.portions));
    }
  }
  return [...sums].map(([recipeId, portions]) => ({ recipeId, portions }));
}

export function planDayTotals(planDay, recipes) {
  const total = { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 };
  const day = planDay || {};
  for (const slot of SLOT_ORDER) {
    const item = day[slot];
    if (!item) continue;
    const recipe = (recipes || []).find((r) => r.id === item.recipeId);
    if (!recipe) continue;
    const per = perPortion(sumMacros(recipe.ingredients), recipe.portions);
    for (const k of KEYS) total[k] += round1(num(per[k]) * num(item.portions));
  }
  return total;
}
