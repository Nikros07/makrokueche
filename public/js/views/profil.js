// Profil: Willkommens-Assistent beim ersten Start, danach ein Formular mit Live-Vorschau.
import { h, fill, fmt, field, icon, ring, statTile } from '../ui.js';
import { calcTargets, STYLES } from '../core/targets.js';

const SEX = [['w', 'Weiblich'], ['m', 'Männlich']];
const ACTIVITY = [
  ['sitzend', 'Sitzend', 'Schreibtisch, kaum Bewegung im Alltag'],
  ['leicht', 'Leicht aktiv', 'Viel Gehen oder Stehen, etwas Sport'],
  ['aktiv', 'Aktiv', 'Regelmäßig Training, bewegter Alltag'],
  ['sehr-aktiv', 'Sehr aktiv', 'Körperliche Arbeit oder tägliches hartes Training'],
];
const GOAL = [['abnehmen', 'Abnehmen'], ['halten', 'Halten'], ['aufbauen', 'Aufbauen']];
const MEALS = [[2, '2 Mahlzeiten'], [3, '3 Mahlzeiten'], [4, '4 Mahlzeiten']];
const STYLE_OPTIONS = Object.entries(STYLES).map(([key, s]) => [key, s.label, s.hint]);
const STEP_TITLES = ['Willkommen', 'Über dich', 'Dein Alltag', 'Dein Ziel', 'Ernährungsstil', 'Mahlzeiten und Ergebnis'];
const LAST_STEP = STEP_TITLES.length - 1;
const RANGES = {
  age: { min: 10, max: 100, step: 1 },
  heightCm: { min: 120, max: 230, step: 1 },
  weightKg: { min: 30, max: 300, step: 0.1 },
  goalWeightKg: { min: 30, max: 300, step: 0.1 },
};

const DEFAULTS = { sex: 'w', age: '', heightCm: '', weightKg: '', activity: 'leicht', goal: 'halten', style: 'ausgewogen', meals: 3, goalWeightKg: '' };
const PROFIL_CSS = 'css/views/profil.css';

