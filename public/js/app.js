// Einstieg: lädt Daten, Hash-Router, Navigation, Theme, Installation, ctx für die Ansichten.
import { api } from './api.js';
import { h, fill, toast, icon, todayISO } from './ui.js';
import { calcTargets } from './core/targets.js';

const ROUTES = [
  { id: 'heute', label: 'Heute', icon: 'heute' },
  { id: 'rechner', label: 'Rechner', icon: 'rechner' },
  { id: 'rezepte', label: 'Rezepte', icon: 'rezepte' },
  { id: 'einkauf', label: 'Einkauf', icon: 'einkauf' },
  // Gehört zum Tab Einkauf (Umschalter "Einkauf | Kühlschrank" in beiden Ansichten), hat keinen eigenen Tab.
  { id: 'kuehlschrank', label: 'Kühlschrank', icon: 'fridge', navId: 'einkauf' },
  { id: 'ich', label: 'Ich', icon: 'ich' },
];
const DEFAULT_ROUTE = 'heute';
const ALIASES = { gewicht: 'ich/gewicht', profil: 'ich/profil', plan: 'rezepte/plan' };
const THEME_COLORS = { nacht: '#0a0a0c', elfenbein: '#f6f1e6' };

const appEl = document.getElementById('app');
const data = { state: null, foods: [], starters: [], health: null };
let viewEl = null;
let navEls = [];
let renderSeq = 0;
let deferredPrompt = null;

