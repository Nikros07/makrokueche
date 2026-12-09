// Wochenplan: Woche mit sieben Tagen, Rezepte je Mahlzeit zuordnen, Woche auf die Einkaufsliste
// setzen und einen Tag ins Tagebuch übernehmen. Rendert nur den Inhalt (kein .page).
import { h, fill, fmt, icon, openSheet, segmented, stepper, confirmDialog, formatDate, formatLongDate } from '../ui.js';
import { SLOTS, weekDates, shiftDate, entryFromRecipe } from '../core/diary.js';
import { planSelections, planDayTotals } from '../core/plan.js';
import { resolveStarter, starterMacros, ensureOwnRecipe } from '../core/starter.js';
import { perPortion, sumMacros } from '../core/macros.js';

// Gewählte Woche (Montag als ISO-Datum); bleibt beim Neuzeichnen der Ansicht erhalten.
let weekStart = null;

const DAY_FMT = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' });
const SLOT_LABEL = Object.fromEntries(SLOTS.map((s) => [s.id, s.label]));

function kcalPerPortion(recipe) {
  const per = perPortion(sumMacros(recipe.ingredients || []), recipe.portions);
  return Number(per.kcal) || 0;
}

export async function render(root, ctx) {
  if (!document.head.querySelector('link[href="css/views/plan.css"]')) {
    document.head.appendChild(h('link', { rel: 'stylesheet', href: 'css/views/plan.css' }));
  }

  if (!weekStart) weekStart = weekDates(ctx.today)[0];
  const dates = weekDates(weekStart);
  const plan = ctx.state.plan || {};
  const recipes = ctx.state.recipes || [];
  const starters = Array.isArray(ctx.starters) ? ctx.starters : [];
  const kcalTarget = ctx.targets && Number(ctx.targets.kcal) > 0 ? Number(ctx.targets.kcal) : 0;

  async function setItem(date, slot, item) {
    try {
      await ctx.api.setPlanItem(date, slot, item);
      ctx.refresh();
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  // ---------- Auswahl-Sheet ----------
  function openPicker(date, slot) {
    let source = 'meine';
    let sheet = null;
    const search = h('input', {
      class: 'input', type: 'search', placeholder: 'Suchen', 'aria-label': 'Rezept suchen',
      autocomplete: 'off', oninput: () => drawList(),
    });
    const listEl = h('div', { class: 'list plan-pick-list' });
    const matches = (name) => String(name).toLowerCase().includes(search.value.trim().toLowerCase());

    async function chooseOwn(recipeId) {
      sheet.close();
      await setItem(date, slot, { recipeId, portions: 1 });
    }

    async function chooseStarter(starter) {
      const { ok } = resolveStarter(starter, ctx.foods);
      if (!ok) {
        ctx.toast('Dieses Rezept kann gerade nicht übernommen werden.', 'warn');
        return;
      }
      try {
        const own = await ensureOwnRecipe(starter, { api: ctx.api, foods: ctx.foods, state: ctx.state });
        sheet.close();
        await setItem(date, slot, { recipeId: own.id, portions: 1 });
      } catch (err) {
        ctx.toast(err.message, 'error');
      }
    }

    function drawList() {
      const items = [];
      if (source === 'meine') {
        const list = recipes
          .filter((r) => matches(r.name))
          .sort((a, b) => (b.slot === slot) - (a.slot === slot) || a.name.localeCompare(b.name, 'de'));
        for (const r of list) {
          items.push(h('button', { class: 'list-item plan-pick-item', type: 'button', onclick: () => chooseOwn(r.id) },
            h('span', null, r.name),
            h('span', { class: 'muted' }, `${fmt(kcalPerPortion(r))} kcal je Portion`)));
        }
      } else {
        const list = starters
          .filter((s) => matches(s.name))
          .sort((a, b) => (b.slot === slot) - (a.slot === slot) || a.name.localeCompare(b.name, 'de'));
        for (const s of list) {
          const kcal = starterMacros(s, ctx.foods).kcal || 0;
          items.push(h('button', { class: 'list-item plan-pick-item', type: 'button', onclick: () => chooseStarter(s) },
            h('span', null, s.name),
            h('span', { class: 'muted' }, `${fmt(kcal)} kcal je Portion`)));
        }
      }
      if (!items.length) items.push(h('p', { class: 'muted' }, 'Keine Treffer.'));
      fill(listEl, ...items);
    }

    const body = h('div', { class: 'stack' },
      segmented([{ value: 'meine', label: 'Meine' }, { value: 'entdecken', label: 'Entdecken' }], 'meine', (v) => {
        source = v;
        drawList();
      }),
      search,
      listEl);

    sheet = openSheet({ title: `${SLOT_LABEL[slot]} · ${formatLongDate(date)}`, content: body });
    drawList();
  }

  // ---------- Aktionen ----------
  async function eatDay(date) {
    const day = plan[date] || {};
    let count = 0;
    try {
      for (const s of SLOTS) {
        const item = day[s.id];
        const recipe = item && item.recipeId ? recipes.find((r) => r.id === item.recipeId) : null;
        if (!recipe) continue;
        await ctx.api.addDiaryEntry(date, entryFromRecipe(recipe, item.portions, s.id));
        count += 1;
      }
      ctx.toast(`${count} ${count === 1 ? 'Eintrag' : 'Einträge'} ins Tagebuch übernommen`, 'ok');
      ctx.refresh();
    } catch (err) {
      ctx.toast(err.message, 'error');
      ctx.refresh();
    }
  }

  async function toShopping(selections) {
    if (!selections.length) return;
    const current = ctx.state.shopping && Array.isArray(ctx.state.shopping.selections)
      ? ctx.state.shopping.selections : [];
    if (current.length) {
      const ok = await confirmDialog('Die Einkaufsliste wird durch den Plan dieser Woche ersetzt. Fortfahren?', 'Ersetzen');
      if (!ok) return;
    }
    try {
      await ctx.api.saveShopping({ ...(ctx.state.shopping || {}), selections });
      ctx.toast('Einkaufsliste aktualisiert', 'ok');
      ctx.navigate('#/einkauf');
    } catch (err) {
      ctx.toast(err.message, 'error');
    }
  }

  // ---------- Bausteine ----------
  function slotRow(date, slot, item) {
    if (!item || !item.recipeId) {
      return h('div', { class: 'plan-slot is-empty' },
        h('span', { class: 'overline' }, slot.label),
        h('button', {
          class: 'btn-icon plan-add', type: 'button', 'aria-label': `${slot.label} planen`,
          onclick: () => openPicker(date, slot.id),
        }, icon('plus', 18)));
    }
    const recipe = recipes.find((r) => r.id === item.recipeId) || null;
    const name = recipe ? recipe.name : 'Rezept nicht mehr vorhanden';
    const kcal = recipe ? kcalPerPortion(recipe) * item.portions : 0;
    const step = stepper({
      value: item.portions,
      label: `Portionen von ${name}`,
      onChange: (v) => setItem(date, slot.id, { recipeId: item.recipeId, portions: v }),
    });
    const remove = h('button', {
      class: 'btn-icon', type: 'button', 'aria-label': `${name} entfernen`,
      onclick: () => setItem(date, slot.id, null),
    }, icon('trash', 18));
    return h('div', { class: 'plan-slot' },
      h('div', { class: 'plan-slot-main' },
        h('span', { class: 'overline' }, slot.label),
        h('span', { class: 'plan-slot-name' }, name),
        h('span', { class: 'muted' }, `${fmt(kcal)} kcal`)),
      h('div', { class: 'plan-slot-actions' }, step, remove));
  }

  function dayCard(date) {
    const day = plan[date] || {};
    const totals = planDayTotals(day, recipes);
    const filled = SLOTS.some((s) => day[s.id] && day[s.id].recipeId);
    const weekday = DAY_FMT.format(new Date(date + 'T12:00:00Z'));
    const share = kcalTarget ? h('span', { class: 'muted' }, `${fmt(Math.round(totals.kcal / kcalTarget * 100))} % vom Ziel`) : null;
    const isToday = date === ctx.today;

    return h('article', { class: 'card plan-day' + (isToday ? ' is-today' : ''), 'aria-label': `${weekday} ${formatDate(date)}` },
      h('header', { class: 'plan-day-head' },
        h('div', null,
          h('div', { class: 'overline' }, weekday),
          h('div', { class: 'plan-day-date' }, `${date.slice(8)}.${date.slice(5, 7)}.`)),
        h('div', { class: 'plan-day-kcal' }, h('span', null, `${fmt(totals.kcal)} kcal`), share)),
      ...SLOTS.map((s) => slotRow(date, s, day[s.id])),
      filled ? h('button', { class: 'btn btn-ghost btn-small', type: 'button', onclick: () => eatDay(date) }, 'Als gegessen eintragen') : null);
  }

  // ---------- Zusammenbau ----------
  const shopSelections = planSelections(plan, dates);

  const nav = h('div', { class: 'plan-week-nav' },
    h('button', {
      class: 'btn-icon', type: 'button', 'aria-label': 'Vorherige Woche',
      onclick: () => { weekStart = shiftDate(weekStart, -7); ctx.refresh(); },
    }, icon('chevronLeft', 20)),
    h('div', { class: 'plan-week-range' },
      h('div', { class: 'overline' }, 'Woche'),
      h('div', { class: 'plan-week-dates' }, `${formatDate(dates[0])} – ${formatDate(dates[6])}`)),
    h('button', {
      class: 'btn-icon', type: 'button', 'aria-label': 'Nächste Woche',
      onclick: () => { weekStart = shiftDate(weekStart, 7); ctx.refresh(); },
    }, icon('chevronRight', 20)));

  const actions = h('div', { class: 'row' },
    h('button', {
      class: 'btn btn-primary', type: 'button', disabled: shopSelections.length === 0,
      onclick: () => toShopping(planSelections(ctx.state.plan || {}, dates)),
    }, 'Woche auf die Einkaufsliste'));

  fill(root,
    h('div', { class: 'stack' },
      nav,
      actions,
      h('div', { class: 'plan-grid' }, ...dates.map(dayCard))));
}
