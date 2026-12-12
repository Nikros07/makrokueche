import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { radarValues, satietyScore, fiberTarget, RADAR_MAX } from "../public/js/core/radar.js";
import { remaining, suggestFillers } from "../public/js/core/suggest.js";
import {
  dayTotals, groupBySlot, entryFromRecipe, entryFromDraft, entryFromFood, diaryStreak, shiftDate, weekDates, slotForHour,
} from "../public/js/core/diary.js";
import { planSelections, planDayTotals } from "../public/js/core/plan.js";
import { resolveStarter, starterMacros, findOwnByOrigin, ensureOwnRecipe } from "../public/js/core/starter.js";

const per = (kcal, protein, fat, carbs, fiber) => ({ kcal, protein, fat, carbs, fiber });

const FOODS = {
  quark: { id: "magerquark", name: "Magerquark", category: "eier-milch", per100: per(67, 12, 0.3, 4, 0) },
  ei: { id: "ei", name: "Ei", category: "eier-milch", per100: per(143, 12.6, 9.5, 0.7, 0) },
  hack: { id: "rinderhack", name: "Rinderhack", category: "fleisch", per100: per(250, 20, 19, 0, 0) },
  linsen: { id: "linsen", name: "Linsen", category: "huelsenfruechte", per100: per(340, 24, 1.5, 50, 8) },
  mandeln: { id: "mandeln", name: "Mandeln", category: "nuesse-samen", per100: per(600, 21, 50, 5, 12) },
  hafer: { id: "haferflocken", name: "Haferflocken", category: "getreide-beilagen", per100: per(370, 13, 7, 60, 10) },
  butter: { id: "butter", name: "Butter", category: "fette-oele", per100: per(740, 0.7, 82, 0.6, 0) },
  brokkoli: { id: "brokkoli", name: "Brokkoli", category: "gemuese", per100: per(34, 2.8, 0.4, 4, 2.6) },
  salz: { id: "salz", name: "Salz", category: "gewuerze-sonstiges", per100: per(0, 0, 0, 0, 0) },
  cola: { id: "cola", name: "Cola", category: "getraenke", per100: per(42, 0, 0, 10.6, 0) },
};
const ALL_FOODS = Object.values(FOODS);
const ids = (list) => list.map((s) => s.food.id);

// ---------------------------------------------------------------- radar

describe("radar", () => {
  test("satietyScore und fiberTarget", () => {
    assert.equal(satietyScore({ kcal: 600, protein: 35, fiber: 7 }), 7);
    assert.equal(satietyScore({ kcal: 0, protein: 35, fiber: 7 }), 0);
    assert.equal(satietyScore({ kcal: -10, protein: 35, fiber: 7 }), 0);
    assert.equal(satietyScore({ kcal: 600, protein: "x", fiber: null }), 0);
    assert.equal(fiberTarget(600), 8);
    assert.equal(fiberTarget(2000), 28);
    assert.equal(fiberTarget(0), 1);
  });

  test("radarValues mit Beispiel von Hand gerechnet", () => {
    const r = radarValues(
      { kcal: 600, protein: 35, fat: 40, carbs: 30, fiber: 7 },
      { kcal: 600, protein: 35, fat: 40, carbs: 30 },
    );
    assert.equal(r.maxRatio, RADAR_MAX);
    assert.deepEqual(r.axes.map((a) => a.key), ["kcal", "protein", "fat", "carbs", "fiber", "satiety"]);
    const byKey = Object.fromEntries(r.axes.map((a) => [a.key, a]));
    for (const k of ["kcal", "protein", "fat", "carbs"]) assert.equal(byKey[k].ratio, 1, k);
    assert.ok(Math.abs(byKey.fiber.ratio - 0.875) < 1e-9);
    assert.equal(byKey.fiber.target, 8);
    assert.ok(Math.abs(byKey.satiety.ratio - 7 / 12) < 1e-9);
    assert.equal(byKey.satiety.target, 12);
    assert.equal(byKey.satiety.value, 7);
  });

  test("Ziel 0 ist neutral, Verhältnis wird bei 1,5 begrenzt", () => {
    const r = radarValues({ kcal: 3000, protein: 300, fat: 0, carbs: 10, fiber: 0 }, { kcal: 1000, protein: 100, fat: 0, carbs: 0 });
    const byKey = Object.fromEntries(r.axes.map((a) => [a.key, a]));
    assert.equal(byKey.fat.ratio, 1);
    assert.equal(byKey.carbs.ratio, 1);
    assert.equal(byKey.kcal.ratio, 3);
    assert.equal(byKey.kcal.ratioClamped, 1.5);
    assert.equal(byKey.protein.ratioClamped, 1.5);
  });

  test("Anzeigeformate de-DE", () => {
    const r = radarValues(
      { kcal: 1234.4, protein: 31.6, fat: 7.5, carbs: 9.96, fiber: 7.46 },
      { kcal: 1000, protein: 30, fat: 30, carbs: 30 },
    );
    const d = Object.fromEntries(r.axes.map((a) => [a.key, a.display]));
    assert.equal(d.kcal, "1.234 kcal");
    assert.equal(d.protein, "32 g");
    assert.equal(d.fat, "8 g");
    assert.equal(d.carbs, "10 g");
    assert.equal(d.fiber, "7,5 g");
    assert.equal(d.satiety, "3,2 g/100 kcal");
    const big = radarValues({ fiber: 12.4 }, {}).axes.find((a) => a.key === "fiber");
    assert.equal(big.display, "12 g");
  });

  test("fehlende Werte zählen als 0", () => {
    const r = radarValues({}, {});
    assert.ok(r.axes.every((a) => a.value === 0 && Number.isFinite(a.ratio)));
  });
});

