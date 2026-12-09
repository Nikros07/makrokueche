// Ich: Container für Gewicht, Profil und Einstellungen. Die Unteransicht wird per Reiter gewählt (ctx.sub). Kein innerHTML.
import { h, fill, segmented, emptyState } from '../ui.js';

const SUBS = [
  { value: 'gewicht', label: 'Gewicht' },
  { value: 'profil', label: 'Profil' },
  { value: 'einstellungen', label: 'Einstellungen' },
];
const SUB_VALUES = SUBS.map((s) => s.value);

export async function render(root, ctx) {
  const hasProfile = Boolean(ctx.state && ctx.state.profile);
  const current = SUB_VALUES.includes(ctx.sub) ? ctx.sub : (hasProfile ? 'gewicht' : 'profil');

  const body = h('div', { class: 'stack ich-body' });
  const tabs = segmented(SUBS, current, (v) => ctx.setSub(v), { label: 'Bereich' });

  fill(root,
    h('div', { class: 'page' },
      h('div', { class: 'page-head' },
        h('span', { class: 'overline' }, 'Persönlich'),
        h('h1', { class: 'page-title' }, 'Ich'),
        h('div', { class: 'ich-tabs' }, tabs)),
      body));

  let mod = null;
  try {
    mod = await import('./' + current + '.js');
  } catch (err) {
    fill(body, emptyState('Dieser Bereich ist gerade nicht verfügbar', 'Bitte lade die Seite neu.'));
    return;
  }
  await mod.render(body, { ...ctx, embedded: true });
}
