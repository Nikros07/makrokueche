// Kühlschrank (core/fridge.js): Vorrat erkennen, Rezepte abgleichen, Rangliste, Einkaufsliste.
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  BASIC_IDS, emptyPantry, itemKey, pantryItemFromText, parsePantryText, addPantryItems, removePantryItem,
  isBasic, matchRecipe, fridgeCandidates, rankRecipes, budgetFit, missingText, addMissingToShopping, MAX_PANTRY_ITEMS,
  popularFoodIds,
} from "../public/js/core/fridge.js";
import { calcTargets } from "../public/js/core/targets.js";

const DATA = path.join(import.meta.dirname, "..", "public", "data");
const FOODS_RAW = JSON.parse(fs.readFileSync(path.join(DATA, "foods.json"), "utf8"));
const FOODS = Array.isArray(FOODS_RAW) ? FOODS_RAW : FOODS_RAW.foods;
const STARTERS = JSON.parse(fs.readFileSync(path.join(DATA, "recipes.json"), "utf8"));

const per = (kcal, protein, fat, carbs, fiber) => ({ kcal, protein, fat, carbs, fiber });
const ing = (foodId, grams, name = foodId, p = per(100, 10, 5, 5, 1)) => ({ name, grams, foodId, per100: p, source: foodId ? "db" : "manual" });
const pantry = (ids, basics = true) => ({ items: ids.map((id) => ({ foodId: id, name: id })), basics });

const deepFreeze = (o) => {
  Object.values(o).forEach((v) => typeof v === "object" && v !== null && deepFreeze(v));
  return Object.freeze(o);
};

describe("fridge: Vorrat erfassen", () => {
  test("Basisliste existiert vollständig in foods.json", () => {
    const ids = new Set(FOODS.map((f) => f.id));
    for (const id of BASIC_IDS) assert.ok(ids.has(id), id);
    assert.deepEqual(emptyPantry(), { items: [], basics: true });
  });

  test("itemKey: foodId, sonst normalisierter Name", () => {
    assert.equal(itemKey({ foodId: "ei", name: "Eier" }), "ei");
    assert.equal(itemKey({ foodId: null, name: "Grüne Soße!" }), "x:gruene sosse");
    assert.equal(itemKey(null), "x:");
  });

  test("pantryItemFromText: Mengen abschneiden, Zuordnung über findFood", () => {
    assert.deepEqual(pantryItemFromText("3 Eier", FOODS), { foodId: "ei", name: "Ei" });
    assert.deepEqual(pantryItemFromText("500 g Brokkoli", FOODS), { foodId: "brokkoli", name: "Brokkoli" });
    assert.deepEqual(pantryItemFromText("  Zauberpilz  ", FOODS), { foodId: null, name: "Zauberpilz" });
    assert.equal(pantryItemFromText("", FOODS), null);
    assert.equal(pantryItemFromText("   ", FOODS), null);
    assert.equal(pantryItemFromText("!!!", FOODS), null);
    assert.equal(pantryItemFromText("x".repeat(200), FOODS).name.length, 80);
  });

  test("parsePantryText: Komma, und, Zeilen; unbekannte werden gemeldet", () => {
    const r = parsePantryText("Eier, 500 g Brokkoli und Zauberpilz\nTomaten", FOODS);
    assert.deepEqual(r.items.map((i) => i.foodId), ["ei", "brokkoli", null, "tomate"]);
    assert.deepEqual(r.unknown, ["Zauberpilz"]);
    assert.deepEqual(parsePantryText("", FOODS), { items: [], unknown: [] });
  });

  test("addPantryItems: ohne Doppelte, ohne Leere, mit Obergrenze, Eingabe unverändert", () => {
    const a = deepFreeze([{ foodId: "ei", name: "Ei" }]);
    const out = addPantryItems(a, [{ foodId: "ei", name: "Eier" }, { foodId: null, name: "Pilz" }, { foodId: null, name: " pilz " }, { name: "" }, null]);
    assert.deepEqual(out, [{ foodId: "ei", name: "Ei" }, { foodId: null, name: "Pilz" }]);
    const many = Array.from({ length: MAX_PANTRY_ITEMS + 5 }, (_, i) => ({ foodId: null, name: `Ding ${i}` }));
    assert.equal(addPantryItems([], many).length, MAX_PANTRY_ITEMS);
    assert.deepEqual(removePantryItem(out, "x:pilz"), [{ foodId: "ei", name: "Ei" }]);
    assert.deepEqual(removePantryItem(null, "ei"), []);
  });

  test("isBasic über foodId oder Namen", () => {
    assert.equal(isBasic({ foodId: "salz" }, FOODS), true);
    assert.equal(isBasic({ foodId: null, name: "Olivenöl" }, FOODS), true);
    assert.equal(isBasic({ foodId: "kokosmilch-dose" }, FOODS), false);
    assert.equal(isBasic({ foodId: null, name: "Zauberpilz" }, FOODS), false);
  });
});