// ---------------------------------------------------------------- suggest

describe("suggest", () => {
  test("remaining zieht Gegessenes ab, nie unter 0", () => {
    const rest = remaining({ kcal: 1840, protein: 120, fat: 60, carbs: 200 }, { kcal: 1200, protein: 130, fat: 20, carbs: 50, fiber: 3 });
    assert.equal(rest.kcal, 640);
    assert.equal(rest.protein, 0);
    assert.equal(rest.fat, 40);
    assert.equal(rest.carbs, 150);
    assert.equal(rest.fiber, Math.max(0, fiberTarget(1840) - 3));
  });

  test("protein als Hauptwert, Ausgabe und Gramm", () => {
    const gap = { kcal: 400, protein: 30, fat: 5, carbs: 0, fiber: 0 };
    const out = suggestFillers(gap, ALL_FOODS, { style: "ausgewogen" });
    assert.deepEqual(ids(out), ["magerquark", "ei", "rinderhack", "linsen"]);
    assert.equal(out[0].primary, "protein");
    assert.equal(out[0].grams, 250);
    assert.equal(out[0].macros.protein, 30);
    assert.equal(out[0].reason, "+30 g Eiweiß");
  });

  test("Fett als Hauptwert, Kategorien erlaubt, Mindestmenge 10 g für fette-oele", () => {
    const gap = { kcal: 0, protein: 0, fat: 20, carbs: 0, fiber: 0 };
    const out = suggestFillers(gap, [FOODS.butter], { style: "ausgewogen" });
    assert.equal(out.length, 1);
    assert.equal(out[0].grams, 10);
    assert.equal(out[0].primary, "fat");
  });

  test("Fett-Hauptwert nimmt nur erlaubte Kategorien", () => {
    const gap = { kcal: 300, protein: 0, fat: 20, carbs: 10, fiber: 0 };
    const out = suggestFillers(gap, ALL_FOODS, { style: "ausgewogen" });
    assert.deepEqual(ids(out), ["butter", "mandeln", "rinderhack", "ei"]);
    assert.ok(!out.some((s) => s.food.category === "huelsenfruechte"));
  });

  test("Kohlenhydrate als Hauptwert, nicht bei keto", () => {
    const gap = { kcal: 300, protein: 0, fat: 5, carbs: 40, fiber: 0 };
    assert.deepEqual(ids(suggestFillers(gap, ALL_FOODS, { style: "ausgewogen" })), ["haferflocken", "linsen"]);
    assert.deepEqual(suggestFillers(gap, ALL_FOODS, { style: "keto" }), []);
  });

  test("Ballaststoffe als Hauptwert", () => {
    const gap = { kcal: 200, protein: 0, fat: 0, carbs: 0, fiber: 8 };
    const out = suggestFillers(gap, ALL_FOODS, { style: "ausgewogen" });
    assert.deepEqual(ids(out), ["haferflocken", "linsen", "mandeln"]);
    assert.equal(out[0].grams, 55);
  });

  test("carnivore: keine Ballaststoffe, nur erlaubte Kategorien", () => {
    assert.deepEqual(suggestFillers({ kcal: 200, protein: 0, fat: 0, carbs: 0, fiber: 8 }, ALL_FOODS, { style: "carnivore" }), []);
    const out = suggestFillers({ kcal: 400, protein: 30, fat: 0, carbs: 0, fiber: 0 }, ALL_FOODS, { style: "carnivore" });
    assert.deepEqual(ids(out), ["magerquark", "ei", "rinderhack"]);
  });

  test("keto filtert Kohlenhydrate über 10 g je 100 g", () => {
    const out = suggestFillers({ kcal: 400, protein: 30, fat: 0, carbs: 0, fiber: 0 }, ALL_FOODS, { style: "keto" });
    assert.deepEqual(ids(out), ["magerquark", "ei", "rinderhack", "mandeln"]);
    assert.ok(!out.some((s) => s.food.id === "linsen" || s.food.id === "haferflocken"));
  });

  test("höchstens 2 je Kategorie, Limit wirkt", () => {
    const custom = [
      { id: "a", name: "A", category: "eier-milch", per100: per(100, 30, 0, 0, 0) },
      { id: "b", name: "B", category: "eier-milch", per100: per(100, 25, 0, 0, 0) },
      { id: "c", name: "C", category: "eier-milch", per100: per(100, 20, 0, 0, 0) },
      { id: "d", name: "D", category: "fleisch", per100: per(200, 15, 0, 0, 0) },
    ];
    const out = suggestFillers({ kcal: 300, protein: 30, fat: 0, carbs: 0, fiber: 0 }, custom, { style: "ausgewogen" });
    assert.deepEqual(ids(out), ["a", "b", "d"]);
    const one = suggestFillers({ kcal: 300, protein: 30, fat: 0, carbs: 0, fiber: 0 }, custom, { style: "ausgewogen", limit: 1 });
    assert.equal(one.length, 1);
  });

  test("Mindestmenge 20 g verwirft Treffer", () => {
    const nuss = { id: "nuss", name: "Nuss", category: "nuesse-samen", per100: per(800, 20, 70, 5, 5) };
    assert.deepEqual(suggestFillers({ kcal: 0, protein: 30, fat: 0, carbs: 0, fiber: 0 }, [nuss], { style: "ausgewogen" }), []);
  });

  test("keine Lücke, leeres Ergebnis, Eingaben bleiben unverändert", () => {
    const gap = Object.freeze({ kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 });
    const foods = Object.freeze([...ALL_FOODS]);
    assert.deepEqual(suggestFillers(gap, foods, { style: "ausgewogen" }), []);
    assert.equal(gap.kcal, 0);
  });
});

