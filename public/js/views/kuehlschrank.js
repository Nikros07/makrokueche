// Kühlschrank: eintragen, was da ist, und berechnen, wie viel davon eine Mahlzeit ergibt, die das Makro-Ziel trifft.
import { h, fill, fmt, field, emptyState, confirmDialog, radar, segmented, icon } from '../ui.js';
import { searchFoods } from '../core/foodmatch.js';
import { radarValues } from '../core/radar.js';
import { remaining } from '../core/suggest.js';
import { dayTotals, entryFromDraft } from '../core/diary.js';
import { resolveStarter } from '../core/starter.js';
import {
  composeMeal, subtractUsed, draftFromResult, cookable, MAX_FRIDGE_ITEMS, MAX_FRIDGE_GRAMS,
} from '../core/fridge.js';

const DRAFT_KEY = 'makrokueche.draft';
const MAX_SHOPPING_MANUAL = 200;
const KEYS = ['kcal', 'protein', 'fat', 'carbs', 'fiber'];

// Gemerkt, solange die Seite offen ist (kein Speicher nötig).
let lastMode = 'meal';

function defaultSlot(date = new Date()) {
  const hr = date.getHours();
  return hr < 11 ? 'fruehstueck' : hr < 16 ? 'mittag' : 'abend';
}

function copyPer100(p) {
  const out = {};
  for (const k of KEYS) {
    const n = Number(p && p[k]);
    out[k] = Number.isFinite(n) ? n : 0;
  }
  return out;
}

