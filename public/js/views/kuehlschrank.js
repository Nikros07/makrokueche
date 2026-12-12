// Kühlschrank: Vorrat eintragen, passende Rezepte (eigene + Starter) nach Abdeckung, fehlende Zutaten
// auf die Einkaufsliste. Reiter in Rezepte (#/rezepte/kuehlschrank), rendert nur den Inhalt (kein .page).
import { h, fill, fmt, icon, radar, openSheet, confirmDialog, segmented, stepper } from '../ui.js';
import { searchFoods } from '../core/foodmatch.js';
import { radarValues } from '../core/radar.js';
import { remaining } from '../core/suggest.js';
import { SLOTS, dayTotals, entryFromRecipe } from '../core/diary.js';
import { ensureOwnRecipe } from '../core/starter.js';
import {
  BASIC_IDS, itemKey, parsePantryText, addPantryItems, removePantryItem, fridgeCandidates, rankRecipes,
  budgetFit, addMissingToShopping, popularFoodIds,
} from '../core/fridge.js';

const CSS_HREF = 'css/views/kuehlschrank.css';
const REF_MEAL = { kcal: 600, protein: 35, fat: 30, carbs: 60 }; // Ziel je Mahlzeit ohne Profil
const QUICK = 10;
const SHOW_FIRST = 12;
const BUDGET_LABEL = { ok: 'passt in dein Restbudget', knapp: 'knapp über deinem Rest', drueber: 'über deinem Restbudget' };

// Filter bleibt beim Neuzeichnen erhalten.
let filter = 'alle';

function ensureStyles() {
  if (!document.head.querySelector(`link[href="${CSS_HREF}"]`)) {
    document.head.appendChild(h('link', { rel: 'stylesheet', href: CSS_HREF }));
  }
}

function grams(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '–';
  return fmt(v, Math.abs(v) < 10 ? 1 : 0);
}

const pct = (x) => `${fmt(Math.round(Number(x) * 100))} %`;