describe("fridge: Rezept abgleichen", () => {
  const recipe = {
    name: "Hack mit Brokkoli",
    portions: 2,
    ingredients: [ing("rinderhack", 300), ing("brokkoli", 100), ing("salz", 3), ing("olivenoel", 10)],
  };

  test("Abdeckung nach Gewicht und Anzahl, Basisvorräte zählen nicht als fehlend", () => {
    const m = matchRecipe(recipe, pantry(["rinderhack"]), FOODS);
    assert.deepEqual(m.have.map((i) => i.foodId), ["rinderhack"]);
    assert.deepEqual(m.missing.map((i) => i.foodId), ["brokkoli"]);
    assert.deepEqual(m.basics.map((i) => i.foodId), ["salz", "olivenoel"]);
    assert.equal(m.weightShare, 0.75);
    assert.equal(m.countShare, 0.5);
    assert.equal(m.coverage, 0.625);
    assert.equal(m.total, 2);
    assert.equal(m.canCook, false);
  });

  test("alles da → canCook und Abdeckung 1", () => {
    const m = matchRecipe(recipe, pantry(["rinderhack", "brokkoli"]), FOODS);
    assert.equal(m.coverage, 1);
    assert.equal(m.canCook, true);
    assert.equal(m.missing.length, 0);
  });

  test("Basisvorräte abgeschaltet: Salz und Öl fehlen", () => {
    const m = matchRecipe(recipe, pantry(["rinderhack", "brokkoli"], false), FOODS);
    assert.deepEqual(m.missing.map((i) => i.foodId), ["salz", "olivenoel"]);
    assert.equal(m.basics.length, 0);
    assert.equal(m.canCook, false);
    assert.equal(m.countShare, 0.5);
  });

  test("Basisvorrat im Vorrat zählt als vorhanden", () => {
    const m = matchRecipe(recipe, pantry(["salz"], false), FOODS);
    assert.deepEqual(m.have.map((i) => i.foodId), ["salz"]);
  });

  test("Zutaten ohne foodId: Zuordnung über Namen, freie Vorratseinträge über Namen", () => {
    const r = { portions: 1, ingredients: [ing(null, 200, "Rinderhack"), ing(null, 50, "Zauberpilz")] };
    const p = { items: [{ foodId: "rinderhack", name: "Rinderhackfleisch" }, { foodId: null, name: "zauberpilz" }], basics: true };
    const m = matchRecipe(r, p, FOODS);
    assert.equal(m.have.length, 2);
    // freier Vorratseintrag "Brokkoli" (ohne foodId) trifft Zutat mit foodId brokkoli
    const m2 = matchRecipe({ ingredients: [ing("brokkoli", 100)] }, { items: [{ foodId: null, name: "Brokkoli" }] }, FOODS);
    assert.equal(m2.canCook, true);
  });

  test("leeres Rezept, Zutaten mit 0 g, nur Basisvorräte, ohne Vorrat", () => {
    assert.equal(matchRecipe({ ingredients: [] }, pantry([]), FOODS).coverage, 0);
    assert.equal(matchRecipe({ ingredients: [] }, pantry([]), FOODS).canCook, false);
    assert.equal(matchRecipe({}, null, FOODS).coverage, 0);
    assert.equal(matchRecipe({ ingredients: [ing("ei", 0)] }, pantry(["ei"]), FOODS).have.length, 0);
    const onlyBasics = matchRecipe({ ingredients: [ing("salz", 2)] }, pantry([]), FOODS);
    assert.equal(onlyBasics.coverage, 1);
    assert.equal(onlyBasics.canCook, true);
    const none = matchRecipe(recipe, null, FOODS); // ohne Vorrat: Basics an, nichts da
    assert.equal(none.coverage, 0);
  });

  test("Eingaben bleiben unverändert", () => {
    const r = deepFreeze(structuredClone(recipe));
    const p = deepFreeze(pantry(["rinderhack"]));
    assert.doesNotThrow(() => matchRecipe(r, p, FOODS));
  });
});