// ---------------------------------------------------------------- diary

describe("diary", () => {
  const eggs = { slot: "fruehstueck", name: "Rührei", recipeId: null, portions: 1, macros: { kcal: 320, protein: 22, fat: 24, carbs: 2, fiber: 0 } };
  const apple = { slot: "snack", name: "Apfel", recipeId: null, portions: 1, macros: { kcal: 52, protein: 0.3, fat: 0.2, carbs: 14, fiber: 2.4 } };

  test("dayTotals summiert, leere Liste ergibt Nullen", () => {
    assert.deepEqual(dayTotals([]), { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 });
    const t = dayTotals([eggs, apple]);
    assert.equal(t.kcal, 372);
    assert.equal(t.fiber, 2.4);
  });

  test("groupBySlot hat alle Slots", () => {
    const g = groupBySlot([eggs, apple]);
    assert.deepEqual(Object.keys(g), ["fruehstueck", "mittag", "abend", "snack"]);
    assert.equal(g.fruehstueck.length, 1);
    assert.equal(g.snack[0].name, "Apfel");
    assert.deepEqual(g.mittag, []);
  });

  const recipe = {
    id: "r1",
    name: "Rührei",
    portions: 2,
    ingredients: [{ grams: 120, per100: per(143, 12.6, 9.5, 0.7, 0) }],
  };

  test("entryFromRecipe skaliert Portionen", () => {
    const e = entryFromRecipe(recipe, 1, "mittag");
    assert.equal(e.name, "Rührei");
    assert.equal(e.recipeId, "r1");
    assert.equal(e.portions, 1);
    assert.equal(e.macros.kcal, 85.8);
    assert.equal(e.macros.protein, 7.6);
    assert.equal(entryFromRecipe(recipe, 2, "mittag").macros.kcal, 171.6);
  });

  test("entryFromDraft nimmt Namen oder Standard", () => {
    const d = { name: "", portions: 1, ingredients: [{ grams: 100, per100: per(100, 10, 5, 10, 1) }] };
    const e = entryFromDraft(d, 2, "abend");
    assert.equal(e.name, "Eigene Mahlzeit");
    assert.equal(e.recipeId, null);
    assert.equal(e.portions, 2);
    assert.equal(e.macros.kcal, 200);
    assert.equal(entryFromDraft({ ...d, name: "Suppe" }, 1, "abend").name, "Suppe");
  });

  test("entryFromFood rechnet Gramm", () => {
    const e = entryFromFood({ id: "q", name: "Magerquark", per100: per(67, 12, 0.3, 4, 0) }, 50, "snack");
    assert.equal(e.name, "Magerquark");
    assert.equal(e.portions, null);
    assert.equal(e.macros.protein, 6);
    assert.equal(e.macros.kcal, 33.5);
  });

  test("diaryStreak: heute leer, Lücken, mehrere Tage", () => {
    const x = [eggs];
    assert.equal(diaryStreak({ "2026-12-08": x, "2026-12-07": x }, "2026-12-09"), 2);
    assert.equal(diaryStreak({ "2026-12-09": x, "2026-12-08": x }, "2026-12-09"), 2);
    assert.equal(diaryStreak({ "2026-12-09": x, "2026-12-07": x }, "2026-12-09"), 1);
    assert.equal(diaryStreak({}, "2026-12-09"), 0);
    assert.equal(diaryStreak({ "2026-12-08": [] }, "2026-12-09"), 0);
  });

  test("shiftDate über Monats- und Jahresgrenzen", () => {
    assert.equal(shiftDate("2026-12-31", 1), "2027-01-01");
    assert.equal(shiftDate("2027-01-01", -1), "2026-12-31");
    assert.equal(shiftDate("2026-03-01", -1), "2026-02-28");
    assert.equal(shiftDate("2026-12-09", 0), "2026-12-09");
  });

  test("weekDates: Mittwoch, Sonntag, Montag", () => {
    const week = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
    assert.deepEqual(weekDates("2026-12-09"), week);
    assert.deepEqual(weekDates("2026-12-13"), week);
    assert.deepEqual(weekDates("2026-12-07"), week);
  });
});

