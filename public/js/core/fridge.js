// Kühlschrank: Was ist da, welche Rezepte gehen damit, was fehlt noch. Reine Funktionen, ohne DOM.
//
// Vorrat (State.pantry) = { items: [{ foodId: string|null, name: string }], basics: boolean }
// basics = true: Basisvorräte (Salz, Pfeffer, Öl, Essig …) zählen nie als fehlend.

import { normalize, findFood, splitIngredients, parseLine } from "./foodmatch.js";
import { sumMacros, perPortion } from "./macros.js";
import { resolveStarter } from "./starter.js";
import { styleFit } from "./targets.js";

// Basisvorräte: bewusst eine feste Liste statt ganzer Kategorien, denn in "gewuerze-sonstiges"
// stehen auch Kokosmilch, Pesto oder Proteinpulver – die hat man nicht einfach immer da.
export const BASIC_IDS = [
  "salz", "pfeffer", "olivenoel", "rapsoel", "kokosoel", "senf", "balsamico", "apfelessig", "gemuesebruehe",
];

export const MAX_PANTRY_ITEMS = 300;
export const MAX_PANTRY_NAME = 80;

export function emptyPantry() {
  return { items: [], basics: true };
}

// Schlüssel eines Vorrats- oder Zutateneintrags: foodId, sonst "x:" + normalisierter Name.
export function itemKey(item) {
  if (item && typeof item.foodId === "string" && item.foodId) return item.foodId;
  return "x:" + normalize(item && item.name);
}

// Freitext-Eintrag → Vorratseintrag. Mengen ("500 g Hack", "3 Eier") werden abgeschnitten.
export function pantryItemFromText(text, foods) {
  const raw = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!raw) return null;
  const parsed = parseLine(raw);
  const name = (parsed.name || raw).slice(0, MAX_PANTRY_NAME).trim();
  if (!normalize(name)) return null;
  const food = findFood(name, foods);
  return food ? { foodId: food.id, name: food.name } : { foodId: null, name };
}

// "Eier, 500 g Hack und Brokkoli" → { items, unknown } (unknown = Namen ohne Treffer in foods.json).
export function parsePantryText(text, foods) {
  const items = [];
  const unknown = [];
  for (const piece of splitIngredients(text)) {
    const item = pantryItemFromText(piece, foods);
    if (!item) continue;
    items.push(item);
    if (!item.foodId) unknown.push(item.name);
  }
  return { items, unknown };
}

// Einträge anhängen, ohne doppelte (gleicher Schlüssel). Liefert eine neue Liste.
export function addPantryItems(items, more) {
  const out = [];
  const seen = new Set();
  for (const it of [...(items || []), ...(more || [])]) {
    if (!it || !String(it.name ?? "").trim()) continue;
    const key = itemKey(it);
    if (key === "x:" || seen.has(key)) continue;
    if (out.length >= MAX_PANTRY_ITEMS) break;
    seen.add(key);
    out.push({ foodId: typeof it.foodId === "string" && it.foodId ? it.foodId : null, name: String(it.name).trim() });
  }
  return out;
}

export function removePantryItem(items, key) {
  return (items || []).filter((it) => itemKey(it) !== key);
}

// Ist die Zutat ein Basisvorrat? Ohne foodId wird der Name über foods.json zugeordnet.
export function isBasic(ing, foods) {
  const id = resolveFoodId(ing, foods);
  return id !== null && BASIC_IDS.includes(id);
}

function resolveFoodId(ing, foods) {
  if (ing && typeof ing.foodId === "string" && ing.foodId) return ing.foodId;
  const food = findFood(ing && ing.name, foods);
  return food ? food.id : null;
}

function pantryIndex(pantry, foods) {
  const keys = new Set();
  for (const it of (pantry && pantry.items) || []) {
    keys.add(itemKey(it));
    // Freie Einträge, die inzwischen einem Lebensmittel entsprechen, zählen auch über die foodId.
    if (!it.foodId) {
      const food = findFood(it.name, foods);
      if (food) keys.add(food.id);
    }
  }
  return keys;
}

function grams(ing) {
  const g = Number(ing && ing.grams);
  return Number.isFinite(g) && g > 0 ? g : 0;
}

// Abgleich eines Rezepts mit dem Vorrat.
// → { have, missing, basics, coverage, weightShare, countShare, total, canCook }
//   coverage = Mittel aus Gewichts- und Anzahlanteil (0…1) der Zutaten, die keine Basisvorräte sind.
export function matchRecipe(recipe, pantry, foods) {
  const useBasics = !pantry || pantry.basics !== false;
  const keys = pantryIndex(pantry, foods);
  const have = [];
  const missing = [];
  const basics = [];
  for (const ing of (recipe && recipe.ingredients) || []) {
    if (!ing || grams(ing) <= 0) continue;
    const id = resolveFoodId(ing, foods);
    const inPantry = keys.has(itemKey(ing)) || (id !== null && keys.has(id));
    if (inPantry) have.push(ing);
    else if (useBasics && id !== null && BASIC_IDS.includes(id)) basics.push(ing);
    else missing.push(ing);
  }
  const counted = have.length + missing.length;
  const haveG = have.reduce((s, i) => s + grams(i), 0);
  const totalG = haveG + missing.reduce((s, i) => s + grams(i), 0);
  let weightShare;
  let countShare;
  if (counted === 0) {
    // Nur Basisvorräte (oder leer): kochbar, wenn überhaupt etwas drin ist.
    weightShare = basics.length ? 1 : 0;
    countShare = weightShare;
  } else {
    countShare = have.length / counted;
    weightShare = totalG > 0 ? haveG / totalG : countShare;
  }
  const coverage = Math.round(((weightShare + countShare) / 2) * 1000) / 1000;
  return {
    have, missing, basics,
    coverage, weightShare, countShare,
    total: counted,
    canCook: missing.length === 0 && have.length + basics.length > 0,
  };
}

