import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { composeMeal, subtractUsed, draftFromResult, cookable, MAX_PICKED } from "../public/js/core/fridge.js";
import { resolveStarter } from "../public/js/core/starter.js";

const raw = JSON.parse(readFileSync(new URL("../public/data/foods.json", import.meta.url), "utf8"));
const FOODS = Array.isArray(raw) ? raw : raw.foods;
const food = (id) => FOODS.find((f) => f.id === id);
const item = (id, grams) => {
  const f = food(id);
  assert.ok(f, `Lebensmittel ${id} fehlt in foods.json`);
  return { id: `i-${id}`, foodId: id, name: f.name, grams, per100: { ...f.per100 }, source: "db" };
};
const near = (a, b, pct) => Math.abs(a - b) <= b * pct;

const TARGET = { kcal: 600, protein: 45, fat: 20, carbs: 55 };

test("leerer Kühlschrank: Status empty, keine Zutaten", () => {
  const r = composeMeal([], TARGET, FOODS);
  assert.equal(r.status, "empty");
  assert.deepEqual(r.items, []);
  assert.match(r.message, /leer/);
});

test("erreichbares Ziel: handgerechnetes Beispiel liegt innerhalb von 10 %", () => {
  const fridge = [item("haehnchenbrust", 300), item("brokkoli", 400), item("butter", 100), item("ei", 360), item("reis-gekocht", 500)];
  const r = composeMeal(fridge, TARGET, FOODS, { style: "ausgewogen" });
  assert.equal(r.status, "ok");
  assert.ok(r.items.length <= MAX_PICKED);
  for (const k of ["protein", "fat", "carbs", "kcal"]) assert.ok(near(r.total[k], TARGET[k], 0.1), `${k}: ${r.total[k]} vs ${TARGET[k]}`);
  // Nachrechnen von Hand: Summe der Zutaten = Summe im Ergebnis
  let p = 0;
  for (const it of r.items) p += (food(it.foodId).per100.protein * it.grams) / 100;
  assert.ok(Math.abs(p - r.total.protein) < 0.6);
});

test("deterministisch: gleiche Eingabe, gleiches Ergebnis, unabhängig von der Reihenfolge", () => {
  const fridge = [item("haehnchenbrust", 300), item("brokkoli", 400), item("butter", 100), item("ei", 360), item("reis-gekocht", 500)];
  const a = composeMeal(fridge, TARGET, FOODS);
  const b = composeMeal(fridge, TARGET, FOODS);
  const c = composeMeal([...fridge].reverse(), TARGET, FOODS);
  assert.deepEqual(a, b);
  assert.deepEqual(a.items.map((i) => [i.id, i.grams]), c.items.map((i) => [i.id, i.grams]));
});

test("nie mehr als vorhanden, Schritte zu 5 g", () => {
  const fridge = [item("haehnchenbrust", 50), item("reis-gekocht", 70)];
  const r = composeMeal(fridge, { kcal: 900, protein: 100, fat: 20, carbs: 100 }, FOODS);
  for (const it of r.items) {
    const have = fridge.find((f) => f.id === it.id).grams;
    assert.ok(it.grams <= have);
    assert.equal(it.grams % 5, 0);
  }
});

test("ein einziges Lebensmittel: nimmt, so viel das Ziel braucht", () => {
  // 200 g Hähnchenbrust: 46 g Eiweiß, 2,4 g Fett, 212 kcal. Das kommt dem Ziel am nächsten.
  const r = composeMeal([item("haehnchenbrust", 500)], { kcal: 210, protein: 45, fat: 3, carbs: 0 }, FOODS);
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].grams, 200);
  assert.ok(near(r.total.protein, 45, 0.05));
});

test("unerreichbares Ziel: sagt ehrlich, was fehlt, und schlägt etwas zum Kaufen vor", () => {
  const r = composeMeal([item("haehnchenbrust", 100)], { kcal: 700, protein: 80, fat: 30, carbs: 20 }, FOODS, { style: "ausgewogen" });
  assert.equal(r.status, "close");
  assert.equal(r.ok, false);
  // Lücken: Kohlenhydrate 20 g (100 %), Fett 29 g (96 %), Eiweiß 57 g (71 %): die zwei größten zuerst.
  assert.equal(r.message, "Es fehlen noch ca. 20 g Kohlenhydrate und 29 g Fett.");
  assert.equal(r.fillers[0].primary, "carbs");
  assert.ok(r.fillers.length > 0);
  assert.equal(r.items[0].grams, 100);
});