function parseNum(v) {
  const s = String(v ?? '').trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const validGrams = (g) => Number.isFinite(g) && g >= 1 && g <= MAX_FRIDGE_GRAMS;

function amountText(it) {
  return it.pieces
    ? `${fmt(it.pieces)} Stück ${it.name} · ${fmt(it.grams)} g`
    : `${fmt(it.grams)} g ${it.name}`;
}

export async function render(root, ctx) {
  if (!document.querySelector('link[href="css/views/kuehlschrank.css"]')) {
    document.head.appendChild(h('link', { rel: 'stylesheet', href: 'css/views/kuehlschrank.css' }));
  }
  const foods = Array.isArray(ctx.foods) ? ctx.foods : [];
  let fridge = Array.isArray(ctx.state && ctx.state.fridge) ? structuredClone(ctx.state.fridge) : [];
  let mode = lastMode;
  let current = null; // letztes Ergebnis { result, mode }

  async function save() {
    try {
      const saved = await ctx.api.setFridge(fridge);
      fridge = saved;
      ctx.state.fridge = structuredClone(saved);
      return true;
    } catch (err) {
      ctx.toast(err.message, 'error');
      return false;
    }
  }

  function changed() {
    current = null;
    fill(resultBox, null);
    renderList();
    renderCook();
  }

  // Zutat hinzufügen oder, wenn es sie schon gibt, die Menge erhöhen.
  async function addItem(entry) {
    const same = entry.foodId ? fridge.find((x) => x.foodId === entry.foodId) : null;
    if (same) {
      same.grams = Math.min(MAX_FRIDGE_GRAMS, same.grams + entry.grams);
    } else {
      if (fridge.length >= MAX_FRIDGE_ITEMS) {
        ctx.toast(`Im Kühlschrank ist Platz für ${MAX_FRIDGE_ITEMS} Einträge.`, 'warn');
        return false;
      }
      fridge.push({
        id: crypto.randomUUID(), foodId: entry.foodId ?? null, name: entry.name, grams: entry.grams,
        per100: copyPer100(entry.per100), source: entry.source || 'db',
      });
    }
    return true;
  }

  // ---------- Eintragen: Suche ----------
  const listId = `ks-sug-${Math.random().toString(36).slice(2, 8)}`;
  const searchIn = h('input', {
    class: 'input', type: 'text', autocomplete: 'off', role: 'combobox', 'aria-autocomplete': 'list',
    'aria-expanded': 'false', 'aria-controls': listId, placeholder: 'z. B. Hähnchenbrust',
    oninput: onSearchInput, onkeydown: onSearchKey, onblur: () => closeSuggest(),
  });
  const sugList = h('ul', {
    class: 'ks-suggest', id: listId, role: 'listbox', 'aria-label': 'Vorschläge', hidden: true,
    onmousedown: (ev) => ev.preventDefault(),
  });
  const gramsIn = h('input', { class: 'input', type: 'number', inputmode: 'decimal', min: 1, max: MAX_FRIDGE_GRAMS, step: 'any', value: 100 });
  let chosen = null;
  let suggestions = [];
  let active = -1;

  function closeSuggest() {
    sugList.hidden = true;
    searchIn.setAttribute('aria-expanded', 'false');
    searchIn.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function setActive(i) {
    active = i;
    [...sugList.children].forEach((li, idx) => li.setAttribute('aria-selected', String(idx === i)));
    if (i >= 0 && sugList.children[i]) {
      searchIn.setAttribute('aria-activedescendant', sugList.children[i].id);
      sugList.children[i].scrollIntoView({ block: 'nearest' });
    } else {
      searchIn.removeAttribute('aria-activedescendant');
    }
  }

  function choose(food) {
    chosen = food;
    searchIn.value = food.name;
    const st = food.units && Number(food.units.stueck);
    gramsIn.value = st > 0 && st <= 100 ? st : 100;
    closeSuggest();
    gramsIn.focus();
    gramsIn.select();
  }

  function onSearchInput() {
    chosen = null;
    const q = searchIn.value.trim();
    if (q.length < 2) { suggestions = []; closeSuggest(); return; }
    suggestions = searchFoods(q, foods, 8);
    if (!suggestions.length) { closeSuggest(); return; }
    fill(sugList, ...suggestions.map((f, i) => h('li', {
      id: `${listId}-${i}`, role: 'option', 'aria-selected': 'false',
      onmousedown: (ev) => { ev.preventDefault(); choose(f); },
    }, h('span', null, f.name), h('small', null, `${fmt(f.per100.kcal)} kcal je 100 g`))));
    sugList.hidden = false;
    searchIn.setAttribute('aria-expanded', 'true');
    setActive(-1);
  }

  function onSearchKey(ev) {
    const open = !sugList.hidden && suggestions.length > 0;
    if (ev.key === 'ArrowDown' && open) {
      ev.preventDefault();
      setActive((active + 1) % suggestions.length);
    } else if (ev.key === 'ArrowUp' && open) {
      ev.preventDefault();
      setActive(active <= 0 ? suggestions.length - 1 : active - 1);
    } else if (ev.key === 'Enter') {
      ev.preventDefault();
      if (open) choose(suggestions[active >= 0 ? active : 0]);
      else addFromSearch();
    } else if (ev.key === 'Escape' && open) {
      ev.preventDefault();
      closeSuggest();
    }
  }

  gramsIn.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); addFromSearch(); }
  });

  async function addFromSearch() {
    if (!chosen) {
      // Genau ein Treffer? Dann den nehmen, sonst freundlich nachfragen.
      const q = searchIn.value.trim();
      const hits = q.length >= 2 ? searchFoods(q, foods, 2) : [];
      if (hits.length === 1) chosen = hits[0];
      else {
        ctx.toast('Bitte eine Zutat aus den Vorschlägen wählen.', 'warn');
        searchIn.focus();
        return;
      }
    }
    const grams = parseNum(gramsIn.value);
    if (!validGrams(grams)) {
      ctx.toast(`Gramm zwischen 1 und ${fmt(MAX_FRIDGE_GRAMS)} angeben.`, 'warn');
      gramsIn.focus();
      return;
    }
    const ok = await addItem({ foodId: chosen.id, name: chosen.name, grams, per100: chosen.per100, source: 'db' });
    if (ok && (await save())) {
      chosen = null;
      searchIn.value = '';
      gramsIn.value = 100;
      changed();
    }
    searchIn.focus();
  }

  // ---------- Eintragen: Freitext ----------
  const textIn = h('input', {
    class: 'input', type: 'text', autocomplete: 'off', placeholder: '200 g Hähnchen, 2 Eier, Brokkoli',
    onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); recognize(); } },
  });
  const recognizeBtn = h('button', { class: 'btn', type: 'button', onclick: recognize }, 'Erkennen');
  const parseInfo = h('div', { 'aria-live': 'polite' });

  async function recognize() {
    const text = textIn.value.trim();
    if (!text || recognizeBtn.disabled) return;
    recognizeBtn.disabled = true;
    recognizeBtn.textContent = 'Erkenne …';
    try {
      const res = await ctx.api.parseIngredients(text);
      const found = Array.isArray(res && res.ingredients) ? res.ingredients : [];
      let added = 0;
      for (const ing of found) {
        if (await addItem(ing)) added += 1;
      }
      if (added && (await save())) {
        textIn.value = '';
        changed();
      }
      const warnings = Array.isArray(res && res.warnings) ? res.warnings : [];
      fill(parseInfo,
        found.length === 0 ? h('div', { class: 'hint' }, 'Nichts erkannt. Tipp: Menge und Name, zum Beispiel „200 g Hähnchen“.') : null,
        warnings.length ? h('div', { class: 'hint hint-warn' }, h('ul', null, ...warnings.map((w) => h('li', null, w)))) : null);
    } catch (err) {
      ctx.toast(err.message, 'error');
    } finally {
      recognizeBtn.disabled = false;
      recognizeBtn.textContent = 'Erkennen';
    }
  }

  // ---------- Liste ----------
  const listBox = h('div');

  function renderList() {
    if (!fridge.length) {
      fill(listBox, emptyState('Noch nichts im Kühlschrank', 'Tipp: tippe oben eine Zutat ein.'));
      return;
    }
    const rows = fridge.map((it) => {
      const gIn = h('input', {
        class: 'input', type: 'number', inputmode: 'decimal', min: 1, max: MAX_FRIDGE_GRAMS, step: 'any',
        value: it.grams, 'aria-label': `Gramm für ${it.name}`,
        oninput: () => gIn.setAttribute('aria-invalid', validGrams(parseNum(gIn.value)) ? 'false' : 'true'),
        onchange: async () => {
          const g = parseNum(gIn.value);
          if (!validGrams(g)) {
            ctx.toast(`Gramm zwischen 1 und ${fmt(MAX_FRIDGE_GRAMS)} angeben.`, 'warn');
            gIn.value = it.grams;
            gIn.setAttribute('aria-invalid', 'false');
            return;
          }
          if (g === it.grams) return;
          it.grams = g;
          if (await save()) { current = null; fill(resultBox, null); renderCook(); }
        },
        onkeydown: (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); gIn.blur(); } },
      });
      return h('li', { class: 'ks-item' },
        h('span', { class: 'ks-name' }, it.name),
        h('span', { class: 'ks-grams' }, gIn, h('span', { class: 'muted' }, 'g')),
        h('button', {
          class: 'btn btn-ghost btn-icon', type: 'button', 'aria-label': `${it.name} entfernen`,
          onclick: async () => {
            fridge = fridge.filter((x) => x !== it);
            if (await save()) changed();
          },
        }, icon('trash', 20)));
    });
    fill(listBox,
      h('ul', { class: 'ks-list' }, ...rows),
      h('div', { class: 'row between' },
        h('span', { class: 'muted' }, `${fmt(fridge.length)} ${fridge.length === 1 ? 'Eintrag' : 'Einträge'}`),
        h('button', { class: 'btn btn-ghost btn-small', type: 'button', onclick: clearAll }, 'Alles leeren')));
  }

  async function clearAll() {
    if (!fridge.length) return;
    if (!(await confirmDialog('Den ganzen Kühlschrank leeren?', 'Leeren'))) return;
    fridge = [];
    if (await save()) changed();
  }

  // ---------- Zusammenstellen ----------
  const resultBox = h('div', { class: 'stack', 'aria-live': 'polite' });
  const goalSeg = segmented(
    [{ value: 'meal', label: 'Pro Mahlzeit' }, { value: 'rest', label: 'Rest des Tages' }],
    mode,
    (v) => { mode = v; lastMode = v; current = null; fill(resultBox, null); },
    { label: 'Ziel' },
  );
  const composeBtn = h('button', { class: 'btn btn-primary btn-block ks-main', type: 'button', onclick: compose }, 'Mahlzeit zusammenstellen');

  function targetFor(which) {
    const t = ctx.targets;
    if (!t) return null;
    if (which === 'meal') return { kcal: t.perMeal.kcal, protein: t.perMeal.protein, fat: t.perMeal.fat, carbs: t.perMeal.carbs };
    const eaten = dayTotals((ctx.state.diary && ctx.state.diary[ctx.today]) || []);
    const rest = remaining({ kcal: t.kcal, protein: t.protein, fat: t.fat, carbs: t.carbs }, eaten);
    return { kcal: rest.kcal, protein: rest.protein, fat: rest.fat, carbs: rest.carbs };
  }

  function compose() {
    if (!fridge.length) {
      ctx.toast('Der Kühlschrank ist leer. Trage zuerst etwas ein.', 'warn');
      searchIn.focus();
      return;
    }
    const target = targetFor(mode);
    if (!target) return;
    if (mode === 'rest' && target.kcal < 50) {
      current = null;
      fill(resultBox, h('div', { class: 'hint' }, 'Dein Tagesziel ist für heute schon erreicht. Es bleibt nichts mehr übrig.'));
      return;
    }
    const result = composeMeal(fridge, target, foods, { style: ctx.targets.style || (ctx.state.profile && ctx.state.profile.style) });
    current = { result, mode };
    showResult();
  }

  function showResult() {
    const { result } = current;
    if (!result.items.length) {
      fill(resultBox, h('div', { class: 'hint hint-warn' }, result.message));
      return;
    }
    const t = result.target;
    const label = current.mode === 'meal' ? 'Ziel: pro Mahlzeit' : 'Ziel: Rest des Tages';
    const row = (name, val, tgt, unit) => h('tr', null,
      h('th', { scope: 'row' }, name), h('td', { class: 'num' }, `${fmt(val)} ${unit}`), h('td', { class: 'num' }, `${fmt(tgt)} ${unit}`));
    const fillers = (result.fillers || []).map((s) => h('div', { class: 'row between ks-filler' },
      h('span', null, `${fmt(s.grams)} g ${s.food.name} · ${s.reason}`),
      h('button', {
        class: 'btn btn-ghost btn-small', type: 'button',
        onclick: (ev) => addToShopping(`${s.food.name}, ca. ${fmt(s.grams)} g`, ev.currentTarget),
      }, 'Auf die Einkaufsliste')));
    fill(resultBox,
      h('section', { class: 'card card-lux hero stack', 'aria-label': 'Ergebnis' },
        h('h2', { class: 'card-title' }, 'Nimm'),
        h('ul', { class: 'ks-take' }, ...result.items.map((it) => h('li', null, amountText(it)))),
        radar(radarValues(result.total, { ...t }), { size: 320, title: 'Makro-Profil der Mahlzeit' }),
        h('table', { class: 'table ks-table' },
          h('caption', { class: 'muted' }, label),
          h('thead', null, h('tr', null, h('th', null, ''), h('th', { class: 'num' }, 'Summe'), h('th', { class: 'num' }, 'Ziel'))),
          h('tbody', null,
            row('Energie', result.total.kcal, t.kcal, 'kcal'),
            row('Eiweiß', result.total.protein, t.protein, 'g'),
            row('Fett', result.total.fat, t.fat, 'g'),
            row('Kohlenhydrate', result.total.carbs, t.carbs, 'g'))),
        h('div', { class: ['hint', !result.ok && 'hint-warn'] }, result.message),
        fillers.length ? h('div', { class: 'stack' }, h('strong', null, 'Zum Auffüllen kaufen'), ...fillers) : null,
        h('div', { class: 'stack' },
          h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: (ev) => eaten(ev.currentTarget) }, icon('check', 18), ' Gegessen'),
          h('button', { class: 'btn btn-ghost btn-block', type: 'button', onclick: openInCalculator }, 'Im Rechner öffnen'))));
  }

  async function eaten(btn) {
    if (!current || btn.disabled) return;
    btn.disabled = true;
    const { result } = current;
    try {
      const entry = entryFromDraft(draftFromResult(result), 1, defaultSlot());
      await ctx.api.addDiaryEntry(ctx.today, entry);
      fridge = subtractUsed(fridge, result.items.map((i) => ({ id: i.id, grams: i.grams })));
      const saved = await ctx.api.setFridge(fridge);
      fridge = saved;
      ctx.toast('Im Tagebuch eingetragen, aus dem Kühlschrank abgezogen.', 'ok');
      await ctx.refresh();
    } catch (err) {
      ctx.toast(err.message, 'error');
      btn.disabled = false;
    }
  }

  function openInCalculator() {
    if (!current) return;
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draftFromResult(current.result)));
    } catch { /* Kein Speicher: der Rechner startet leer. */ }
    ctx.navigate('#/rechner');
  }

  async function addToShopping(text, btn) {
    let fresh = null;
    try { fresh = (await ctx.api.getState()).shopping; } catch { /* dann der Stand der Ansicht */ }
    const cur = fresh || (ctx.state && ctx.state.shopping) || { selections: [], manual: [], checked: {} };
    const manual = Array.isArray(cur.manual) ? cur.manual : [];
    if (manual.some((m) => m.text === text)) { ctx.toast('Steht schon auf der Einkaufsliste.', 'ok'); return; }
    if (manual.length >= MAX_SHOPPING_MANUAL) { ctx.toast('Die Einkaufsliste ist voll.', 'warn'); return; }
    try {
      const saved = await ctx.api.saveShopping({
        ...cur, selections: cur.selections || [], checked: cur.checked || {},
        manual: [...manual, { id: crypto.randomUUID(), text: text.slice(0, 200), checked: false }],
      });
      ctx.state.shopping = saved;
      ctx.toast('Auf der Einkaufsliste', 'ok');
      if (btn) { btn.disabled = true; btn.textContent = 'Auf der Liste'; }
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  // ---------- Das könntest du kochen ----------
  const cookBox = h('div', { class: 'stack' });

  function renderCook() {
    const starters = Array.isArray(ctx.starters) ? ctx.starters : [];
    const found = fridge.length
      ? cookable(starters, fridge, (s) => { const r = resolveStarter(s, foods); return r.ok ? r : null; }).slice(0, 5)
      : [];
    if (!found.length) { fill(cookBox, null); return; }
    fill(cookBox,
      h('h2', { class: 'section-title' }, 'Das könntest du kochen'),
      h('ul', { class: 'ks-list' }, ...found.map((c) => {
        const m = c.missing[0];
        return h('li', { class: 'ks-item ks-cook' },
          h('span', { class: 'ks-name' }, c.recipe.name,
            h('small', { class: 'muted' }, m ? `fehlt: ${m.name}` : 'alles da')),
          m ? h('button', {
            class: 'btn btn-ghost btn-small', type: 'button',
            onclick: (ev) => addToShopping(`${m.name}, ca. ${fmt(m.grams)} g`, ev.currentTarget),
          }, 'Auf die Einkaufsliste') : h('span', { class: 'chip chip-gold' }, 'bereit'));
      })));
  }

  // ---------- Aufbau ----------
  const addCard = h('section', { class: 'card stack', 'aria-label': 'Zutat eintragen' },
    h('h2', { class: 'card-title' }, 'Was hast du da?'),
    h('div', { class: 'ks-add' },
      h('div', { class: 'ks-suggest-wrap' }, field('Zutat', searchIn), sugList),
      field('Gramm', gramsIn),
      h('button', { class: 'btn', type: 'button', onclick: addFromSearch }, 'Hinzufügen')),
    h('details', null,
      h('summary', { class: 'ks-summary' }, 'Mehrere auf einmal eintippen'),
      h('div', { class: 'stack' },
        h('div', { class: 'ks-add ks-add-text' }, field('Freitext', textIn), recognizeBtn),
        parseInfo)));

  const goalCard = ctx.targets
    ? h('section', { class: 'card stack', 'aria-label': 'Mahlzeit zusammenstellen' },
      h('h2', { class: 'card-title' }, 'Was soll es sein?'),
      goalSeg, composeBtn)
    : h('section', { class: 'card stack hint' },
      h('p', null, 'Ohne Profil gibt es keine Zielwerte, die der Kühlschrank treffen kann.'),
      h('button', { class: 'btn', type: 'button', onclick: () => ctx.navigate('#/ich/profil') }, 'Profil ausfüllen'));

  fill(root,
    h('div', { class: 'page' },
      h('header', { class: 'page-head' },
        h('div', { class: 'overline' }, 'Vorrat'),
        h('h1', { class: 'page-title' }, 'Kühlschrank'),
        h('p', { class: 'page-sub' }, 'Trage ein, was da ist. Die App rechnet, wie viel du nehmen sollst.')),
      segmented([{ value: 'einkauf', label: 'Einkauf' }, { value: 'kuehlschrank', label: 'Kühlschrank' }], 'kuehlschrank',
        (v) => ctx.navigate(`#/${v}`), { label: 'Vorrat oder Einkauf' }),
      addCard,
      h('section', { class: 'card', 'aria-label': 'Inhalt des Kühlschranks' }, listBox),
      goalCard,
      resultBox,
      cookBox));

  renderList();
  renderCook();
}
