import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { sumMacros, perPortion } from "../public/js/core/macros.js";

const readJson = (rel) => JSON.parse(readFileSync(join(import.meta.dirname, "..", "public", "data", rel), "utf8"));
const recipes = readJson("recipes.json");
const foods = readJson("foods.json");
const foodById = new Map(foods.map((f) => [f.id, f]));

const SLOTS = ["fruehstueck", "mittag", "abend", "snack"];
const STYLES = ["ausgewogen", "low-carb", "keto", "primal", "carnivore"];
// Kohlenhydrate je Portion (g), obere Grenze je Stil. Ausgewogen hat keine Grenze.
const CARB_LIMIT = { "low-carb": 25, keto: 12, primal: 40, carnivore: 5 };
const CARNIVORE_CATEGORIES = new Set(["fleisch", "fisch", "eier-milch", "fette-oele"]);
const CARNIVORE_EXTRA = new Set(["salz"]);

const macrosOf = (r) => perPortion(sumMacros(r.ingredients.map((i) => ({
  grams: i.grams,
  per100: foodById.get(i.foodId).per100,
}))), r.portions);

describe("Starter-Rezepte (F8)", () => {
  test("genau 30 Rezepte, Ids und Namen eindeutig", () => {
    assert.equal(recipes.length, 30);
    const ids = recipes.map((r) => r.id);
    const names = recipes.map((r) => r.name);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(names).size, names.length);
    for (const id of ids) assert.match(id, /^[a-z0-9-]+$/, `Id "${id}"`);
  });

  test("Grundfelder und Grenzen", () => {
    for (const r of recipes) {
      assert.ok(r.name.trim().length > 0, `${r.id}: Name leer`);
      assert.ok(SLOTS.includes(r.slot), `${r.id}: Slot ${r.slot}`);
      assert.ok(Number.isInteger(r.minutes) && r.minutes >= 5 && r.minutes <= 60, `${r.id}: minutes`);
      assert.ok(Number.isInteger(r.portions) && r.portions >= 1 && r.portions <= 4, `${r.id}: portions`);
      assert.ok(Array.isArray(r.steps) && r.steps.length >= 3 && r.steps.length <= 6, `${r.id}: steps Anzahl`);
      for (const s of r.steps) {
        assert.ok(s.trim().length > 0 && s.length <= 200, `${r.id}: Schritt leer oder über 200 Zeichen`);
      }
      assert.ok(Array.isArray(r.styles) && r.styles.length > 0, `${r.id}: styles leer`);
      for (const s of r.styles) assert.ok(STYLES.includes(s), `${r.id}: Stil ${s}`);
    }
  });

  test("Zutaten: foodId existiert, Gramm in 5er-Schritten, Eier in Vielfachen von 60", () => {
    for (const r of recipes) {
      assert.ok(r.ingredients.length > 0, `${r.id}: keine Zutaten`);
      for (const i of r.ingredients) {
        assert.ok(foodById.has(i.foodId), `${r.id}: unbekannte foodId "${i.foodId}"`);
        assert.ok(Number.isInteger(i.grams) && i.grams > 0 && i.grams % 5 === 0, `${r.id}: ${i.foodId} ${i.grams} g`);
        if (i.foodId === "ei") assert.equal(i.grams % 60, 0, `${r.id}: Eier ${i.grams} g`);
      }
    }
  });

  test("Kalorien je Portion zwischen 150 und 1100", () => {
    for (const r of recipes) {
      const kcal = macrosOf(r).kcal;
      assert.ok(kcal >= 150 && kcal <= 1100, `${r.id}: ${kcal.toFixed(0)} kcal je Portion`);
    }
  });

  test("Mittag und Abend mit mindestens 20 g Eiweiß je Portion", () => {
    for (const r of recipes.filter((x) => x.slot === "mittag" || x.slot === "abend")) {
      const protein = macrosOf(r).protein;
      assert.ok(protein >= 20, `${r.id}: ${protein.toFixed(1)} g Eiweiß je Portion`);
    }
  });

  test("je Slot mindestens 4 Rezepte", () => {
    for (const slot of SLOTS) {
      const n = recipes.filter((r) => r.slot === slot).length;
      assert.ok(n >= 4, `Slot ${slot}: ${n}`);
    }
  });

  test("je Stil mindestens 6 Rezepte", () => {
    for (const style of STYLES) {
      const n = recipes.filter((r) => r.styles.includes(style)).length;
      assert.ok(n >= 6, `Stil ${style}: ${n}`);
    }
  });

  test("Kohlenhydrate je Portion innerhalb der Stilgrenzen", () => {
    for (const r of recipes) {
      const carbs = macrosOf(r).carbs;
      for (const style of r.styles) {
        const limit = CARB_LIMIT[style];
        if (limit !== undefined) {
          assert.ok(carbs <= limit, `${r.id}: ${carbs.toFixed(1)} g Kohlenhydrate, Stil ${style} erlaubt ${limit} g`);
        }
      }
    }
  });

  test("Carnivore nur mit erlaubten Kategorien und salz", () => {
    for (const r of recipes.filter((x) => x.styles.includes("carnivore"))) {
      for (const i of r.ingredients) {
        const food = foodById.get(i.foodId);
        const ok = CARNIVORE_CATEGORIES.has(food.category) || CARNIVORE_EXTRA.has(food.id);
        assert.ok(ok, `${r.id}: ${i.foodId} ist für Carnivore nicht erlaubt`);
      }
    }
  });
});