test("Stückware wird in ganzen Stücken genommen", () => {
  const r = composeMeal([item("ei", 600)], { kcal: 170, protein: 15, fat: 12, carbs: 1 }, FOODS);
  assert.equal(r.items.length, 1);
  const it = r.items[0];
  assert.equal(it.grams % 60, 0);
  assert.equal(it.pieces, it.grams / 60);
  assert.equal(it.pieces, 2);
});

test("Gewürze und Getränke sind keine Hauptzutat", () => {
  const spice = FOODS.find((f) => f.category === "gewuerze-sonstiges" && f.per100.kcal > 0);
  const drink = FOODS.find((f) => f.category === "getraenke" && f.per100.kcal > 0);
  const fridge = [item(spice.id, 500), item(drink.id, 500)];
  const r = composeMeal(fridge, TARGET, FOODS);
  assert.equal(r.status, "unusable");
  assert.deepEqual(r.items, []);
});

test("Stil keto: Zutaten über 10 g Kohlenhydrate je 100 g bleiben draußen", () => {
  const fridge = [item("reis-gekocht", 500), item("haehnchenbrust", 300), item("butter", 100)];
  const r = composeMeal(fridge, { kcal: 500, protein: 40, fat: 30, carbs: 30 }, FOODS, { style: "keto" });
  assert.ok(r.items.length > 0);
  assert.ok(r.items.every((i) => i.foodId !== "reis-gekocht"));
});

test("Stil carnivore: nur Fleisch, Fisch, Eier, Milch, Fette", () => {
  const fridge = [item("brokkoli", 400), item("haehnchenbrust", 300), item("ei", 360), item("avocado", 300)];
  const r = composeMeal(fridge, { kcal: 500, protein: 50, fat: 25, carbs: 0 }, FOODS, { style: "carnivore" });
  assert.ok(r.items.length > 0);
  for (const it of r.items) assert.ok(["fleisch", "fisch", "eier-milch", "fette-oele"].includes(food(it.foodId).category), it.name);
});

test("höchstens 6 Zutaten, auch bei vielen im Kühlschrank", () => {
  const ids = ["haehnchenbrust", "brokkoli", "butter", "ei", "reis-gekocht", "lachs", "magerquark", "avocado", "haferflocken", "olivenoel"];
  const r = composeMeal(ids.map((id) => item(id, 500)), { kcal: 1200, protein: 90, fat: 50, carbs: 120 }, FOODS);
  assert.ok(r.items.length <= MAX_PICKED);
});

test("eigene Zutaten ohne Lebensmittel-ID funktionieren (Stil ausgewogen), bei carnivore nicht", () => {
  const own = { id: "own1", foodId: null, name: "Mein Skyr", grams: 500, per100: { kcal: 63, protein: 11, fat: 0.2, carbs: 4, fiber: 0 }, source: "manual" };
  const a = composeMeal([own], { kcal: 150, protein: 25, fat: 0, carbs: 10 }, FOODS, { style: "ausgewogen" });
  assert.equal(a.items.length, 1);
  const b = composeMeal([own], { kcal: 150, protein: 25, fat: 0, carbs: 10 }, FOODS, { style: "carnivore" });
  assert.equal(b.status, "unusable");
});

test("Ziel 0: es wird nichts genommen", () => {
  const r = composeMeal([item("ei", 600)], { kcal: 0, protein: 0, fat: 0, carbs: 0 }, FOODS);
  assert.deepEqual(r.items, []);
});

test("subtractUsed: zieht ab, entfernt bei null, lässt Rest unberührt", () => {
  const fridge = [item("ei", 360), item("butter", 100), item("brokkoli", 135)];
  const next = subtractUsed(fridge, [{ id: "i-ei", grams: 120 }, { id: "i-butter", grams: 100 }, { id: "i-brokkoli", grams: 200 }]);
  assert.deepEqual(next.map((i) => [i.id, i.grams]), [["i-ei", 240]]);
  assert.equal(fridge.length, 3);
  assert.equal(fridge[0].grams, 360);
});