function num(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function problems(p) {
  const list = [];
  if (!(p.age >= 10 && p.age <= 100)) list.push('Alter zwischen 10 und 100 Jahren');
  if (!(p.heightCm >= 120 && p.heightCm <= 230)) list.push('Größe zwischen 120 und 230 cm');
  if (!(p.weightKg >= 30 && p.weightKg <= 300)) list.push('Gewicht zwischen 30 und 300 kg');
  if (p.goalWeightKg !== null && !(p.goalWeightKg >= 30 && p.goalWeightKg <= 300)) list.push('Wunschgewicht zwischen 30 und 300 kg');
  return list;
}

// Kohlenhydrate je Tag für einen Stil, nur wenn die Angaben vollständig und gültig sind.
function carbsText(key, p) {
  if (problems(p).length) return '';
  try {
    return `ca. ${fmt(calcTargets({ ...p, style: key }).carbs)} g Kohlenhydrate am Tag`;
  } catch (err) {
    return '';
  }
}

function previewNode(p) {
  const missing = problems(p);
  if (missing.length) return h('p', { class: 'muted' }, `Für die Vorschau fehlt noch: ${missing.join(', ')}.`);
  let t;
  try {
    t = calcTargets(p);
  } catch (err) {
    return h('p', { class: 'muted' }, 'Mit diesen Angaben lässt sich nichts berechnen.');
  }
  return h('div', { class: 'stack' },
    ring(100, { size: 180, label: fmt(t.kcal), sub: 'kcal pro Tag' }),
    h('div', { class: 'stat-grid' },
      statTile('Eiweiß', `${fmt(t.protein)} g`, `je Mahlzeit ${fmt(t.perMeal.protein)} g`),
      statTile('Fett', `${fmt(t.fat)} g`, `je Mahlzeit ${fmt(t.perMeal.fat)} g`),
      statTile('Kohlenhydrate', `${fmt(t.carbs)} g`, `je Mahlzeit ${fmt(t.perMeal.carbs)} g`)),
    h('p', { class: 'muted', style: { fontSize: '0.85rem' } },
      `Grundumsatz ${fmt(t.bmr)} kcal · Gesamtumsatz ${fmt(t.tdee)} kcal`),
    t.warnings && t.warnings.length
      ? h('div', { class: 'hint hint-warn' }, h('ul', null, ...t.warnings.map((w) => h('li', null, w))))
      : null);
}

// Stylesheet der Profil-Ansicht genau einmal einhängen.
function ensureProfilStyles() {
  if (document.querySelector(`link[href="${PROFIL_CSS}"]`)) return;
  document.head.appendChild(h('link', { rel: 'stylesheet', href: PROFIL_CSS }));
}

export async function render(root, ctx) {
  const saved = ctx.state.profile;
  const wizard = !saved;
  const embedded = ctx.embedded === true;
  const vals = { ...DEFAULTS, ...(saved || {}) };
  if (vals.goalWeightKg === null) vals.goalWeightKg = '';

  let step = 0;
  let previewBox = null;   // Vorschau-Container der gerade sichtbaren Ansicht
  let hintParts = [];      // Stil-Hinweise mit Kohlenhydraten, werden bei jeder Eingabe neu gefüllt
  let submitBtn = null;
  let stepBox = null;
  let progressFill = null;
  let progressTxt = null;
  let backBtn = null;
  let nextBtn = null;
  let errBox = null;

  ensureProfilStyles();

  function read() {
    return {
      sex: vals.sex,
      age: num(vals.age),
      heightCm: num(vals.heightCm),
      weightKg: num(vals.weightKg),
      activity: vals.activity,
      goal: vals.goal,
      style: vals.style,
      meals: Number(vals.meals),
      goalWeightKg: num(vals.goalWeightKg),
    };
  }

  function updatePreview() {
    const p = read();
    if (previewBox) fill(previewBox, previewNode(p));
    for (const part of hintParts) {
      part.el.textContent = [part.hint, carbsText(part.key, p)].filter(Boolean).join(' · ');
    }
  }

  function pick(name, raw) {
    vals[name] = name === 'meals' ? Number(raw) : raw;
    updatePreview();
  }

  function numInput(name) {
    const r = RANGES[name];
    return h('input', {
      class: 'input', type: 'number', inputmode: 'decimal', name,
      value: vals[name] ?? '', min: r.min, max: r.max, step: r.step,
      oninput: (ev) => { vals[name] = ev.target.value; updatePreview(); },
    });
  }

  // Radio-Gruppe als Segmente oder Karten. carbs = true: Hinweis mit Kohlenhydraten je Tag (Stile).
  function radioGroup(legend, name, options, { cards = false, carbs = false } = {}) {
    const group = h('div', { class: ['segmented', cards && 'cards'], role: 'radiogroup' });
    for (const [value, label, hint] of options) {
      const key = String(value);
      let small = hint ? h('small', null, hint) : null;
      if (carbs) {
        small = h('small', null, hint || '');
        hintParts.push({ key: value, el: small, hint: hint || '' });
      }
      group.appendChild(h('label', null,
        h('input', { type: 'radio', name, value: key, checked: key === String(vals[name]), onchange: (ev) => pick(name, ev.target.value) }),
        h('span', { class: 'seg-face' }, h('strong', null, label), small)));
    }
    return h('fieldset', { class: 'fieldset' }, h('legend', null, legend), group);
  }

  // ---------- Bearbeiten (Profil vorhanden): ein Formular mit Vorschau ----------
  function buildEdit() {
    hintParts = [];
    previewBox = h('div', { class: 'stack', 'aria-live': 'polite' });
    submitBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Änderungen speichern');
    const form = h('form', { class: 'card stack profil-form', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); save(); } },
      radioGroup('Geschlecht', 'sex', SEX),
      h('div', { class: 'form-grid' },
        field('Alter (Jahre)', numInput('age')),
        field('Größe (cm)', numInput('heightCm')),
        field('Gewicht (kg)', numInput('weightKg')),
        field('Wunschgewicht (kg, optional)', numInput('goalWeightKg'))),
      radioGroup('Alltag und Bewegung', 'activity', ACTIVITY, { cards: true }),
      radioGroup('Ziel', 'goal', GOAL),
      radioGroup('Ernährungsstil', 'style', STYLE_OPTIONS, { cards: true, carbs: true }),
      radioGroup('Mahlzeiten pro Tag', 'meals', MEALS),
      h('div', { class: 'row' }, submitBtn));
    const aside = h('aside', { class: 'card card-lux preview stack', 'aria-label': 'Vorschau deiner Tagesziele' },
      h('h2', { class: 'card-title' }, 'Deine Tagesziele'),
      previewBox,
      h('p', { class: 'hint' }, 'Die Werte sind Orientierung und ersetzen keine ärztliche oder ernährungsfachliche Beratung.'));
    updatePreview();
    return h('div', { class: 'grid-2' }, form, aside);
  }

  // ---------- Assistent (kein Profil): Schritt für Schritt ----------
  function stepNodes(i) {
    hintParts = [];
    previewBox = null;
    switch (i) {
      case 0:
        return [h('div', { class: 'profil-welcome stack' },
          h('div', { class: 'wizard-logo', 'aria-hidden': 'true' }, icon('sparkle', 72)),
          h('p', { class: 'muted' }, 'Dein persönlicher Makro-Concierge.'))];
      case 1:
        return [
          radioGroup('Geschlecht', 'sex', SEX),
          h('div', { class: 'form-grid' },
            field('Alter (Jahre)', numInput('age')),
            field('Größe (cm)', numInput('heightCm')),
            field('Gewicht (kg)', numInput('weightKg'))),
        ];
      case 2:
        return [radioGroup('Alltag und Bewegung', 'activity', ACTIVITY, { cards: true })];
      case 3:
        return [
          radioGroup('Ziel', 'goal', GOAL),
          field('Wunschgewicht (kg, optional)', numInput('goalWeightKg')),
        ];
      case 4:
        return [radioGroup('Ernährungsstil', 'style', STYLE_OPTIONS, { cards: true, carbs: true })];
      default:
        previewBox = h('div', { class: 'stack', 'aria-live': 'polite' });
        return [radioGroup('Mahlzeiten pro Tag', 'meals', MEALS), previewBox];
    }
  }

  function showError(msg) {
    errBox.textContent = msg;
    errBox.style.display = '';
  }

  function drawStep({ focus = false } = {}) {
    fill(stepBox, h('h2', { class: 'section-title' }, STEP_TITLES[step]), ...stepNodes(step));
    progressTxt.textContent = `Schritt ${step + 1} von ${STEP_TITLES.length}`;
    progressFill.style.width = `${((step + 1) / STEP_TITLES.length) * 100}%`;
    backBtn.style.display = step === 0 ? 'none' : '';
    nextBtn.textContent = step === 0 ? 'Beginnen' : step === LAST_STEP ? 'Los geht’s' : 'Weiter';
    errBox.style.display = 'none';
    updatePreview();
    if (focus) {
      const first = stepBox.querySelector('input.input') || stepBox.querySelector('input');
      if (first) first.focus();
    }
  }

  function back() {
    if (step === 0) return;
    step -= 1;
    drawStep({ focus: true });
  }

  function next() {
    if (step > 0) {
      const missing = problems(read());
      if (missing.length) {
        showError(`Bitte prüfen: ${missing.join(', ')}.`);
        return;
      }
    }
    if (step < LAST_STEP) {
      step += 1;
      drawStep({ focus: true });
      return;
    }
    save();
  }

  function buildWizard() {
    progressFill = h('span');
    progressTxt = h('span', { class: 'overline' });
    stepBox = h('div', { class: 'stack wizard-step', 'aria-live': 'polite' });
    errBox = h('p', { class: 'hint hint-warn', role: 'alert' });
    backBtn = h('button', { class: 'btn btn-ghost', type: 'button', onclick: back }, 'Zurück');
    nextBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, 'Weiter');
    submitBtn = nextBtn;
    const form = h('form', { class: 'card card-lux stack profil-wizard', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); next(); } },
      h('div', { class: 'stack' },
        progressTxt,
        h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': 1, 'aria-valuemax': STEP_TITLES.length }, progressFill)),
      stepBox,
      errBox,
      h('div', { class: 'row wizard-foot' }, backBtn, nextBtn));
    drawStep();
    return form;
  }

  async function save() {
    const p = read();
    const missing = problems(p);
    if (missing.length) {
      const msg = `Bitte prüfen: ${missing.join(', ')}.`;
      if (wizard) showError(msg);
      else ctx.toast(msg, 'warn');
      return;
    }
    submitBtn.disabled = true;
    try {
      await ctx.api.saveProfile(p);
      if (wizard) await ctx.api.savePrefs({ onboarded: true });
      ctx.toast('Profil gespeichert.', 'ok');
      await ctx.refresh();
      if (wizard) ctx.navigate('#/heute');
    } catch (err) {
      ctx.toast(err.message, 'error');
      submitBtn.disabled = false;
    }
  }

  const body = wizard ? buildWizard() : buildEdit();
  fill(root, embedded
    ? h('div', { class: 'stack' }, body)
    : h('div', { class: 'page' },
      h('h1', { class: 'page-title' }, 'Profil'),
      wizard ? h('p', { class: 'page-sub' }, 'Ein paar Angaben, und die App rechnet deine persönlichen Tagesziele aus.') : null,
      body));
}