describe("fridge: Kandidaten und Rangliste", () => {
  test("fridgeCandidates: Starter aufgelöst, eigene Kopie ersetzt den Starter", () => {
    const own = [{ id: "u1", name: "Meins", portions: 1, ingredients: [ing("ei", 120)], origin: `starter:${STARTERS[0].id}` }];
    const c = fridgeCandidates(own, STARTERS, FOODS);
    assert.equal(c.length, STARTERS.length); // 1 eigenes + 29 Starter
    assert.equal(c[0].key, "own:u1");
    assert.ok(!c.some((x) => x.key === `starter:${STARTERS[0].id}`));
    const starter = c.find((x) => x.starter);
    assert.ok(starter.ingredients.every((i) => i.foodId && i.per100));
    assert.deepEqual(fridgeCandidates(null, null, FOODS), []);
    assert.equal(fridgeCandidates([null], [{ id: "kaputt", ingredients: [{ foodId: "gibtsnicht", grams: 5 }] }], FOODS).length, 0);
  });

  test("rankRecipes: Sortierung nach Abdeckung, dann weniger Fehlendes, dann Name; 0 % fällt weg", () => {
    const c = [
      { key: "a", name: "Beta", portions: 1, ingredients: [ing("ei", 100), ing("brokkoli", 100)] },
      { key: "b", name: "Alpha", portions: 1, ingredients: [ing("ei", 100), ing("brokkoli", 100)] },
      { key: "c", name: "Voll", portions: 1, ingredients: [ing("ei", 100)] },
      { key: "d", name: "Nichts", portions: 1, ingredients: [ing("lachs", 100)] },
      { key: "e", name: "Drei", portions: 1, ingredients: [ing("ei", 100), ing("brokkoli", 50), ing("tomate", 50)] },
    ];
    const r = rankRecipes(c, pantry(["ei"]), { foods: FOODS });
    assert.deepEqual(r.map((x) => x.key), ["c", "b", "a", "e"]);
    assert.equal(r[0].per.kcal, 100);
    assert.equal(r[0].fit, null);
    assert.equal(rankRecipes(c, pantry(["ei"]), { foods: FOODS, minCoverage: 0.6 }).length, 1);
    assert.deepEqual(rankRecipes(c, pantry([]), { foods: FOODS }), []);
  });

  test("rankRecipes: bei gleicher Abdeckung gewinnt der passende Stil", () => {
    const targets = calcTargets({ sex: "w", age: 30, heightCm: 165, weightKg: 65, activity: "leicht", goal: "halten", style: "keto", meals: 3, goalWeightKg: null });
    const c = [
      { key: "carb", name: "A Nudeln", portions: 1, ingredients: [ing("ei", 100, "Ei", per(300, 10, 5, 60, 2))] },
      { key: "keto", name: "B Ei", portions: 1, ingredients: [ing("ei", 100, "Ei", per(150, 12, 10, 1, 0))] },
    ];
    const r = rankRecipes(c, pantry(["ei"]), { foods: FOODS, targets });
    assert.deepEqual(r.map((x) => x.key), ["keto", "carb"]);
    assert.equal(r[0].fit.fits, true);
    assert.equal(r[1].fit.fits, false);
  });

  test("echte Starter: mit Eiern, Speck und Butter ist Rührei mit Speck sofort kochbar", () => {
    const c = fridgeCandidates([], STARTERS, FOODS);
    const { items } = parsePantryText("Eier, Bacon, Butter", FOODS);
    const r = rankRecipes(c, { items, basics: true }, { foods: FOODS });
    const ruehrei = r.find((x) => x.key === "starter:ruehrei-speck");
    assert.ok(ruehrei, "Rührei mit Speck fehlt in der Rangliste");
    assert.equal(ruehrei.canCook, true);
    assert.equal(r[0].coverage, 1);
  });
});