// ---------------------------------------------------------------- plan

describe("plan", () => {
  const recipes = [
    { id: "a", name: "A", portions: 2, ingredients: [{ grams: 200, per100: per(100, 10, 5, 10, 1) }] },
  ];

  test("planSelections summiert über Tage in Reihenfolge des ersten Auftretens", () => {
    const plan = {
      "2026-12-07": { mittag: { recipeId: "a", portions: 1 }, abend: { recipeId: "b", portions: 2 } },
      "2026-12-08": { fruehstueck: { recipeId: "a", portions: 1.5 } },
    };
    assert.deepEqual(planSelections(plan, ["2026-12-07", "2026-12-08", "2026-12-09"]), [
      { recipeId: "a", portions: 2.5 },
      { recipeId: "b", portions: 2 },
    ]);
    assert.deepEqual(planSelections({}, ["2026-12-07"]), []);
  });

  test("planDayTotals überspringt unbekannte Rezepte", () => {
    const t = planDayTotals({ mittag: { recipeId: "a", portions: 1 }, abend: { recipeId: "gone", portions: 1 } }, recipes);
    assert.deepEqual(t, { kcal: 100, protein: 10, fat: 5, carbs: 10, fiber: 1 });
    assert.deepEqual(planDayTotals(undefined, []), { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 });
  });
});