export async function render(root, ctx) {
  ensureStyles();
  const foods = ctx.foods || [];
  const foodById = new Map(foods.map((f) => [f.id, f]));
  const targets = ctx.targets || null;
  const meal = targets && targets.perMeal ? targets.perMeal : REF_MEAL;
  const rest = targets ? remaining(targets, dayTotals((ctx.state.diary || {})[ctx.today] || [])) : null;
  let pantry = structuredClone(ctx.state.pantry || { items: [], basics: true });
  let showAll = false;

  async function savePantry(next, msg) {
    try {
      pantry = await ctx.api.savePantry(next);
      ctx.state.pantry = pantry;
      drawPantry();
      drawResults();
      if (msg) ctx.toast(msg, 'ok');
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  async function addMissing(row) {
    try {
      const { shopping, added, skipped } = addMissingToShopping(ctx.state.shopping, row.missing, row.name);
      if (!added) {
        ctx.toast(skipped ? 'Steht schon auf der Einkaufsliste.' : 'Es fehlt nichts.', 'ok');
        return;
      }
      ctx.state.shopping = await ctx.api.saveShopping(shopping);
      const text = added === 1 ? '1 Zutat auf der Einkaufsliste' : `${fmt(added)} Zutaten auf der Einkaufsliste`;
      ctx.toast(skipped ? `${text} (${fmt(skipped)} stand schon drauf)` : text, 'ok');
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  // ---------- Eingabe ----------
  const input = h('input', {
    class: 'input', type: 'text', placeholder: 'z. B. Eier, Hack, Brokkoli', autocomplete: 'off',
    'aria-label': 'Lebensmittel eintragen', enterkeyhint: 'done', maxlength: 500,
    oninput: () => drawSuggest(),
  });
  const suggestBox = h('div', { class: 'row kuehl-suggest', role: 'group', 'aria-label': 'Vorschläge aus der Lebensmitteltabelle' });
  const form = h('form', {
    class: 'row nowrap kuehl-form',
    onsubmit: (e) => {
      e.preventDefault();
      addFromText(input.value);
    },
  }, input, h('button', { class: 'btn btn-primary', type: 'submit', 'aria-label': 'Hinzufügen' }, icon('plus', 20), h('span', { class: 'kuehl-add-text' }, 'Hinzufügen')));

  function addFromText(text) {
    const { items, unknown } = parsePantryText(text, foods);
    if (!items.length) {
      ctx.toast('Bitte ein Lebensmittel eintragen.', 'warn');
      return;
    }
    input.value = '';
    drawSuggest();
    const next = addPantryItems(pantry.items, items);
    if (unknown.length) {
      ctx.toast(`Nicht in der Tabelle, trotzdem gemerkt: ${unknown.join(', ')}`, 'warn');
    }
    savePantry({ ...pantry, items: next });
  }

  function addFood(food) {
    input.value = '';
    drawSuggest();
    savePantry({ ...pantry, items: addPantryItems(pantry.items, [{ foodId: food.id, name: food.name }]) });
    input.focus();
  }

  function drawSuggest() {
    const q = input.value.trim();
    // Nur den letzten Teil einer Liste vorschlagen ("Eier, Bro" → "Bro").
    const last = q.split(/,|;|\s+und\s+/i).pop().trim();
    const have = new Set(pantry.items.map(itemKey));
    const hits = last.length >= 2 ? searchFoods(last, foods, 8).filter((f) => !have.has(f.id)).slice(0, 6) : [];
    fill(suggestBox, hits.map((f) => h('button', {
      class: 'chip', type: 'button', onclick: () => {
        // Davor stehende Teile der Liste mit übernehmen.
        const before = q.slice(0, q.length - last.length).replace(/(,|;|\s+und)\s*$/i, '').trim();
        if (before) addFromText(`${before}, ${f.name}`);
        else addFood(f);
      },
    }, icon('plus', 16), f.name)));
    suggestBox.hidden = hits.length === 0;
  }

  // ---------- Vorrat ----------
  const pantryBox = h('div', { class: 'stack kuehl-vorrat' });

  function drawPantry() {
    const chips = pantry.items.map((it) => h('span', { class: ['chip', 'kuehl-item', !it.foodId && 'is-free'], title: it.foodId ? null : 'Nicht in der Lebensmitteltabelle' },
      h('span', null, it.name),
      h('button', {
        class: 'kuehl-item-x', type: 'button', 'aria-label': `${it.name} entfernen`,
        onclick: () => savePantry({ ...pantry, items: removePantryItem(pantry.items, itemKey(it)) }),
      }, icon('close', 14))));

    const have = new Set(pantry.items.map(itemKey));
    const quick = popularFoodIds(ctx.starters, QUICK + pantry.items.length)
      .filter((id) => !have.has(id) && foodById.has(id))
      .slice(0, QUICK)
      .map((id) => foodById.get(id));

    const basicsNames = BASIC_IDS.map((id) => foodById.get(id)).filter(Boolean).map((f) => f.name);
    const basicsLine = h('label', { class: 'checkline' },
      h('input', {
        type: 'checkbox', checked: pantry.basics !== false,
        onchange: (e) => savePantry({ ...pantry, basics: e.target.checked }),
      }),
      h('span', null, 'Basisvorräte habe ich immer da',
        h('span', { class: 'muted kuehl-basics-list' }, ` (${basicsNames.join(', ')})`)));

    fill(pantryBox,
      pantry.items.length
        ? h('div', { class: 'row kuehl-items', role: 'list', 'aria-label': 'Dein Vorrat' }, chips.map((c) => { c.setAttribute('role', 'listitem'); return c; }))
        : h('p', { class: 'muted' }, 'Noch nichts eingetragen. Tippe unten an, was du da hast, oder schreib eine Liste.'),
      quick.length ? h('div', { class: 'stack kuehl-quick' },
        h('div', { class: 'overline' }, 'Schnell hinzufügen'),
        h('div', { class: 'row kuehl-suggest' }, quick.map((f) => h('button', { class: 'chip', type: 'button', onclick: () => addFood(f) }, icon('plus', 16), f.name)))) : null,
      basicsLine,
      pantry.items.length ? h('div', { class: 'row' },
        h('button', {
          class: 'btn btn-ghost btn-small', type: 'button',
          onclick: async () => {
            if (await confirmDialog('Den ganzen Vorrat leeren?', 'Leeren')) savePantry({ ...pantry, items: [] }, 'Vorrat geleert.');
          },
        }, icon('trash', 16), 'Vorrat leeren')) : null);
  }

  // ---------- Ergebnisse ----------
  const filterBox = h('div', { class: 'row rezepte-chips', role: 'group', 'aria-label': 'Rezepte filtern' });
  const resultBox = h('div', { class: 'stack' });

  function drawFilter() {
    const opts = [
      { value: 'alle', label: 'Alle' },
      { value: 'kochbar', label: 'Sofort kochbar' },
      { value: 'fast', label: 'Fehlt höchstens 2' },
    ];
    if (targets) opts.push({ value: 'stil', label: 'Passt zu meinem Stil' });
    if (!opts.some((o) => o.value === filter)) filter = 'alle';
    fill(filterBox, opts.map((o) => h('button', {
      class: 'chip', type: 'button', 'aria-pressed': String(o.value === filter),
      onclick: () => { filter = o.value; showAll = false; drawFilter(); drawResults(); },
    }, o.label)));
  }

  function card(row) {
    const missingNames = row.missing.map((i) => String(i.name ?? ''));
    const chips = [];
    if (row.fit && row.fit.label) chips.push(h('span', { class: ['chip', row.fit.fits ? 'chip-gold' : 'kuehl-chip-warn'] }, row.fit.label));
    const budget = rest ? budgetFit(row.per, rest) : null;
    if (budget) chips.push(h('span', { class: ['chip', budget !== 'ok' && 'kuehl-chip-warn'] }, BUDGET_LABEL[budget]));
    if (Number.isFinite(Number(row.minutes))) chips.push(h('span', { class: 'chip' }, `${fmt(row.minutes)} min`));
    if (row.own) chips.push(h('span', { class: 'chip' }, 'Eigenes Rezept'));

    return h('article', { class: ['card', 'kuehl-card', row.canCook && 'is-ready'] },
      h('button', { class: 'kuehl-card-main', type: 'button', onclick: () => openDetail(row), 'aria-label': `${row.name}: ${pct(row.coverage)} vorhanden, Details` },
        h('span', { class: 'kuehl-card-media' }, radar(radarValues(row.per, meal), { mini: true, size: 84, animate: false })),
        h('span', { class: 'kuehl-card-body' },
          h('span', { class: 'card-title kuehl-name' }, row.name),
          h('span', { class: 'kuehl-cover' },
            h('span', { class: 'progress', 'aria-hidden': 'true' }, h('span', { style: { width: `${Math.round(row.coverage * 100)}%` } })),
            h('span', { class: 'kuehl-cover-text' },
              `${pct(row.coverage)} da · ${fmt(row.have.length)} von ${fmt(row.total)} Zutaten`)),
          row.missing.length
            ? h('span', { class: 'kuehl-missing' }, h('strong', null, 'Fehlt noch: '), missingNames.join(', '))
            : h('span', { class: 'kuehl-ok' }, icon('check', 16), 'Alles da'),
          h('span', { class: 'muted kuehl-kcal' }, `${fmt(row.per.kcal)} kcal je Portion`))),
      chips.length ? h('div', { class: 'recipe-card-meta kuehl-meta' }, chips) : null,
      row.missing.length ? h('div', { class: 'row kuehl-card-actions' },
        h('button', { class: 'btn btn-ghost btn-small', type: 'button', onclick: () => addMissing(row) },
          icon('einkauf', 16), 'Fehlendes auf die Einkaufsliste')) : null);
  }

  function drawResults() {
    if (!pantry.items.length) {
      fill(resultBox, h('div', { class: 'card empty' },
        h('h2', null, 'Was kannst du heute kochen?'),
        h('p', null, 'Trag oben ein, was in Kühlschrank und Vorratsschrank ist. Dann zeigt dir die Liste, welche Rezepte damit gehen – und was noch fehlt.')));
      return;
    }
    const candidates = fridgeCandidates(ctx.state.recipes, ctx.starters, foods);
    let rows = rankRecipes(candidates, pantry, { foods, targets });
    if (filter === 'kochbar') rows = rows.filter((r) => r.canCook);
    else if (filter === 'fast') rows = rows.filter((r) => r.missing.length <= 2);
    else if (filter === 'stil') rows = rows.filter((r) => !r.fit || r.fit.fits);
    const ready = rows.filter((r) => r.canCook).length;
    const visible = showAll ? rows : rows.slice(0, SHOW_FIRST);
    fill(resultBox,
      h('p', { class: 'muted kuehl-summary', 'aria-live': 'polite' },
        rows.length
          ? `${fmt(rows.length)} ${rows.length === 1 ? 'Rezept' : 'Rezepte'} · ${fmt(ready)} sofort kochbar`
          : 'Kein Rezept passt zu Vorrat und Filter. Trag mehr ein oder wähle einen anderen Filter.'),
      h('div', { class: 'kuehl-grid' }, visible.map(card)),
      rows.length > visible.length ? h('button', {
        class: 'btn btn-ghost btn-block', type: 'button', onclick: () => { showAll = true; drawResults(); },
      }, `Alle ${fmt(rows.length)} anzeigen`) : null);
  }

  // ---------- Detail ----------
  function openDetail(row) {
    openSheet({
      title: row.name,
      content: (sheet) => {
        let portions = 1;
        let slot = SLOTS.some((s) => s.id === row.slot) ? row.slot : 'mittag';
        const run = async (fn) => {
          try { await fn(); } catch (err) { ctx.toast(err.message, 'error'); }
        };
        const src = row.starter || row.own || {};
        const steps = Array.isArray(src.steps) ? src.steps : [];
        const resolve = () => (row.own ? row.own : ensureOwnRecipe(row.starter, ctx));
        const list = (title, items, cls) => (items.length ? h('div', { class: 'stack' },
          h('h3', { class: 'section-title' }, title),
          h('ul', { class: ['list', cls] }, items.map((ing) => h('li', { class: 'list-item rezept-zutat' },
            h('span', null, String(ing.name ?? '')),
            h('span', { class: 'num' }, `${grams(ing.grams)} g`))))) : null);

        const actions = [];
        if (row.missing.length) {
          actions.push(h('button', { class: 'btn btn-primary', type: 'button', onclick: () => run(async () => { await addMissing(row); sheet.close(); }) },
            'Fehlendes auf die Einkaufsliste'));
        }
        actions.push(h('button', {
          class: row.missing.length ? 'btn btn-ghost' : 'btn btn-primary', type: 'button',
          onclick: () => run(async () => {
            const recipe = await resolve();
            await ctx.api.addDiaryEntry(ctx.today, entryFromRecipe(recipe, portions, slot));
            sheet.close();
            ctx.toast('Ins Tagebuch eingetragen', 'ok');
            await ctx.refresh();
          }),
        }, 'Gekocht – ins Tagebuch'));
        if (row.starter) {
          actions.push(h('button', {
            class: 'btn btn-ghost', type: 'button',
            onclick: () => run(async () => {
              await ensureOwnRecipe(row.starter, ctx);
              sheet.close();
              ctx.toast('Zu meinen Rezepten gelegt', 'ok');
              await ctx.refresh();
            }),
          }, 'Zu meinen Rezepten'));
        }

        return h('div', { class: 'stack rezept-sheet' },
          h('div', { class: 'row' },
            h('div', { class: 'kcal-big' }, h('strong', null, fmt(row.per.kcal)), h('span', null, 'kcal je Portion')),
            h('span', { class: 'chip chip-gold' }, `${pct(row.coverage)} da`)),
          h('div', { class: 'rezept-radar' }, radar(radarValues(row.per, meal), { size: 280, title: `Makro-Profil: ${row.name}` })),
          h('p', { class: 'muted' }, `Mengen für ${fmt(row.portions)} ${Number(row.portions) === 1 ? 'Portion' : 'Portionen'}.`),
          list('Fehlt noch', row.missing, 'kuehl-list-missing'),
          list('Hast du da', row.have, 'kuehl-list-have'),
          list('Basisvorrat', row.basics, 'kuehl-list-basics'),
          steps.length
            ? h('div', { class: 'stack' }, h('h3', { class: 'section-title' }, 'Zubereitung'),
              h('ol', { class: 'rezept-schritte' }, steps.map((s) => h('li', null, String(s)))))
            : null,
          h('div', { class: 'row' }, h('span', { class: 'muted' }, 'Gegessene Portionen'),
            stepper({ value: 1, label: 'Portionen', onChange: (x) => { portions = x; } })),
          segmented(SLOTS.map((s) => ({ value: s.id, label: s.label })), slot, (x) => { slot = x; }, { label: 'Mahlzeit fürs Tagebuch' }),
          h('div', { class: 'row rezept-aktionen' }, actions));
      },
    });
  }

  fill(root,
    h('section', { class: 'card stack kuehl-eingabe', 'aria-labelledby': 'kuehl-title' },
      h('h2', { class: 'card-title', id: 'kuehl-title' }, 'Was hast du da?'),
      form,
      suggestBox,
      pantryBox),
    h('div', { class: 'stack' },
      h('h2', { class: 'section-title' }, 'Das kannst du kochen'),
      filterBox,
      resultBox));
  suggestBox.hidden = true;
  drawPantry();
  drawFilter();
  drawResults();
}
