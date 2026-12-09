// Lebensmitteltabelle public/data/foods.json: Form und Plausibilität laut CLAUDE.md ("Datenformen").
import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { checkPer100 } from "../public/js/core/macros.js";
import { findFood, normalize, parseLine, toGrams } from "../public/js/core/foodmatch.js";
import { CATEGORIES } from "../public/js/core/shopping.js";

const foods = JSON.parse(readFileSync(join(import.meta.dirname, "..", "public", "data", "foods.json"), "utf8"));

const UNIT_KEYS = ["stueck", "el", "tl", "scheibe", "becher", "tasse", "handvoll", "zehe", "dose", "bund", "prise", "ml"];
const MACRO_KEYS = ["kcal", "protein", "fat", "carbs", "fiber"];

describe("foods.json", () => {
  test("ist ein nicht leeres Array", () => {
    assert.ok(Array.isArray(foods));
    assert.ok(foods.length >= 100, `nur ${foods.length} Einträge`);
  });

  test("Ids: a-z, 0-9 und '-', eindeutig", () => {
    const seen = new Set();
    for (const f of foods) {
      assert.match(f.id, /^[a-z0-9-]+$/, f.id);
      assert.ok(!seen.has(f.id), `doppelt: ${f.id}`);
      seen.add(f.id);
    }
  });

  test("nur erlaubte Felder, Name und Aliasse sind Text", () => {
    for (const f of foods) {
      for (const k of Object.keys(f)) assert.ok(["id", "name", "aliases", "category", "per100", "units"].includes(k), `${f.id}: Feld ${k}`);
      assert.equal(typeof f.name, "string", f.id);
      assert.ok(f.name.trim().length > 0, f.id);
      assert.ok(Array.isArray(f.aliases), f.id);
      for (const a of f.aliases) assert.equal(typeof a, "string", f.id);
    }
  });

  test("Kategorie stammt aus CATEGORIES, jede Kategorie ist belegt", () => {
    const used = new Set();
    for (const f of foods) {
      assert.ok(CATEGORIES.includes(f.category), `${f.id}: ${f.category}`);
      used.add(f.category);
    }
    for (const c of CATEGORIES) assert.ok(used.has(c), `Kategorie ${c} ohne Lebensmittel`);
  });

  test("per100 vollständig und besteht checkPer100 ohne Korrektur", () => {
    for (const f of foods) {
      for (const k of MACRO_KEYS) assert.equal(typeof f.per100[k], "number", `${f.id}.${k}`);
      assert.deepEqual(Object.keys(f.per100).sort(), [...MACRO_KEYS].sort(), f.id);
      const r = checkPer100(f.per100);
      assert.ok(r.ok, `${f.id}: ${r.problems.join("; ")}`);
    }
  });

  test("Einheiten: nur bekannte Schlüssel, Gramm > 0", () => {
    for (const f of foods) {
      if (f.units === undefined) continue;
      for (const [k, v] of Object.entries(f.units)) {
        assert.ok(UNIT_KEYS.includes(k), `${f.id}: Einheit ${k}`);
        assert.ok(typeof v === "number" && v > 0, `${f.id}.${k} = ${v}`);
      }
    }
  });

  test("Namen und Aliasse sind nach normalize() eindeutig über alle Lebensmittel", () => {
    const owner = new Map();
    for (const f of foods) {
      for (const t of [f.name, ...f.aliases]) {
        const n = normalize(t);
        const prev = owner.get(n);
        assert.ok(prev === undefined || prev === f.id, `"${t}" gehört zu ${prev} und ${f.id}`);
        owner.set(n, f.id);
      }
    }
  });

  test("findFood findet jedes Lebensmittel über Name und jeden Alias", () => {
    for (const f of foods) {
      for (const t of [f.name, ...f.aliases]) {
        const hit = findFood(t, foods);
        assert.equal(hit?.id, f.id, `"${t}" → ${hit?.id ?? "null"}`);
      }
    }
  });

  test("Stück-Angaben lassen sich in Gramm umrechnen", () => {
    for (const f of foods) {
      if (!f.units?.stueck) continue;
      const parsed = parseLine(`2 ${f.name}`);
      assert.equal(toGrams(parsed, f), 2 * f.units.stueck, f.id);
    }
  });
});
