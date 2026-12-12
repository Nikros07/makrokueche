// Ergänzende Store-Tests: beschädigte Formen im Speicher, doppelte IDs im Import.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../public/js/store.js';

const STATE_KEY = 'makrokueche.state.v1';

function fakeStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    _map: m,
  };
}

const PER100 = { kcal: 740, protein: 0.7, fat: 82, carbs: 0.6, fiber: 0 };
const INGREDIENT = { name: 'Butter', grams: 20, foodId: 'butter', per100: PER100, source: 'db', note: '' };
const MACROS = { kcal: 100, protein: 5, fat: 5, carbs: 5, fiber: 1 };

test('beschädigte Teile im Speicher (null-Einträge, falsche Typen) werfen keine TypeError', () => {
  const st = fakeStorage({
    [STATE_KEY]: JSON.stringify({
      weights: [null, { date: '2026-01-02', kg: 70 }, 5],
      recipes: [null, 'x', { id: 'r1', name: 'Alt', portions: 1, ingredients: [INGREDIENT] }],
      shopping: { selections: null, manual: 5, checked: [] },
      diary: { '2026-01-01': 'kaputt', '2026-01-03': [null, { id: 'd1', slot: 'mittag', name: 'A', macros: MACROS, createdAt: '2026-01-03T10:00:00Z' }] },
      plan: { '2026-01-01': null, '2026-01-02': { mittag: { recipeId: 'r1', portions: 1 } } },
    }),
  });
  const s = createStore(st);
  const g = s.getState();
  assert.deepEqual(g.weights, [{ date: '2026-01-02', kg: 70 }]);
  assert.deepEqual(g.recipes.map((r) => r.id), ['r1']);
  assert.deepEqual(g.shopping, { selections: [], manual: [], checked: {} });
  assert.deepEqual(Object.keys(g.diary), ['2026-01-03']);
  assert.equal(g.diary['2026-01-03'].length, 1);
  assert.deepEqual(Object.keys(g.plan), ['2026-01-02']);
  // Schreibende Aufrufe funktionieren wieder.
  assert.equal(s.setWeight('2026-01-01', 71).length, 2);
  assert.deepEqual(s.deleteRecipe('r1'), { ok: true });
  assert.equal(s.addDiaryEntry('2026-01-01', { slot: 'abend', name: 'B', macros: MACROS }).length, 1);
  assert.deepEqual(s.getState().plan, {});
});

test('Import: doppelte Rezept-IDs bekommen eine neue ID, Reihenfolge bleibt', () => {
  const s = createStore(fakeStorage());
  const r = (id, name) => ({ id, name, portions: 1, ingredients: [INGREDIENT], createdAt: '2026-01-01T00:00:00Z' });
  const out = s.importData({ app: 'makrokueche', version: 2, state: { profile: null, weights: [], recipes: [r('a', 'Eins'), r('a', 'Zwei'), r('b', 'Drei')] } });
  assert.deepEqual(out.recipes.map((x) => x.name), ['Eins', 'Zwei', 'Drei']);
  assert.equal(out.recipes[0].id, 'a');
  assert.notEqual(out.recipes[1].id, 'a');
  assert.equal(out.recipes[2].id, 'b');
  assert.equal(new Set(out.recipes.map((x) => x.id)).size, 3);
});
