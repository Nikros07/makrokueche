// Rezepte: Reiter Entdecken (Starter), Meine (eigene Rezepte), Plan (Wochenplan) und Kühlschrank (Unteransichten).
// Karten mit Mini-Radar, Detail-Sheet mit Zutaten, Schritten und Aktionen.
import { h, fill, fmt, emptyState, confirmDialog, radar, segmented, stepper, openSheet } from '../ui.js';
import { sumMacros, perPortion, ingredientMacros } from '../core/macros.js';
import { styleFit } from '../core/targets.js';
import { radarValues } from '../core/radar.js';
import { SLOTS, entryFromRecipe } from '../core/diary.js';
import { resolveStarter, starterMacros, ensureOwnRecipe, findOwnByOrigin } from '../core/starter.js';

const DRAFT_KEY = 'makrokueche.draft';
const STYLES_HREF = 'css/views/rezepte.css';
const TABS = ['entdecken', 'meine', 'plan', 'kuehlschrank'];
const SEARCH_FROM = 6; // Suchfeld ab mehr als 5 Rezepten (bei Meine)
const REF_MEAL = { kcal: 600, protein: 35, fat: 30, carbs: 60 }; // Ziel je Mahlzeit ohne Profil

function ensureStyles() {
  const exists = [...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => l.getAttribute('href') === STYLES_HREF);
  if (!exists) document.head.appendChild(h('link', { rel: 'stylesheet', href: STYLES_HREF }));
}

function byNewest(a, b) {
  return (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);
}

function slotLabel(id) {
  const s = SLOTS.find((x) => x.id === id);
  return s ? s.label : null;
}

// Gramm: unter 10 g eine Nachkommastelle, sonst ganze Zahlen.
function grams(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '–';
  return fmt(v, Math.abs(v) < 10 ? 1 : 0);
}

