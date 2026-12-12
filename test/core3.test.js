// Ergänzende Grenzfälle der Kernlogik: Datumsgrenzen, leere Rezepte, Portionen 0.
import { test, describe } from "node:test";
import assert from "node:assert/strict";

import { isValidISODate, shiftDate, weekDates, entryFromRecipe, dayTotals } from "../public/js/core/diary.js";
import { planDayTotals, planSelections } from "../public/js/core/plan.js";
import { buildShoppingList } from "../public/js/core/shopping.js";
import { sumMacros, perPortion } from "../public/js/core/macros.js";

const per = (kcal, protein, fat, carbs, fiber) => ({ kcal, protein, fat, carbs, fiber });
const ING = { name: "Hack", grams: 200, foodId: "rinderhack", per100: per(250, 20, 19, 0, 0), source: "db" };

describe("Datumsgrenzen", () => {
  test("isValidISODate: echte Kalendertage, Schaltjahre, falsche Formen", () => {
    assert.equal(isValidISODate("2026-12-12"), true);
    assert.equal(isValidISODate("2028-02-29"), true);
    assert.equal(isValidISODate("2026-02-29"), false);
    assert.equal(isValidISODate("2026-02-31"), false);
    assert.equal(isValidISODate("2026-13-01"), false);
    assert.equal(isValidISODate("2026-00-10"), false);
    assert.equal(isValidISODate("2026-1-1"), false);
    assert.equal(isValidISODate(""), false);
    assert.equal(isValidISODate(null), false);
    assert.equal(isValidISODate(undefined), false);
    assert.equal(isValidISODate(20261212), false);
  });

  test("shiftDate über Schalttag und Jahreswechsel rückwärts", () => {
    assert.equal(shiftDate("2028-03-01", -1), "2028-02-29");
    assert.equal(shiftDate("2027-03-01", -1), "2027-02-28");
    assert.equal(shiftDate("2027-01-01", -1), "2026-12-31");
    assert.equal(shiftDate("2026-03-29", 1), "2026-03-30"); // Zeitumstellung stört nicht
  });

  test("weekDates über den Jahreswechsel beginnt am Montag", () => {
    const w = weekDates("2027-01-01"); // Freitag
    assert.equal(w[0], "2026-12-28");
    assert.equal(w[6], "2027-01-03");
    assert.equal(w.length, 7);
  });
});

describe("leere Rezepte und Portionen 0", () => {
  test("Rezept ohne Zutaten ergibt Nullen, keine NaN", () => {
    const r = { id: "r", name: "Leer", portions: 2, ingredients: [] };
    const e = entryFromRecipe(r, 1, "mittag");
    assert.deepEqual(e.macros, per(0, 0, 0, 0, 0));
    assert.deepEqual(planDayTotals({ mittag: { recipeId: "r", portions: 2 } }, [r]), per(0, 0, 0, 0, 0));
    assert.deepEqual(buildShoppingList([r], [{ recipeId: "r", portions: 2 }], []), []);
  });

  test("Rezept-Portionen 0 oder fehlend werden wie 1 behandelt (kein Teilen durch 0)", () => {
    for (const portions of [0, undefined, -3, "x"]) {
      const r = { id: "r", name: "Hack pur", portions, ingredients: [ING] };
      const e = entryFromRecipe(r, 1, "abend");
      assert.equal(e.macros.kcal, 500, String(portions));
      const list = buildShoppingList([r], [{ recipeId: "r", portions: 1 }], []);
      assert.equal(list[0].grams, 200, String(portions));
    }
  });

  test("gegessene Portionen 0 oder ungültig ergeben 0, nicht NaN", () => {
    const r = { id: "r", name: "Hack", portions: 1, ingredients: [ING] };
    assert.equal(entryFromRecipe(r, 0, "abend").macros.kcal, 0);
    assert.equal(entryFromRecipe(r, "abc", "abend").macros.kcal, 0);
    assert.equal(planDayTotals({ abend: { recipeId: "r", portions: null } }, [r]).kcal, 0);
  });

  test("planSelections ignoriert Tage ohne Plan und Einträge ohne recipeId", () => {
    const plan = { "2026-01-01": { mittag: { portions: 1 }, abend: { recipeId: "a", portions: 1.5 } } };
    assert.deepEqual(planSelections(plan, ["2026-01-01", "2026-01-02"]), [{ recipeId: "a", portions: 1.5 }]);
    assert.deepEqual(planSelections(null, ["2026-01-01"]), []);
    assert.deepEqual(planSelections(plan, null), []);
  });

  test("dayTotals: Einträge ohne macros oder mit Text-Zahlen", () => {
    assert.deepEqual(dayTotals([null, {}, { macros: { kcal: "12,5", protein: 1 } }]), per(12.5, 1, 0, 0, 0));
  });

  test("perPortion: Bruchteile unter 1 werden wie 1 behandelt", () => {
    assert.equal(perPortion(sumMacros([ING]), 0.5).kcal, 500);
  });
});