test("draftFromResult hat die Form des Rechner-Entwurfs", () => {
  const r = composeMeal([item("ei", 600)], { kcal: 170, protein: 15, fat: 12, carbs: 1 }, FOODS);
  const d = draftFromResult(r);
  assert.equal(d.recipeId, null);
  assert.equal(d.portions, 1);
  assert.equal(d.ingredients[0].grams, 120);
  assert.equal(d.ingredients[0].source, "db");
  assert.equal(typeof d.ingredients[0].per100.kcal, "number");
});

test("cookable: vollständig, mit einer fehlenden Zutat, mit zu vielen fehlenden", () => {
  const resolve = (s) => ({ recipe: s });
  const starters = [
    { id: "a", name: "Omelett", ingredients: [{ foodId: "ei", name: "Ei", grams: 180 }, { foodId: "butter", name: "Butter", grams: 10 }] },
    { id: "b", name: "Hähnchenpfanne", ingredients: [{ foodId: "haehnchenbrust", name: "Hähnchenbrust", grams: 200 }, { foodId: "brokkoli", name: "Brokkoli", grams: 200 }] },
    { id: "c", name: "Fischreis", ingredients: [{ foodId: "lachs", name: "Lachs", grams: 150 }, { foodId: "reis-roh", name: "Reis", grams: 80 }] },
  ];
  const fridge = [item("ei", 360), item("butter", 100), item("haehnchenbrust", 250)];
  const out = cookable(starters, fridge, resolve);
  assert.deepEqual(out.map((o) => [o.starter.id, o.missing.map((m) => m.name)]), [["a", []], ["b", ["Brokkoli"]]]);
  assert.equal(out[1].missing[0].grams, 200);
  // Menge reicht nicht: Ei knapp
  const knapp = cookable(starters, [item("ei", 120), item("butter", 100)], resolve);
  assert.deepEqual(knapp.map((o) => [o.starter.id, o.missing.map((m) => m.name)]), [["a", ["Ei"]]]);
});

test("cookable mit echten Starter-Rezepten: passt zu resolveStarter", () => {
  const starters = JSON.parse(readFileSync(new URL("../public/data/recipes.json", import.meta.url), "utf8"));
  // Kühlschrank mit allem, was irgendein Rezept braucht, reichlich: alle Rezepte kochbar.
  const all = new Map();
  for (const s of starters) for (const i of s.ingredients) all.set(i.foodId, Math.max(all.get(i.foodId) || 0, i.grams * 3));
  const fridge = [...all].map(([id, g]) => item(id, Math.min(g, 20000)));
  const out = cookable(starters, fridge, (s) => resolveStarter(s, FOODS));
  assert.equal(out.length, starters.length);
  assert.ok(out.every((o) => o.missing.length === 0));
});

test("nur Eiweiß fehlt: ein Satz mit der Menge, Vorschlag ist eiweißreich", () => {
  const r = composeMeal([item("haehnchenbrust", 100)], { kcal: 160, protein: 35, fat: 1.2, carbs: 0 }, FOODS, { style: "ausgewogen" });
  assert.equal(r.message, "Es fehlen noch ca. 12 g Eiweiß.");
  assert.equal(r.fillers[0].primary, "protein");
});

test("Stil keto: größte Lücke Kohlenhydrate hat keinen Vorschlag, dann kommt die nächste Lücke dran", () => {
  const r = composeMeal([item("ei", 120)], { kcal: 700, protein: 60, fat: 20, carbs: 30 }, FOODS, { style: "keto" });
  assert.ok(r.gaps.some((g) => g.key === "carbs" && g.short));
  assert.ok(r.fillers.length > 0);
  assert.notEqual(r.fillers[0].primary, "carbs");
});

test("zu viel Eiweiß ist keine Lücke", () => {
  const r = composeMeal([item("haehnchenbrust", 300)], { kcal: 106, protein: 10, fat: 1, carbs: 0 }, FOODS);
  assert.ok(r.gaps.every((g) => g.key !== "protein"));
});