export async function render(root, ctx) {
  ensureStyles();

  const own = [...(ctx.state.recipes || [])].sort(byNewest);
  const starters = Array.isArray(ctx.starters) ? ctx.starters : [];
  const targets = ctx.targets || null;
  const meal = targets && targets.perMeal ? targets.perMeal : REF_MEAL;
  const tab = TABS.includes(ctx.sub) ? ctx.sub : (own.length ? 'meine' : 'entdecken');

  // Gemeinsame Sicht auf ein Rezept (eigen oder Starter), für Karte und Sheet.
  function viewOf(r) {
    if (r.starter) {
      const { recipe } = resolveStarter(r.starter, ctx.foods);
      return {
        name: recipe.name, portions: recipe.portions, ingredients: recipe.ingredients,
        steps: recipe.steps || [], minutes: r.starter.minutes, slot: r.starter.slot,
        own: null, starter: r.starter, per: starterMacros(r.starter, ctx.foods),
      };
    }
    return {
      name: String(r.name ?? ''), portions: r.portions, ingredients: r.ingredients || [],
      steps: Array.isArray(r.steps) ? r.steps : [], minutes: r.minutes, slot: r.slot,
      own: r, starter: null, per: perPortion(sumMacros(r.ingredients || []), r.portions),
    };
  }

  function card(v) {
    const fit = targets ? styleFit(v.per, targets) : null;
    const chips = [];
    if (slotLabel(v.slot)) chips.push(h('span', { class: 'chip' }, slotLabel(v.slot)));
    if (Number.isFinite(Number(v.minutes))) chips.push(h('span', { class: 'chip' }, `${fmt(v.minutes)} min`));
    if (fit && fit.label) chips.push(h('span', { class: 'chip chip-gold' }, fit.label));
    return h('button', {
      class: 'recipe-card', type: 'button', 'aria-label': `${v.name}, ${fmt(v.per.kcal)} kcal je Portion`,
      onclick: () => openDetail(v),
    },
      h('span', { class: 'recipe-card-media' },
        radar(radarValues(v.per, meal), { mini: true, size: 96, animate: false })),
      h('span', { class: 'recipe-card-body' },
        h('span', { class: 'card-title rezept-name' }, v.name),
        h('span', { class: 'muted' }, `${fmt(v.per.kcal)} kcal je Portion`),
        h('span', { class: 'recipe-card-meta' }, chips)));
  }

  function chipRow(options, current, onPick) {
    return h('div', { class: 'row rezepte-chips', role: 'group', 'aria-label': 'Mahlzeit filtern' },
      options.map((o) => h('button', {
        class: 'chip' + (o.value === current ? ' chip-gold' : ''), type: 'button',
        'aria-pressed': String(o.value === current),
        onclick: () => onPick(o.value),
      }, o.label)));
  }

  // Detail-Sheet: Radar, skalierte Zutaten, Schritte und Aktionen.
  function openDetail(v) {
    openSheet({
      title: v.name,
      content: (api) => {
        let portions = 1;
        const eaten = stepper({ value: 1, label: 'Portionen', onChange: (x) => { portions = x; drawIngredients(); } });
        const ingBox = h('ul', { class: 'list' });
        function drawIngredients() {
          const f = portions / (Number(v.portions) || 1);
          fill(ingBox, v.ingredients.map((ing) => {
            const g = Number(ing.grams) * f;
            const kcal = ingredientMacros({ ...ing, grams: g }).kcal;
            return h('li', { class: 'list-item rezept-zutat' },
              h('span', null, `${grams(g)} g ${String(ing.name ?? '')}`),
              h('span', { class: 'num' }, `${fmt(kcal)} kcal`));
          }));
        }
        drawIngredients();

        let slot = SLOTS.some((s) => s.id === v.slot) ? v.slot : 'mittag';
        const slotSeg = segmented(SLOTS.map((s) => ({ value: s.id, label: s.label })), slot,
          (x) => { slot = x; }, { label: 'Mahlzeit fürs Tagebuch' });

        const run = async (fn) => {
          try { await fn(); } catch (err) { ctx.toast(err.message, 'error'); }
        };

        async function resolveRecipe() {
          if (v.own) return v.own;
          return ensureOwnRecipe(v.starter, ctx);
        }

        const diaryBtn = h('button', {
          class: 'btn btn-primary', type: 'button',
          onclick: () => run(async () => {
            const recipe = await resolveRecipe();
            const entry = entryFromRecipe(recipe, portions, slot);
            await ctx.api.addDiaryEntry(ctx.today, entry);
            api.close();
            ctx.toast('Ins Tagebuch eingetragen', 'ok');
            await ctx.refresh();
          }),
        }, 'Ins Tagebuch');

        const shopBtn = h('button', {
          class: 'btn btn-ghost', type: 'button',
          onclick: () => run(async () => {
            const recipe = await resolveRecipe();
            const cur = ctx.state.shopping || { selections: [], manual: [], checked: {} };
            const selections = (cur.selections || []).map((s) => ({ ...s }));
            const hit = selections.find((s) => s.recipeId === recipe.id);
            if (hit) hit.portions = Number(hit.portions) + Number(recipe.portions);
            else selections.push({ recipeId: recipe.id, portions: recipe.portions });
            await ctx.api.saveShopping({ ...cur, selections });
            api.close();
            ctx.toast('Auf der Einkaufsliste', 'ok');
            await ctx.refresh();
          }),
        }, 'Auf die Einkaufsliste');

        const actions = [diaryBtn, shopBtn];

        if (v.starter) {
          actions.push(h('button', {
            class: 'btn btn-ghost', type: 'button',
            onclick: () => run(async () => {
              const existed = !!findOwnByOrigin(ctx.state.recipes, v.starter.id);
              await ensureOwnRecipe(v.starter, ctx);
              api.close();
              ctx.toast(existed ? 'Ist schon in deinen Rezepten' : 'Zu meinen Rezepten gelegt', 'ok');
              await ctx.refresh();
            }),
          }, 'Zu meinen Rezepten'));
        }

        if (v.own) {
          actions.push(h('button', {
            class: 'btn btn-ghost', type: 'button',
            onclick: () => {
              try {
                sessionStorage.setItem(DRAFT_KEY, JSON.stringify({
                  recipeId: v.own.id, name: v.own.name, portions: v.own.portions,
                  ingredients: structuredClone(v.own.ingredients || []),
                }));
              } catch (err) {
                // Kein Speicher verfügbar: der Rechner startet dann ohne Entwurf.
              }
              api.close();
              ctx.navigate('#/rechner');
            },
          }, 'Bearbeiten'));
          actions.push(h('button', {
            class: 'btn btn-danger', type: 'button',
            onclick: () => run(async () => {
              const yes = await confirmDialog(`Rezept „${v.name}“ löschen?`, 'Löschen');
              if (!yes) return;
              await ctx.api.deleteRecipe(v.own.id);
              api.close();
              ctx.toast('Rezept gelöscht.', 'ok');
              await ctx.refresh();
            }),
          }, 'Löschen'));
        }

        const stepsList = v.steps.length
          ? h('ol', { class: 'rezept-schritte' }, v.steps.map((s) => h('li', null, String(s))))
          : null;

        return h('div', { class: 'stack rezept-sheet' },
          h('div', { class: 'row' },
            h('div', { class: 'kcal-big' }, h('strong', null, fmt(v.per.kcal)), h('span', null, 'kcal je Portion')),
            Number.isFinite(Number(v.minutes)) ? h('span', { class: 'chip' }, `${fmt(v.minutes)} min`) : null),
          h('div', { class: 'rezept-radar' },
            radar(radarValues(v.per, meal), { size: 320, title: `Makro-Profil: ${v.name}` })),
          h('p', { class: 'muted rezept-makros' },
            `E ${grams(v.per.protein)} g · F ${grams(v.per.fat)} g · KH ${grams(v.per.carbs)} g · BS ${grams(v.per.fiber)} g`),
          h('div', { class: 'row' }, h('span', { class: 'muted' }, 'Portionen'), eaten),
          h('div', { class: 'stack' },
            h('h3', { class: 'section-title' }, 'Zutaten'),
            ingBox),
          stepsList ? h('div', { class: 'stack' }, h('h3', { class: 'section-title' }, 'Zubereitung'), stepsList) : null,
          h('div', { class: 'stack' },
            h('h3', { class: 'section-title' }, 'Mahlzeit'),
            slotSeg),
          h('div', { class: 'row rezept-aktionen' }, actions));
      },
    });
  }

  const tabBox = h('div', { class: 'stack' });

  // Reiter Entdecken
  function renderDiscover() {
    let q = '';
    let slot = 'alle';
    let onlyFit = false;
    const search = h('input', {
      class: 'input', type: 'search', placeholder: 'Rezept suchen', 'aria-label': 'Starter-Rezepte suchen',
      autocomplete: 'off', oninput: (e) => { q = e.target.value; draw(); },
    });
    const slotOpts = [{ value: 'alle', label: 'Alle' }, ...SLOTS];
    const chipsHolder = h('div', null);
    function drawChips() {
      fill(chipsHolder, chipRow(slotOpts, slot, (x) => { slot = x; drawChips(); draw(); }));
    }
    drawChips();
    const fitBox = targets ? h('label', { class: 'checkline' },
      h('input', { type: 'checkbox', onchange: (e) => { onlyFit = e.target.checked; draw(); } }),
      h('span', null, 'Passend zu meinem Stil')) : null;
    const list = h('div', { class: 'recipe-grid' });

    function draw() {
      const needle = q.trim().toLocaleLowerCase('de-DE');
      const items = starters
        .map((s) => ({ s, res: resolveStarter(s, ctx.foods) }))
        .filter(({ s, res }) => res.ok
          && (slot === 'alle' || s.slot === slot)
          && (!needle || String(s.name).toLocaleLowerCase('de-DE').includes(needle))
          && (!onlyFit || styleFit(starterMacros(s, ctx.foods), targets).fits))
        .map(({ s }) => card(viewOf({ starter: s })));
      fill(list, items.length ? items : h('p', { class: 'muted' }, 'Kein Rezept passt zur Auswahl.'));
    }

    fill(tabBox,
      h('div', { class: 'stack' },
        search, chipsHolder, fitBox, list));
    draw();
  }

  // Reiter Meine
  function renderMine() {
    if (!own.length) {
      fill(tabBox, emptyState('Noch keine eigenen Rezepte',
        'Entdecke Rezepte aus der Bibliothek oder rechne im Rechner ein eigenes Gericht aus.',
        'Rezepte entdecken', () => ctx.setSub('entdecken')));
      return;
    }
    let q = '';
    const search = own.length >= SEARCH_FROM ? h('input', {
      class: 'input', type: 'search', placeholder: 'Rezept suchen', 'aria-label': 'Eigene Rezepte suchen',
      autocomplete: 'off', oninput: (e) => { q = e.target.value; draw(); },
    }) : null;
    const list = h('div', { class: 'recipe-grid' });
    function draw() {
      const needle = q.trim().toLocaleLowerCase('de-DE');
      const items = own
        .filter((r) => !needle || String(r.name ?? '').toLocaleLowerCase('de-DE').includes(needle))
        .map((r) => card(viewOf(r)));
      fill(list, items.length ? items : h('p', { class: 'muted' }, 'Kein Rezept passt zur Auswahl.'));
    }
    fill(tabBox, h('div', { class: 'stack' }, search, list));
    draw();
  }

  // Reiter Plan: Unteransicht aus plan.js, ohne eigenes .page.
  async function renderPlanTab() {
    const holder = h('div', { class: 'stack' });
    fill(tabBox, holder);
    try {
      const { render: renderPlan } = await import('./plan.js');
      await renderPlan(holder, { ...ctx, embedded: true });
    } catch (err) {
      fill(holder, h('p', { class: 'hint hint-warn' }, 'Der Wochenplan konnte nicht geladen werden.'));
    }
  }

  // Reiter Kühlschrank: Unteransicht aus kuehlschrank.js, ohne eigenes .page.
  async function renderFridgeTab() {
    const holder = h('div', { class: 'stack' });
    fill(tabBox, holder);
    try {
      const { render: renderFridge } = await import('./kuehlschrank.js');
      await renderFridge(holder, { ...ctx, embedded: true });
    } catch (err) {
      fill(holder, h('p', { class: 'hint hint-warn' }, 'Der Kühlschrank konnte nicht geladen werden.'));
    }
  }

  const segBox = segmented([
    { value: 'entdecken', label: 'Entdecken' },
    { value: 'meine', label: 'Meine' },
    { value: 'plan', label: 'Plan' },
    { value: 'kuehlschrank', label: 'Kühlschrank' },
  ], tab, (v) => ctx.setSub(v), { label: 'Rezeptbereich' });

  fill(root,
    h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('div', { class: 'overline' }, 'Küche'),
        h('h1', { class: 'page-title' }, 'Rezepte')),
      h('div', { class: 'rezepte-tabs' }, segBox),
      tabBox));

  if (tab === 'entdecken') renderDiscover();
  else if (tab === 'meine') renderMine();
  else if (tab === 'plan') await renderPlanTab();
  else await renderFridgeTab();
}