function parseHash() {
  const raw = (location.hash.replace(/^#\/?/, '').split('?')[0] || '').trim();
  const [route = '', ...rest] = raw.split('/');
  const sub = rest.join('/') || null;
  return { route, sub };
}

function navigate(hash) {
  const target = hash.startsWith('#') ? hash : `#/${hash.replace(/^\//, '')}`;
  if (location.hash === target) renderCurrent();
  else location.hash = target;
}

function setSub(sub) {
  const { route } = parseHash();
  navigate(sub ? `#/${route}/${sub}` : `#/${route}`);
}

function aiLabel() {
  const ai = data.health && data.health.ai;
  return ai && (ai.gemini || ai.openrouter) ? { on: true, text: 'KI aktiv' } : { on: false, text: 'KI aus · lokaler Parser' };
}

function buildNav() {
  const mk = () => h('nav', { class: 'nav', 'aria-label': 'Hauptnavigation' },
    ...ROUTES.filter((r) => !r.navId).map((r) => h('a', { href: `#/${r.id}`, dataset: { route: r.id } }, icon(r.icon, 22), h('span', null, r.label))));
  const bottom = mk();
  const side = mk();
  navEls = [...bottom.querySelectorAll('a'), ...side.querySelectorAll('a')];
  return { bottom, side };
}

function aiBadge() {
  const { on, text } = aiLabel();
  return h('span', { class: ['ai-status', on && 'on'], title: 'Status der KI-Zutatenerkennung' }, text);
}

const logo = () => h('svg', { viewBox: '0 0 512 512', width: 28, height: 28, 'aria-hidden': 'true', focusable: 'false' },
  h('rect', { x: 16, y: 16, width: 480, height: 480, rx: 120, fill: 'none', stroke: 'currentColor', 'stroke-width': 14 }),
  h('path', { d: 'M126 270H386A130 130 0 0 1 126 270Z', fill: 'currentColor' }),
  h('path', { d: 'M196 210C176 170 216 150 206 110M256 210C236 170 276 150 266 110M316 210C296 170 336 150 326 110', fill: 'none', stroke: 'currentColor', 'stroke-width': 20, 'stroke-linecap': 'round' }));

function buildShell() {
  const { bottom, side } = buildNav();
  viewEl = h('main', { id: 'view', tabindex: '-1' });
  fill(appEl,
    h('aside', { class: 'sidebar' }, h('div', { class: 'brand' }, logo(), 'Makroküche'), side, aiBadge()),
    h('div', null,
      h('div', { class: 'topbar' }, h('div', { class: 'brand' }, logo(), 'Makroküche'), aiBadge()),
      viewEl),
    bottom);
}

function markActive(route) {
  const navId = (ROUTES.find((r) => r.id === route) || {}).navId || route;
  for (const a of navEls) {
    if (a.dataset.route === navId) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function errorCard(message) {
  return h('div', { class: 'page' },
    h('div', { class: 'card empty' },
      h('h2', null, 'Die App konnte nicht geladen werden.'),
      h('p', null, message || 'Die Daten konnten nicht geladen werden.'),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => location.reload() }, 'Neu laden')));
}

function applyTheme(theme) {
  const t = theme === 'elfenbein' || theme === 'auto' ? theme : 'nacht';
  const root = document.documentElement;
  if (t === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', t);
  try { localStorage.setItem('makrokueche.theme', t); } catch { /* Speicher gesperrt */ }
  const light = t === 'elfenbein' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', light ? THEME_COLORS.elfenbein : THEME_COLORS.nacht);
}

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const install = {
  get canPrompt() { return deferredPrompt !== null; },
  get isIos() { return isIos(); },
  get isStandalone() { return isStandalone(); },
  async prompt() {
    if (!deferredPrompt) return 'unavailable';
    const p = deferredPrompt;
    deferredPrompt = null;
    try {
      await p.prompt();
      const choice = await p.userChoice;
      return choice && choice.outcome === 'accepted' ? 'accepted' : 'dismissed';
    } catch {
      return 'unavailable';
    }
  },
};

function makeCtx(sub) {
  const state = data.state;
  const targets = state && state.profile ? calcTargets(state.profile) : null;
  return {
    state, foods: data.foods, targets, api, navigate, refresh, toast,
    sub, setSub, today: todayISO(), prefs: state ? state.prefs : null,
    starters: data.starters, applyTheme, install,
  };
}

async function renderCurrent() {
  if (!viewEl) return;
  // Immer frisch lesen: Ansichten wie Einkauf speichern über die API, ohne ctx.state nachzuführen.
  // Der Speicher ist lokal und synchron, das kostet nichts.
  data.state = await api.getState();
  let { route, sub } = parseHash();
  if (ALIASES[route]) {
    const target = ALIASES[route];
    history.replaceState(null, '', `#/${target}`);
    [route, sub = null] = target.split('/');
  }
  if (!ROUTES.some((r) => r.id === route)) {
    route = DEFAULT_ROUTE;
    sub = null;
    history.replaceState(null, '', `#/${route}`);
  }
  if (!data.state.profile && !(route === 'ich' && sub === 'profil')) {
    route = 'ich';
    sub = 'profil';
    history.replaceState(null, '', '#/ich/profil');
  }
  markActive(route);
  const seq = ++renderSeq;
  const root = h('div', { class: 'view-root' });
  try {
    const mod = await import(`./views/${route}.js`);
    if (seq !== renderSeq) return;
    fill(viewEl, root);
    await mod.render(root, makeCtx(sub));
    if (seq === renderSeq) window.scrollTo(0, 0);
  } catch (err) {
    if (seq !== renderSeq) return;
    fill(viewEl, errorCard(`Die Ansicht konnte nicht geladen werden: ${err.message}`));
  }
  removeSplash();
}

function removeSplash() {
  const el = document.getElementById('splash');
  if (!el) return;
  el.style.transition = 'opacity .4s';
  el.style.opacity = '0';
  setTimeout(() => el.remove(), 450);
}

function updateAiStatus() {
  const { on, text } = aiLabel();
  for (const el of document.querySelectorAll('.ai-status')) {
    el.classList.toggle('on', on);
    el.textContent = text;
  }
}

async function refresh() {
  data.state = await api.getState();
  try {
    data.health = await api.health();
    updateAiStatus();
  } catch {
    // Scheitert die Abfrage, bleibt die KI-Anzeige unverändert.
  }
  await renderCurrent();
}

async function loadData() {
  const [state, foodsRes, starters, health] = await Promise.all([
    api.getState(),
    fetch('data/foods.json').then((r) => {
      if (!r.ok) throw new Error('Lebensmitteltabelle konnte nicht geladen werden.');
      return r.json();
    }),
    fetch('data/recipes.json').then((r) => (r.ok ? r.json() : [])).catch(() => []),
    api.health().catch(() => null),
  ]);
  data.state = state;
  data.foods = Array.isArray(foodsRes) ? foodsRes : (foodsRes.foods || []);
  data.starters = Array.isArray(starters) ? starters : [];
  data.health = health;
}

function registerSW() {
  const secure = location.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  if (!('serviceWorker' in navigator) || !secure) return;
  const hadController = Boolean(navigator.serviceWorker.controller);
  let notified = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !notified) {
      notified = true;
      toast('Neue Version aktiv.', 'ok');
    }
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e;
});
window.addEventListener('appinstalled', () => { deferredPrompt = null; });

async function start() {
  try {
    await loadData();
  } catch (err) {
    appEl.style.display = 'block';
    fill(appEl, errorCard(err && err.message ? err.message : null));
    removeSplash();
    return;
  }
  applyTheme(data.state.prefs && data.state.prefs.theme ? data.state.prefs.theme : 'nacht');
  buildShell();
  window.addEventListener('hashchange', renderCurrent);
  await renderCurrent();
  registerSW();
}

start();
