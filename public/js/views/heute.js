// Heute: Tagebuch mit Kalorienring, Makro-Radar, Mahlzeiten, Lückenfüllern und Gewichts-Kurzinfo.
import { h, fill, fmt, fmtKg, formatLongDate, greeting, icon, radar, ring, sparkline,
  openSheet, segmented, stepper, emptyState, statTile } from '../ui.js';
import { SLOTS, slotForHour, dayTotals, groupBySlot, entryFromRecipe, entryFromFood, shiftDate, diaryStreak } from '../core/diary.js';
import { radarValues } from '../core/radar.js';
import { remaining, suggestFillers } from '../core/suggest.js';
import { ensureOwnRecipe, starterMacros } from '../core/starter.js';
import { ingredientMacros, sumMacros, perPortion, round1 } from '../core/macros.js';
import { sortEntries } from '../core/weight.js';

const CSS_HREF = 'css/views/heute.css';
const DISMISS_KEY = 'makrokueche.installDismissed';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function ensureStylesheet() {
  if (document.querySelector(`link[href="${CSS_HREF}"]`)) return;
  document.head.appendChild(h('link', { rel: 'stylesheet', href: CSS_HREF }));
}

function portionsText(p) {
  if (p === null || p === undefined) return '';
  return `${fmt(p, 2).replace(/,?0+$/, '')} ${Number(p) === 1 ? 'Portion' : 'Portionen'}`;
}

function recipePerPortion(recipe) {
  const m = perPortion(sumMacros(recipe.ingredients || []), recipe.portions);
  return m;
}

function installDismissed() {
  try { return !!localStorage.getItem(DISMISS_KEY); } catch { return false; }
}

