// Starter-Rezepte: auflösen gegen foods.json, Makros, eigene Kopie anlegen. Reine Logik, ohne DOM.

import { round1, sumMacros, perPortion } from "./macros.js";

const KEYS = ["kcal", "protein", "fat", "carbs", "fiber"];

export function resolveStarter(starter, foods) {
  const byId = new Map((foods || []).map((f) => [f.id, f]));
  const ingredients = [];
  const missing = [];

  for (const ing of starter.ingredients || []) {
    const food = byId.get(ing.foodId);
    if (!food) {
      missing.push(ing.foodId);
      continue;
    }
    ingredients.push({
      name: food.name,
      grams: ing.grams,
      foodId: food.id,
      per100: { ...food.per100 },
      source: "db",
      note: "",
    });
  }

  const recipe = {
    name: starter.name,
    portions: starter.portions,
    ingredients,
    steps: [...(starter.steps || [])],
    minutes: starter.minutes,
    slot: starter.slot,
    origin: "starter:" + starter.id,
  };
  return { ok: missing.length === 0, recipe, missing };
}

export function starterMacros(starter, foods) {
  const { recipe } = resolveStarter(starter, foods);
  const per = perPortion(sumMacros(recipe.ingredients), starter.portions);
  const out = {};
  for (const k of KEYS) out[k] = round1(per[k]);
  return out;
}

export function findOwnByOrigin(recipes, starterId) {
  const origin = "starter:" + starterId;
  return (recipes || []).find((r) => r.origin === origin) || null;
}

export async function ensureOwnRecipe(starter, ctx) {
  const existing = findOwnByOrigin(ctx.state && ctx.state.recipes, starter.id);
  if (existing) return existing;
  const { recipe } = resolveStarter(starter, ctx.foods);
  return ctx.api.createRecipe(recipe);
}