// Eigene Rezepte und Starter-Rezepte in eine gemeinsame Form bringen.
// Starter, die schon als eigene Kopie existieren (origin "starter:<id>"), erscheinen nur einmal (als eigene).
export function fridgeCandidates(ownRecipes, starters, foods) {
  const out = [];
  const copied = new Set();
  for (const r of ownRecipes || []) {
    if (!r || typeof r !== "object") continue;
    if (typeof r.origin === "string" && r.origin.startsWith("starter:")) copied.add(r.origin.slice(8));
    out.push({
      key: "own:" + r.id, name: String(r.name ?? ""), portions: r.portions,
      ingredients: Array.isArray(r.ingredients) ? r.ingredients : [],
      minutes: r.minutes, slot: r.slot, own: r, starter: null,
    });
  }
  for (const s of starters || []) {
    if (!s || copied.has(s.id)) continue;
    const { ok, recipe } = resolveStarter(s, foods);
    if (!ok) continue;
    out.push({
      key: "starter:" + s.id, name: recipe.name, portions: recipe.portions, ingredients: recipe.ingredients,
      minutes: s.minutes, slot: s.slot, own: null, starter: s,
    });
  }
  return out;
}

// Rangliste: höchste Abdeckung zuerst, dann weniger Fehlendes, passender Stil, Name.
// opts: { foods, targets, minCoverage = 0 (Rezepte mit Abdeckung 0 fallen immer weg) }
export function rankRecipes(candidates, pantry, opts = {}) {
  const { foods, targets = null, minCoverage = 0 } = opts;
  const rows = [];
  for (const c of candidates || []) {
    const m = matchRecipe(c, pantry, foods);
    if (m.coverage <= 0 || m.coverage < minCoverage) continue;
    const per = perPortion(sumMacros(c.ingredients), c.portions);
    const fit = targets ? styleFit(per, targets) : null;
    rows.push({ ...c, ...m, per, fit });
  }
  rows.sort(
    (a, b) =>
      b.coverage - a.coverage ||
      a.missing.length - b.missing.length ||
      Number(Boolean(b.fit && b.fit.fits)) - Number(Boolean(a.fit && a.fit.fits)) ||
      a.name.localeCompare(b.name, "de"),
  );
  return rows;
}

// Passt eine Portion noch ins Resttagesbudget? rest = remaining(targets, gegessen).
// → "ok" | "knapp" (bis 120 %) | "drueber" | null (ohne Ziel)
export function budgetFit(per, rest) {
  const left = Number(rest && rest.kcal);
  if (!Number.isFinite(left) || !rest) return null;
  const kcal = Number(per && per.kcal) || 0;
  if (kcal <= left) return "ok";
  if (kcal <= left * 1.2 + 50) return "knapp";
  return "drueber";
}

const nf = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });

// Text für die Einkaufsliste: "Brokkoli – 300 g (Brokkoli-Hack-Pfanne)", höchstens 200 Zeichen.
export function missingText(ing, recipeName) {
  const g = grams(ing);
  const amount = g > 0 ? ` – ${nf.format(Math.round(g))} g` : "";
  const from = recipeName ? ` (${String(recipeName).trim()})` : "";
  return `${String(ing && ing.name ? ing.name : "").trim()}${amount}${from}`.slice(0, 200);
}

// Fehlende Zutaten als eigene Einträge auf die Einkaufsliste. Nicht doppelt: steht dieselbe Zutat
// schon offen (nicht abgehakt) auf der Liste, wird sie übersprungen.
// → { shopping (neues Objekt), added, skipped }
export function addMissingToShopping(shopping, missing, recipeName, newId = () => globalThis.crypto.randomUUID()) {
  const cur = shopping && typeof shopping === "object" ? shopping : {};
  const manual = (Array.isArray(cur.manual) ? cur.manual : []).map((e) => ({ ...e }));
  const openNames = manual.filter((e) => e.checked !== true).map((e) => normalize(e.text));
  let added = 0;
  let skipped = 0;
  for (const ing of missing || []) {
    const n = normalize(ing && ing.name);
    if (!n) continue;
    if (openNames.some((t) => t === n || t.startsWith(n + " "))) {
      skipped += 1;
      continue;
    }
    if (manual.length >= 200) {
      skipped += 1;
      continue;
    }
    manual.push({ id: newId(), text: missingText(ing, recipeName), checked: false });
    openNames.push(n);
    added += 1;
  }
  return {
    shopping: {
      selections: Array.isArray(cur.selections) ? cur.selections.map((s) => ({ ...s })) : [],
      manual,
      checked: cur.checked && typeof cur.checked === "object" ? { ...cur.checked } : {},
    },
    added,
    skipped,
  };
}

// Häufigste Lebensmittel der Starter-Rezepte (ohne Basisvorräte) für "Schnell hinzufügen".
// Gleich häufige in Reihenfolge des ersten Auftretens.
export function popularFoodIds(starters, limit = 10) {
  const counts = new Map();
  for (const s of starters || []) {
    const seen = new Set();
    for (const i of (s && s.ingredients) || []) {
      const id = i && i.foodId;
      if (typeof id !== "string" || !id || BASIC_IDS.includes(id) || seen.has(id)) continue;
      seen.add(id);
      counts.set(id, (counts.get(id) || 0) + 1);
    }
  }
  return [...counts]
    .map(([id, n], idx) => ({ id, n, idx }))
    .sort((a, b) => b.n - a.n || a.idx - b.idx)
    .slice(0, Math.max(0, limit))
    .map((x) => x.id);
}