describe("fridge: Budget und Einkaufsliste", () => {
  test("budgetFit", () => {
    assert.equal(budgetFit({ kcal: 500 }, { kcal: 600 }), "ok");
    assert.equal(budgetFit({ kcal: 700 }, { kcal: 600 }), "knapp");
    assert.equal(budgetFit({ kcal: 900 }, { kcal: 600 }), "drueber");
    assert.equal(budgetFit({ kcal: 30 }, { kcal: 0 }), "knapp");
    assert.equal(budgetFit({ kcal: 500 }, null), null);
    assert.equal(budgetFit({ kcal: 500 }, {}), null);
  });

  test("missingText: de-DE gerundet, Rezeptname, höchstens 200 Zeichen", () => {
    assert.equal(missingText(ing("brokkoli", 1250.4, "Brokkoli"), "Pfanne"), "Brokkoli – 1.250 g (Pfanne)");
    assert.equal(missingText(ing("brokkoli", 0, "Brokkoli")), "Brokkoli");
    assert.equal(missingText(ing("x", 10, "x".repeat(300))).length, 200);
  });

  test("addMissingToShopping: hängt an, überspringt offene Doppelte, Eingabe unverändert", () => {
    let n = 0;
    const id = () => `id${++n}`;
    const shop = deepFreeze({
      selections: [{ recipeId: "r", portions: 2 }],
      manual: [{ id: "m1", text: "Brokkoli – 200 g (Alt)", checked: false }, { id: "m2", text: "Tomate", checked: true }],
      checked: { ei: true },
    });
    const missing = [ing("brokkoli", 100, "Brokkoli"), ing("tomate", 80, "Tomate"), ing("lachs", 150, "Lachs"), ing("x", 1, "")];
    const r = addMissingToShopping(shop, missing, "Neu", id);
    assert.equal(r.added, 2);
    assert.equal(r.skipped, 1);
    assert.deepEqual(r.shopping.manual.slice(2), [
      { id: "id1", text: "Tomate – 80 g (Neu)", checked: false },
      { id: "id2", text: "Lachs – 150 g (Neu)", checked: false },
    ]);
    assert.deepEqual(r.shopping.selections, shop.selections);
    assert.deepEqual(r.shopping.checked, { ei: true });
    // zweimal hintereinander: nichts Neues
    assert.equal(addMissingToShopping(r.shopping, missing, "Neu", id).added, 0);
  });

  test("addMissingToShopping: leere oder kaputte Liste, Obergrenze 200", () => {
    const r = addMissingToShopping(null, [ing("ei", 60, "Ei")], null, () => "a");
    assert.deepEqual(r.shopping, { selections: [], manual: [{ id: "a", text: "Ei – 60 g", checked: false }], checked: {} });
    const full = { selections: [], manual: Array.from({ length: 200 }, (_, i) => ({ id: `m${i}`, text: `Ding ${i}`, checked: false })), checked: {} };
    const r2 = addMissingToShopping(full, [ing("ei", 60, "Ei")], null, () => "b");
    assert.equal(r2.added, 0);
    assert.equal(r2.skipped, 1);
  });
});

describe("fridge: Schnell hinzufügen", () => {
  test("popularFoodIds zählt je Rezept einmal, ohne Basisvorräte, mit Limit", () => {
    const s = [
      { ingredients: [{ foodId: "ei" }, { foodId: "ei" }, { foodId: "salz" }, { foodId: "speck" }] },
      { ingredients: [{ foodId: "ei" }, { foodId: "tomate" }] },
      { ingredients: [{ foodId: "tomate" }, { foodId: null }] },
    ];
    assert.deepEqual(popularFoodIds(s), ["ei", "tomate", "speck"]);
    assert.deepEqual(popularFoodIds(s, 1), ["ei"]);
    assert.deepEqual(popularFoodIds(null), []);
    const real = popularFoodIds(STARTERS, 8);
    assert.equal(real.length, 8);
    assert.ok(real.every((id) => FOODS.some((f) => f.id === id) && !BASIC_IDS.includes(id)));
  });
});
