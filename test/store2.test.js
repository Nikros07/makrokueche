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

// ---------- Kühlschrank-Vorrat ----------

test('Vorrat: Standard, speichern, Doppelte zusammenfassen, Kopie zurück', () => {
  const st = fakeStorage();
  const s = createStore(st);
  assert.deepEqual(s.getState().pantry, { items: [], basics: true });
  const saved = s.savePantry({
    items: [{ foodId: 'ei', name: 'Ei' }, { foodId: 'ei', name: 'Eier' }, { name: '  Grüne Soße ' }, { foodId: null, name: 'grüne soße' }],
    basics: false,
  });
  assert.deepEqual(saved, { items: [{ foodId: 'ei', name: 'Ei' }, { foodId: null, name: 'Grüne Soße' }], basics: false });
  assert.deepEqual(JSON.parse(st.getItem(STATE_KEY)).pantry, saved);
  saved.items.length = 0;
  assert.equal(s.getState().pantry.items.length, 2);
  assert.equal(s.savePantry({ items: [] }).basics, true);
});

test('Vorrat: ungültige Eingaben werfen deutsche Fehler und ändern nichts', () => {
  const s = createStore(fakeStorage());
  s.savePantry({ items: [{ foodId: 'ei', name: 'Ei' }], basics: true });
  const cases = [
    [null, /Vorrat fehlt/],
    [{ items: 'Ei' }, /höchstens 300/],
    [{ items: Array.from({ length: 301 }, (_, i) => ({ name: `D${i}` })) }, /höchstens 300/],
    [{ items: [null] }, /Eintrag im Vorrat ist ungültig/],
    [{ items: [{ name: '' }] }, /1 bis 80 Zeichen/],
    [{ items: [{ name: 'x'.repeat(81) }] }, /1 bis 80 Zeichen/],
    [{ items: [{ name: 'Ei', foodId: 5 }] }, /Lebensmittel-ID/],
    [{ items: [{ name: 'Ei', foodId: '' }] }, /Lebensmittel-ID/],
    [{ items: [], basics: 'ja' }, /Basisvorräten/],
  ];
  for (const [input, re] of cases) assert.throws(() => s.savePantry(input), re, JSON.stringify(input)?.slice(0, 60));
  assert.deepEqual(s.getState().pantry, { items: [{ foodId: 'ei', name: 'Ei' }], basics: true });
});

test('Vorrat im Speicher: kaputte Einträge werden aussortiert, Rest bleibt', () => {
  const st = fakeStorage({ [STATE_KEY]: JSON.stringify({ pantry: { items: [{ foodId: 'ei', name: 'Ei' }, null, { name: '' }, { name: 'Pilz' }], basics: 'kaputt' } }) });
  assert.deepEqual(createStore(st).getState().pantry, { items: [{ foodId: 'ei', name: 'Ei' }, { foodId: null, name: 'Pilz' }], basics: true });
  const st2 = fakeStorage({ [STATE_KEY]: JSON.stringify({ pantry: 'nichts' }) });
  assert.deepEqual(createStore(st2).getState().pantry, { items: [], basics: true });
});

test('Vorrat in Export und Import; ältere Sicherungen ohne Vorrat; ungültiger Vorrat ändert nichts', () => {
  const a = createStore(fakeStorage());
  a.savePantry({ items: [{ foodId: 'brokkoli', name: 'Brokkoli' }], basics: false });
  const ex = JSON.parse(JSON.stringify(a.exportData()));
  assert.equal(ex.version, 3);
  assert.deepEqual(ex.state.pantry, { items: [{ foodId: 'brokkoli', name: 'Brokkoli' }], basics: false });
  const b = createStore(fakeStorage());
  assert.deepEqual(b.importData(ex).pantry, ex.state.pantry);
  const old = { app: 'makrokueche', version: 2, state: { profile: null, weights: [], recipes: [] } };
  assert.deepEqual(b.importData(old).pantry, { items: [], basics: true });
  b.savePantry({ items: [{ name: 'Pilz' }] });
  const before = b.getState();
  assert.throws(() => b.importData({ ...ex, state: { ...ex.state, pantry: { items: [{ name: '' }] } } }), /Vorrat/);
  assert.deepEqual(b.getState(), before);
});