// ---------------------------------------------------------------- starter

describe("starter", () => {
  const foods = [
    { id: "ei", name: "Ei", category: "eier-milch", per100: per(143, 12.6, 9.5, 0.7, 0) },
    { id: "bacon", name: "Bacon", category: "fleisch", per100: per(540, 37, 42, 1, 0) },
  ];
  const starter = {
    id: "speck-ei-pfanne",
    name: "Speck-Ei-Pfanne",
    slot: "fruehstueck",
    minutes: 10,
    portions: 1,
    ingredients: [{ foodId: "ei", grams: 120 }, { foodId: "bacon", grams: 45 }, { foodId: "nope", grams: 10 }],
    steps: ["Bacon braten."],
    styles: ["keto"],
  };

  test("resolveStarter: unbekannte foodId landet in missing", () => {
    const r = resolveStarter(starter, foods);
    assert.equal(r.ok, false);
    assert.deepEqual(r.missing, ["nope"]);
    assert.equal(r.recipe.ingredients.length, 2);
    assert.equal(r.recipe.origin, "starter:speck-ei-pfanne");
    assert.equal(r.recipe.ingredients[0].source, "db");
    assert.equal(r.recipe.ingredients[0].name, "Ei");
    assert.equal(resolveStarter({ ...starter, ingredients: [{ foodId: "ei", grams: 100 }] }, foods).ok, true);
  });

  test("starterMacros je Portion", () => {
    const s = { ...starter, portions: 2, ingredients: [{ foodId: "ei", grams: 100 }] };
    const m = starterMacros(s, foods);
    assert.equal(m.kcal, 71.5);
    assert.equal(m.protein, 6.3);
  });

  test("findOwnByOrigin", () => {
    const recipes = [{ id: "x", origin: "starter:speck-ei-pfanne" }];
    assert.equal(findOwnByOrigin(recipes, "speck-ei-pfanne").id, "x");
    assert.equal(findOwnByOrigin(recipes, "anders"), null);
    assert.equal(findOwnByOrigin(undefined, "x"), null);
  });

  test("ensureOwnRecipe legt einmal an, danach wird das vorhandene gefunden", async () => {
    const ctx = {
      foods,
      state: { recipes: [] },
      calls: 0,
      api: {
        createRecipe: async (r) => {
          ctx.calls += 1;
          const rec = { id: "neu" + ctx.calls, ...r };
          ctx.state.recipes.push(rec);
          return rec;
        },
      },
    };
    const first = await ensureOwnRecipe(starter, ctx);
    assert.equal(ctx.calls, 1);
    assert.equal(first.origin, "starter:speck-ei-pfanne");
    assert.equal(first.name, "Speck-Ei-Pfanne");
    const second = await ensureOwnRecipe(starter, ctx);
    assert.equal(ctx.calls, 1);
    assert.equal(second.id, first.id);
  });
});

test("slotForHour: Slot nach Tageszeit", () => {
  const expected = { 0: "fruehstueck", 6: "fruehstueck", 10: "fruehstueck", 11: "mittag", 14: "mittag", 15: "snack", 16: "snack", 17: "abend", 20: "abend", 21: "snack", 23: "snack" };
  for (const [hour, slot] of Object.entries(expected)) assert.equal(slotForHour(Number(hour)), slot, `${hour} Uhr`);
  assert.equal(slotForHour(NaN), "snack");
});