export async function render(root, ctx) {
  ensureStylesheet();
  const date = ctx.sub && DATE_RE.test(ctx.sub) ? ctx.sub : ctx.today;
  const isToday = date === ctx.today;
  const entries = (ctx.state.diary && ctx.state.diary[date]) || [];
  const totals = dayTotals(entries);
  const targets = ctx.targets;
  const bySlot = groupBySlot(entries);

  async function addEntry(entry) {
    try {
      await ctx.api.addDiaryEntry(date, entry);
      ctx.toast('Zum Tagebuch hinzugefügt', 'ok');
      await ctx.refresh();
    } catch (e) {
      ctx.toast(e.message || 'Speichern nicht möglich', 'error');
    }
  }

  async function removeEntry(id) {
    try {
      await ctx.api.deleteDiaryEntry(date, id);
      ctx.toast('Eintrag entfernt', 'ok');
      await ctx.refresh();
    } catch (e) {
      ctx.toast(e.message || 'Löschen nicht möglich', 'error');
    }
  }

  // ---- Kopf ----
  const prev = h('button', { class: 'btn-icon', type: 'button', 'aria-label': 'Vorheriger Tag', onclick: () => ctx.setSub(shiftDate(date, -1)) }, icon('chevronLeft', 20));
  const next = h('button', { class: 'btn-icon', type: 'button', 'aria-label': 'Nächster Tag', onclick: () => ctx.setSub(shiftDate(date, 1)) }, icon('chevronRight', 20));
  const head = h('header', { class: 'page-head' },
    h('p', { class: 'overline' }, formatLongDate(date)),
    // Begrüßung nur für heute zeitabhängig, bei anderen Tagen neutral
    h('h1', { class: 'page-title' }, isToday ? greeting() : 'Tagebuch'),
    h('div', { class: 'heute-datenav' }, prev, isToday ? h('span', { class: 'chip chip-gold' }, 'Heute') : h('button', { class: 'chip', type: 'button', onclick: () => ctx.setSub(ctx.today) }, 'Zu heute'), next));

  // ---- Held-Karte ----
  let hero;
  if (!targets) {
    hero = emptyState('Profil anlegen', 'Mit deinem Profil berechnen wir deine Tagesziele.', 'Zum Profil', () => ctx.navigate('#/ich/profil'));
  } else {
    const goal = Number(targets.kcal) || 0;
    const pct = goal > 0 ? (totals.kcal / goal) * 100 : 0;
    const left = Math.round(goal - totals.kcal);
    const over = left < 0;
    const ringEl = ring(pct, {
      size: 180, stroke: 10, over,
      label: over ? `+${fmt(-left)}` : `noch ${fmt(left)}`,
      sub: over ? 'über Ziel' : `von ${fmt(goal)} kcal`,
    });
    const values = radarValues(totals, targets);
    const bars = [
      { key: 'protein', label: 'Eiweiß', val: totals.protein, tgt: targets.protein },
      { key: 'fat', label: 'Fett', val: totals.fat, tgt: targets.fat },
      { key: 'carbs', label: 'Kohlenhydrate', val: totals.carbs, tgt: targets.carbs },
      { key: 'fiber', label: 'Ballaststoffe', val: totals.fiber, tgt: values.axes[4].target },
    ].map((b) => {
      const p = b.tgt > 0 ? Math.min(100, (b.val / b.tgt) * 100) : 0;
      return h('div', { class: 'heute-bar' },
        h('div', { class: 'row between nowrap' }, h('span', null, b.label), h('span', { class: 'muted' }, `${fmt(b.val)} / ${fmt(b.tgt)} g`)),
        h('div', { class: ['progress', b.val > b.tgt * 1.1 && 'over'], role: 'progressbar', 'aria-label': b.label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(p) },
          h('span', { style: { width: `${p}%`, '--bar': `var(--c-${b.key})` } })));
    });
    hero = h('section', { class: 'card card-lux hero' },
      h('div', { class: 'heute-hero-grid' },
        h('div', { class: 'heute-ring' }, ringEl),
        h('div', { class: 'heute-radar' }, radar(values, { size: 320 }))),
      h('div', { class: 'heute-bars' }, ...bars));
  }

  // ---- Chips ----
  const chips = [];
  const streak = diaryStreak(ctx.state.diary || {}, ctx.today);
  if (streak >= 1) chips.push(h('span', { class: 'chip chip-gold' }, `${streak} ${streak === 1 ? 'Tag' : 'Tage'} in Folge`));
  const weights = sortEntries(ctx.state.weights || []);
  if (weights.length) {
    const last = weights[weights.length - 1];
    const first = weights[Math.max(0, weights.length - 14)];
    const diff = Math.round((last.kg - first.kg) * 10) / 10;
    const diffText = weights.length > 1 ? ` · ${diff > 0 ? '+' : diff < 0 ? '−' : ''}${fmt(Math.abs(diff), 1)} kg` : '';
    chips.push(h('button', { class: 'chip heute-weight', type: 'button', onclick: () => ctx.navigate('#/ich/gewicht'), 'aria-label': 'Zum Gewichts-Verlauf' },
      icon('scale', 16), `${fmtKg(last.kg)}${diffText}`,
      sparkline(weights.slice(-14).map((w) => w.kg), { w: 60, h: 20 })));
  }
  const chipRow = chips.length ? h('div', { class: 'heute-chips' }, ...chips) : null;

  // ---- Hinzufügen-Sheet ----
  function openAdd(slot) {
    openSheet({
      title: `Hinzufügen · ${SLOTS.find((s) => s.id === slot).label}`,
      content: (sheet) => {
        const body = h('div', { class: 'stack heute-add' });
        let mode = 'meine';

        const portionPicker = (recipe, mac) => {
          const st = stepper({ value: 1, label: 'Portionen' });
          return h('div', { class: 'heute-pick' },
            h('div', { class: 'row between' }, h('strong', null, recipe.name), h('span', { class: 'muted' }, `${fmt(mac.kcal)} kcal je Portion`)),
            h('div', { class: 'row between' }, st,
              h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
                const entry = entryFromRecipe(recipe, st.getValue(), slot);
                sheet.close();
                await addEntry(entry);
              } }, 'Hinzufügen')));
        };

        const pickRecipe = (recipe) => {
          fill(body, tabs, portionPicker(recipe, recipePerPortion(recipe)),
            h('button', { class: 'btn btn-ghost btn-small', type: 'button', onclick: paint }, 'Zurück'));
        };

        const paint = () => {
          if (mode === 'meine') {
            const list = ctx.state.recipes || [];
            fill(body, tabs, list.length
              ? h('div', { class: 'list' }, ...list.map((r) => {
                const m = recipePerPortion(r);
                return h('button', { class: 'list-item heute-choice', type: 'button', onclick: () => pickRecipe(r) },
                  h('span', null, r.name), h('span', { class: 'muted num' }, `${fmt(m.kcal)} kcal`));
              }))
              : h('p', { class: 'hint' }, 'Noch keine eigenen Rezepte. Unter „Entdecken“ findest du Vorschläge.'));
          } else if (mode === 'entdecken') {
            const search = h('input', { class: 'input', type: 'search', placeholder: 'Rezept suchen', 'aria-label': 'Rezept suchen' });
            const out = h('div', { class: 'list' });
            const starters = Array.isArray(ctx.starters) ? ctx.starters : [];
            const drawList = () => {
              const q = search.value.trim().toLowerCase();
              const items = starters
                .filter((s) => !q || String(s.name).toLowerCase().includes(q))
                .sort((a, b) => (b.slot === slot) - (a.slot === slot));
              fill(out, items.length ? items.slice(0, 40).map((s) => {
                const m = starterMacros(s, ctx.foods);
                return h('button', { class: 'list-item heute-choice', type: 'button', onclick: async () => {
                  try {
                    const own = await ensureOwnRecipe(s, ctx);
                    pickRecipe(own);
                  } catch (e) { ctx.toast(e.message || 'Rezept nicht verfügbar', 'error'); }
                } }, h('span', null, s.name), h('span', { class: 'muted num' }, `${fmt(m.kcal)} kcal`));
              }) : h('p', { class: 'hint' }, 'Nichts gefunden.'));
            };
            search.addEventListener('input', drawList);
            drawList();
            fill(body, tabs, search, out);
          } else {
            const ta = h('textarea', { class: 'input', rows: 3, placeholder: 'z. B. 200 g Rinderhack, 2 Eier, 1 EL Butter', 'aria-label': 'Zutaten' });
            const out = h('div', { class: 'stack' });
            const go = h('button', { class: 'btn btn-primary', type: 'button', onclick: async () => {
              const text = ta.value.trim();
              if (!text) { ctx.toast('Bitte Zutaten eingeben', 'warn'); return; }
              go.disabled = true;
              try {
                const res = await ctx.api.parseIngredients(text);
                const ings = res.ingredients || [];
                if (!ings.length) { fill(out, h('p', { class: 'hint hint-warn' }, (res.warnings && res.warnings[0]) || 'Nichts erkannt.')); return; }
                const mac = ings.reduce((acc, i) => {
                  const m = ingredientMacros(i);
                  for (const k of Object.keys(acc)) acc[k] += m[k];
                  return acc;
                }, { kcal: 0, protein: 0, fat: 0, carbs: 0, fiber: 0 });
                for (const k of Object.keys(mac)) mac[k] = round1(mac[k]);
                fill(out,
                  h('div', { class: 'list' }, ...ings.map((i) => h('div', { class: 'list-item' },
                    h('span', null, `${fmt(i.grams)} g ${i.name}`), h('span', { class: 'muted num' }, `${fmt(ingredientMacros(i).kcal)} kcal`)))),
                  ...(res.warnings || []).map((w) => h('p', { class: 'hint hint-warn' }, w)),
                  h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: async () => {
                    const entry = { slot, name: text.slice(0, 40), recipeId: null, portions: null, macros: mac };
                    sheet.close();
                    await addEntry(entry);
                  } }, 'Zum Tagebuch'));
              } catch (e) {
                ctx.toast(e.message || 'Erkennen nicht möglich', 'error');
              } finally { go.disabled = false; }
            } }, 'Erkennen');
            fill(body, tabs, ta, go, out);
          }
        };

        const tabs = segmented([
          { value: 'meine', label: 'Meine' },
          { value: 'entdecken', label: 'Entdecken' },
          { value: 'schnell', label: 'Schnell' },
        ], mode, (v) => { mode = v; paint(); }, { label: 'Quelle' });
        paint();
        return body;
      },
    });
  }

  // ---- Mahlzeiten ----
  const meals = SLOTS.map((s) => {
    const list = bySlot[s.id] || [];
    const sum = list.reduce((a, e) => a + (Number(e.macros && e.macros.kcal) || 0), 0);
    return h('section', { class: 'meal', 'aria-label': s.label },
      h('div', { class: 'meal-head' },
        h('span', null, s.label),
        h('span', { class: 'row nowrap' },
          list.length ? h('span', { class: 'muted heute-kcal' }, `${fmt(sum)} kcal`) : null,
          h('button', { class: 'btn-icon', type: 'button', 'aria-label': `${s.label} hinzufügen`, onclick: () => openAdd(s.id) }, icon('plus', 20)))),
      ...(list.length
        ? list.map((e) => h('div', { class: 'meal-entry' },
          h('span', { class: 'heute-entry-name' }, e.name,
            e.portions ? h('small', { class: 'muted' }, ` · ${portionsText(e.portions)}`) : null),
          h('span', { class: 'num' }, `${fmt(e.macros.kcal)} kcal`),
          h('button', { class: 'btn-icon', type: 'button', 'aria-label': `${e.name} entfernen`, onclick: () => removeEntry(e.id) }, icon('trash', 18))))
        : [h('p', { class: 'meal-entry muted' }, 'Noch nichts')]));
  });

  // ---- Lückenfüller ----
  let fillers = null;
  if (isToday && targets) {
    const gap = remaining(targets, totals);
    if (gap.kcal >= 150) {
      const sugg = suggestFillers(gap, ctx.foods, { style: targets.style, limit: 4 });
      const fillSlot = slotForHour(new Date().getHours());
      if (sugg.length) {
        fillers = h('section', { class: 'card heute-fillers' },
          h('h2', { class: 'card-title' }, 'Das fehlt noch'),
          h('div', { class: 'list' }, ...sugg.map((s) => h('button', {
            class: 'list-item heute-choice', type: 'button',
            onclick: () => addEntry(entryFromFood(s.food, s.grams, fillSlot)),
          }, h('span', null, `${fmt(s.grams)} g ${s.food.name}`), h('span', { class: 'muted' }, s.reason)))));
      }
    }
  }

  // ---- Installationshinweis ----
  let banner = null;
  if (isToday && ctx.install && !ctx.install.isStandalone && !installDismissed()) {
    banner = h('div', { class: 'install-banner' },
      h('span', null, 'Makroküche als App auf deinen Home-Bildschirm legen'),
      h('button', { class: 'btn btn-ghost btn-small', type: 'button', onclick: () => ctx.navigate('#/ich/einstellungen') }, 'Zeigen'),
      h('button', { class: 'btn-icon', type: 'button', 'aria-label': 'Hinweis schließen', onclick: () => {
        try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignorieren */ }
        banner.remove();
      } }, icon('close', 18)));
  }

  const page = h('div', { class: 'page heute' }, head, hero, chipRow, fillers, h('div', { class: 'stack' }, ...meals), banner);
  fill(root, page);
}
