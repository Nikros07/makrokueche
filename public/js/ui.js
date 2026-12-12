// DOM-Helfer, Formatierer und wiederverwendbare Bausteine. Nie innerHTML.

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set([
  'svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'g', 'ellipse',
  'text', 'tspan', 'defs', 'linearGradient', 'radialGradient', 'stop', 'title', 'clipPath',
]);
const PROP_ATTRS = new Set(['value', 'checked', 'selected', 'disabled', 'indeterminate']);

function append(el, child) {
  if (child === null || child === undefined || child === false || child === true) return;
  if (Array.isArray(child)) {
    for (const c of child) append(el, c);
  } else if (child instanceof Node) {
    el.appendChild(child);
  } else {
    el.appendChild(document.createTextNode(String(child)));
  }
}

// Inhalt eines Elements ersetzen. Anders als das native replaceChildren() werden null/false
// übersprungen (nativ würde daraus der sichtbare Text "null") und Arrays aufgelöst.
export function fill(el, ...children) {
  el.replaceChildren();
  for (const c of children) append(el, c);
  return el;
}

export function h(tag, attrs, ...children) {
  const el = SVG_TAGS.has(tag) ? document.createElementNS(SVG_NS, tag) : document.createElement(tag);
  if (attrs && typeof attrs === 'object' && !(attrs instanceof Node) && !Array.isArray(attrs)) {
    for (const [key, val] of Object.entries(attrs)) {
      if (val === null || val === undefined || val === false) continue;
      if (key === 'class' || key === 'className') {
        el.setAttribute('class', Array.isArray(val) ? val.filter(Boolean).join(' ') : String(val));
      } else if (key === 'dataset') {
        for (const [dk, dv] of Object.entries(val)) if (dv !== null && dv !== undefined) el.dataset[dk] = String(dv);
      } else if (key === 'style' && typeof val === 'object') {
        for (const [sk, sv] of Object.entries(val)) {
          if (sv === null || sv === undefined || sv === false) continue;
          if (sk.startsWith('--')) el.style.setProperty(sk, String(sv));
          else el.style[sk] = sv;
        }
      } else if (key.startsWith('on') && typeof val === 'function') {
        el.addEventListener(key.slice(2).toLowerCase(), val);
      } else if (PROP_ATTRS.has(key) && !SVG_TAGS.has(tag)) {
        el[key] = val;
        if (val === true && key !== 'value') el.setAttribute(key, '');
      } else if (val === true) {
        el.setAttribute(key, '');
      } else {
        el.setAttribute(key, String(val));
      }
    }
  } else {
    children.unshift(attrs);
  }
  for (const c of children) append(el, c);
  return el;
}

const nfCache = new Map();
function nf(digits) {
  if (!nfCache.has(digits)) {
    nfCache.set(digits, new Intl.NumberFormat('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits }));
  }
  return nfCache.get(digits);
}

export function fmt(n, digits = 0) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '–';
  return nf(digits).format(v);
}

export function fmtKg(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '–';
  return `${fmt(v, 1)} kg`;
}

export function todayISO() {
  const d = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function formatDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}.${m[2]}.${m[1]}` : String(iso ?? '');
}

export function toast(text, kind = 'ok') {
  let host = document.getElementById('toasts');
  if (!host) {
    host = h('div', { id: 'toasts', 'aria-live': 'polite' });
    document.body.appendChild(host);
  }
  const k = ['ok', 'warn', 'error'].includes(kind) ? kind : 'ok';
  const el = h('div', { class: `toast toast-${k}`, role: k === 'error' ? 'alert' : 'status' }, text);
  host.appendChild(el);
  const ms = k === 'error' ? 6000 : 3500;
  setTimeout(() => el.remove(), ms);
  return el;
}

const MACRO_ROWS = [
  { key: 'protein', label: 'Eiweiß' },
  { key: 'fat', label: 'Fett' },
  { key: 'carbs', label: 'Kohlenhydrate' },
];

export function macroSummary(macros, target) {
  const m = macros || {};
  const kcal = Number(m.kcal) || 0;
  const root = h('div', { class: 'macro-summary' });

  const kcalLine = h('div', { class: 'kcal-big' },
    h('strong', null, fmt(kcal)),
    h('span', null, target && target.kcal ? `von ${fmt(target.kcal)} kcal` : 'kcal'));
  root.appendChild(kcalLine);
  if (target && target.kcal) {
    const pct = Math.min(100, (kcal / target.kcal) * 100);
    root.appendChild(h('div', {
      class: ['progress', kcal > target.kcal * 1.05 && 'over'],
      role: 'progressbar', 'aria-label': 'Energie', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct),
    }, h('span', { style: { width: `${pct}%`, '--bar': 'var(--accent)' } })));
  }

  for (const { key, label } of MACRO_ROWS) {
    const val = Number(m[key]) || 0;
    const tgt = target ? Number(target[key]) : NaN;
    const head = h('div', { class: 'head' },
      h('span', { class: 'name' }, h('span', { class: 'dot', 'aria-hidden': 'true' }), label),
      h('span', null, Number.isFinite(tgt) && tgt > 0 ? `${fmt(val)} / ${fmt(tgt)} g` : `${fmt(val)} g`));
    const line = h('div', { class: `macro-line ${key}` }, head);
    if (Number.isFinite(tgt) && tgt > 0) {
      const pct = Math.min(100, (val / tgt) * 100);
      line.appendChild(h('div', {
        class: ['progress', val > tgt * 1.1 && 'over'],
        role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': Math.round(pct),
      }, h('span', { style: { width: `${pct}%` } })));
    }
    root.appendChild(line);
  }

  if (!target) {
    const e = { protein: 4 * (Number(m.protein) || 0), fat: 9 * (Number(m.fat) || 0), carbs: 4 * (Number(m.carbs) || 0) };
    const sum = e.protein + e.fat + e.carbs;
    if (sum > 0) {
      const p = (x) => (x / sum) * 100;
      const text = `Energieanteile: Eiweiß ${fmt(p(e.protein))} %, Fett ${fmt(p(e.fat))} %, Kohlenhydrate ${fmt(p(e.carbs))} %`;
      root.appendChild(h('div', { class: 'macro-bar', role: 'img', 'aria-label': text, title: text },
        h('span', { class: 'seg-protein', style: { width: `${p(e.protein)}%` } }),
        h('span', { class: 'seg-fat', style: { width: `${p(e.fat)}%` } }),
        h('span', { class: 'seg-carbs', style: { width: `${p(e.carbs)}%` } })));
    }
  }
  return root;
}

export function statTile(label, value, hint) {
  return h('div', { class: 'stat' },
    h('span', { class: 'stat-label' }, label),
    h('span', { class: 'stat-value' }, value),
    hint ? h('span', { class: 'stat-hint' }, hint) : null);
}

export function emptyState(title, text, actionLabel, onAction) {
  return h('div', { class: 'card empty' },
    h('h2', null, title),
    text ? h('p', null, text) : null,
    actionLabel && onAction ? h('button', { class: 'btn btn-primary', type: 'button', onclick: onAction }, actionLabel) : null);
}

export function confirmDialog(text, confirmLabel = 'Löschen') {
  return new Promise((resolve) => {
    const dlg = h('dialog', { class: 'confirm', 'aria-label': 'Bestätigen' });
    let result = false;
    const ok = h('button', { class: 'btn btn-danger', type: 'button', onclick: () => { result = true; dlg.close(); } }, confirmLabel);
    const cancel = h('button', { class: 'btn', type: 'button', autofocus: true, onclick: () => dlg.close() }, 'Abbrechen');
    dlg.append(h('p', null, text), h('div', { class: 'row' }, cancel, ok));
    dlg.addEventListener('close', () => { dlg.remove(); resolve(result); });
    document.body.appendChild(dlg);
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else { dlg.setAttribute('open', ''); }
    cancel.focus();
  });
}

let fieldSeq = 0;
export function field(label, inputEl, hint) {
  fieldSeq += 1;
  const id = inputEl && inputEl.id ? inputEl.id : `f${fieldSeq}`;
  if (inputEl && !inputEl.id) inputEl.id = id;
  const hintId = `${id}-hint`;
  if (hint && inputEl) inputEl.setAttribute('aria-describedby', hintId);
  return h('div', { class: 'field' },
    h('label', { class: 'field-label', for: id }, label),
    inputEl,
    hint ? h('span', { class: 'field-hint', id: hintId }, hint) : null);
}

// ---------- Bausteine „Maison Noir“ ----------

let svgIdSeq = 0;
function svgId(prefix) {
  svgIdSeq += 1;
  return `${prefix}-${svgIdSeq}`;
}

const ICON_SHAPES = {
  heute: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['circle', { cx: 12, cy: 12, r: 2 }]],
  rechner: [['rect', { x: 5, y: 3, width: 14, height: 18, rx: 2 }], ['path', { d: 'M8.5 7.5h7M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01' }]],
  rezepte: [['path', { d: 'M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z' }], ['path', { d: 'M5 19.5A1.5 1.5 0 0 0 6.5 21H19v-3' }]],
  einkauf: [['path', { d: 'M5 8h14l-1 12H6z' }], ['path', { d: 'M9 8V6.5a3 3 0 0 1 6 0V8' }]],
  fridge: [['rect', { x: 5, y: 2.5, width: 14, height: 19, rx: 2 }], ['path', { d: 'M5 10h14M8.5 5.5v2M8.5 13v3' }]],
  ich: [['circle', { cx: 12, cy: 8.5, r: 4 }], ['path', { d: 'M4.5 21c.8-4 3.8-6.5 7.5-6.5s6.7 2.5 7.5 6.5' }]],
  plus: [['path', { d: 'M12 5v14M5 12h14' }]],
  minus: [['path', { d: 'M5 12h14' }]],
  close: [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
  check: [['path', { d: 'M5 12.5l4.5 4.5L19 7.5' }]],
  chevronLeft: [['path', { d: 'M14.5 6L8.5 12l6 6' }]],
  chevronRight: [['path', { d: 'M9.5 6l6 6-6 6' }]],
  chevronDown: [['path', { d: 'M6 9.5l6 6 6-6' }]],
  trash: [['path', { d: 'M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13' }], ['path', { d: 'M10 11v6M14 11v6' }]],
  edit: [['path', { d: 'M4 20h4L19 9l-4-4L4 16z' }], ['path', { d: 'M13.5 6.5l4 4' }]],
  search: [['circle', { cx: 11, cy: 11, r: 6.5 }], ['path', { d: 'M16 16l4.5 4.5' }]],
  calendar: [['rect', { x: 3.5, y: 5, width: 17, height: 15.5, rx: 2 }], ['path', { d: 'M3.5 10h17M8 3v4M16 3v4' }]],
  scale: [['path', { d: 'M12 4v16M7 20h10M4.5 7.5h15' }], ['path', { d: 'M4.5 7.5l-2 5.5h4zM19.5 7.5l-2 5.5h4z' }]],
  share: [['path', { d: 'M12 15V3.5M8 7.5l4-4 4 4' }], ['path', { d: 'M5 12.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-6.5' }]],
  download: [['path', { d: 'M12 3.5v12M7.5 11l4.5 4.5 4.5-4.5M4.5 19.5h15' }]],
  moon: [['path', { d: 'M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z' }]],
  sun: [['circle', { cx: 12, cy: 12, r: 4 }], ['path', { d: 'M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8' }]],
  info: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 11v5.5M12 7.5v.01' }]],
  sparkle: [['path', { d: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z' }]],
  clock: [['circle', { cx: 12, cy: 12, r: 8.5 }], ['path', { d: 'M12 7.5V12l3 2' }]],
  lock: [['rect', { x: 5, y: 10.5, width: 14, height: 10, rx: 2 }], ['path', { d: 'M8 10.5V7.5a4 4 0 0 1 8 0v3' }]],
};

export const ICON_NAMES = Object.keys(ICON_SHAPES);

// Strich-Icon als SVG (viewBox 24, stroke currentColor).
export function icon(name, size = 24) {
  const shapes = ICON_SHAPES[name] || [];
  return h('svg', {
    class: 'icon', viewBox: '0 0 24 24', width: size, height: size,
    fill: 'none', stroke: 'currentColor', 'stroke-width': 1.6,
    'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false',
  }, shapes.map(([tag, attrs]) => h(tag, attrs)));
}

// Radar-Diagramm (Makro-Profil). values = Ausgabe von radarValues().
export function radar(values, opts = {}) {
  const { size = 320, mini = false, animate = true, title } = opts;
  const axes = Array.isArray(values && values.axes) ? values.axes : [];
  const maxRatio = Number(values && values.maxRatio) > 0 ? Number(values.maxRatio) : 1.5;
  const n = axes.length;
  const c = size / 2;
  const R = size * (mini ? 0.42 : 0.30);
  const angle = (i) => ((-90 + (i * 360) / n) * Math.PI) / 180;
  const at = (i, rad) => [c + rad * Math.cos(angle(i)), c + rad * Math.sin(angle(i))];
  const atRatio = (i, r) => at(i, (R * r) / maxRatio);
  const pts = (fn) => axes.map((_, i) => fn(i).map((v) => v.toFixed(2)).join(',')).join(' ');
  const clamped = axes.map((a) => {
    const r = Number(a.ratioClamped);
    return Number.isFinite(r) ? Math.min(Math.max(r, 0), maxRatio) : 0;
  });
  const label = `Makro-Profil: ${axes.map((a) => {
    const r = Number(a.ratio);
    return `${a.label} ${fmt(Math.round((Number.isFinite(r) ? r : 0) * 100))} %`;
  }).join(', ')}`;

  const gid = svgId('radar-grad');
  const motion = (cls, extra = {}) => ({
    class: animate ? `${cls} radar-anim` : cls,
    style: animate ? `transform-origin: ${c}px ${c}px` : undefined,
    ...extra,
  });

  const defs = h('defs', null, h('linearGradient', { id: gid, x1: '0', y1: '0', x2: '1', y2: '1' },
    h('stop', { offset: '0%', style: 'stop-color: var(--gold-2)' }),
    h('stop', { offset: '100%', style: 'stop-color: var(--gold)' })));
  const rings = [0.5, 1, 1.5].map((q) => h('polygon', {
    class: q === 1 ? 'radar-ring radar-target' : 'radar-ring',
    points: pts((i) => atRatio(i, q)),
  }));
  const spokes = axes.map((_, i) => {
    const [x, y] = atRatio(i, maxRatio);
    return h('line', { class: 'radar-spoke', x1: c, y1: c, x2: x, y2: y });
  });
  const areaPoints = pts((i) => atRatio(i, clamped[i]));
  const area = h('polygon', motion('radar-area', { points: areaPoints, fill: `url(#${gid})` }));
  const line = h('polygon', motion('radar-line', { points: areaPoints, fill: 'none' }));
  const dots = mini ? [] : axes.map((_, i) => {
    const [x, y] = atRatio(i, clamped[i]);
    return h('circle', motion('radar-dot', { cx: x, cy: y, r: 3.5 }));
  });
  const labels = mini ? [] : axes.flatMap((a, i) => {
    const cs = Math.cos(angle(i));
    const [x, y] = at(i, 1.22 * R);
    const anchor = cs > 0.15 ? 'start' : cs < -0.15 ? 'end' : 'middle';
    return [
      h('text', { class: 'radar-label', x, y, 'text-anchor': anchor }, a.label),
      h('text', { class: 'radar-value', x, y: y + 14, 'text-anchor': anchor }, a.display),
    ];
  });

  return h('svg', {
    class: ['radar', mini && 'radar-mini'], viewBox: mini ? `0 0 ${size} ${size}` : `${-size * 0.12} 0 ${size * 1.24} ${size}`, width: '100%', role: 'img', 'aria-label': label,
  }, h('title', null, title || label), defs, rings, spokes, area, line, dots, labels);
}

// Kreisanzeige: pct 0–100 (darüber wird begrenzt).
export function ring(pct, opts = {}) {
  const { size = 180, stroke = 10, label = '', sub = '', over = false } = opts;
  const c = size / 2;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const p = Math.min(100, Math.max(0, Number(pct) || 0));
  const dash = (circ * p) / 100;
  return h('svg', {
    class: ['ring', over && 'over'], viewBox: `0 0 ${size} ${size}`, width: size, height: size, role: 'img',
    'aria-label': sub ? `${label} ${sub}`.trim() : label,
  },
  h('circle', { class: 'ring-track', cx: c, cy: c, r, fill: 'none', 'stroke-width': stroke }),
  h('circle', {
    class: 'ring-bar', cx: c, cy: c, r, fill: 'none', 'stroke-width': stroke,
    'stroke-dasharray': `${dash.toFixed(2)} ${circ.toFixed(2)}`, transform: `rotate(-90 ${c} ${c})`,
  }),
  h('text', { class: 'ring-label', x: c, y: sub ? c - 2 : c + 6, 'text-anchor': 'middle' }, label),
  h('text', { class: 'ring-sub', x: c, y: c + 20, 'text-anchor': 'middle' }, sub));
}

// Mini-Verlauf. points = number[]; unter 2 Punkten ein leeres SVG.
export function sparkline(points, opts = {}) {
  const { w = 120, h: height = 36 } = opts;
  const vals = (Array.isArray(points) ? points : []).map(Number).filter(Number.isFinite);
  const svg = h('svg', { class: 'spark', viewBox: `0 0 ${w} ${height}`, width: w, height, 'aria-hidden': 'true' });
  if (vals.length < 2) return svg;
  const pad = 3;
  const min = Math.min(...vals);
  const range = Math.max(...vals) - min || 1;
  const xy = vals.map((v, i) => [
    pad + (i * (w - 2 * pad)) / (vals.length - 1),
    height - pad - ((v - min) / range) * (height - 2 * pad),
  ]);
  const last = xy[xy.length - 1];
  svg.append(
    h('polyline', { class: 'spark-line', fill: 'none', points: xy.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ') }),
    h('circle', { class: 'spark-dot', cx: last[0], cy: last[1], r: 2.5 }),
  );
  return svg;
}

// Bottom-Sheet als Dialog. content: Node oder (api) => Node, api = { close }.
export function openSheet({ title, content, onClose } = {}) {
  const dlg = h('dialog', { class: 'sheet' });
  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    dlg.remove();
    if (typeof onClose === 'function') onClose();
  };
  const api = {
    close() {
      if (closed) return;
      if (dlg.open && typeof dlg.close === 'function') dlg.close();
      else finish();
    },
  };
  const body = h('div', { class: 'sheet-body' });
  const closeBtn = h('button', { class: 'btn-icon sheet-close', type: 'button', 'aria-label': 'Schließen', onclick: () => api.close() }, icon('close', 20));
  dlg.append(h('div', { class: 'sheet-head' }, h('h2', null, title || ''), closeBtn), body);
  const node = typeof content === 'function' ? content(api) : content;
  fill(body, node);
  dlg.addEventListener('click', (e) => { if (e.target === dlg) api.close(); });
  dlg.addEventListener('close', finish);
  document.body.appendChild(dlg);
  if (typeof dlg.showModal === 'function') dlg.showModal();
  else dlg.setAttribute('open', '');
  return { close: () => api.close(), el: dlg };
}

// Umschalter (Tabs). Pfeiltasten wechseln den Eintrag. Element hat setValue(v).
export function segmented(options, value, onChange, opts = {}) {
  let current = value;
  const btns = (Array.isArray(options) ? options : []).map((o) => ({
    value: o.value,
    el: h('button', { class: 'seg-tab', type: 'button', role: 'tab' }, o.label),
  }));
  const paint = () => {
    for (const b of btns) {
      const on = b.value === current;
      b.el.classList.toggle('is-active', on);
      b.el.setAttribute('aria-selected', on ? 'true' : 'false');
      b.el.tabIndex = on ? 0 : -1;
    }
  };
  const select = (v, focus = false) => {
    if (v === current) return;
    current = v;
    paint();
    if (focus) btns.find((b) => b.value === v).el.focus();
    if (typeof onChange === 'function') onChange(v);
  };
  btns.forEach((b) => b.el.addEventListener('click', () => select(b.value)));
  const root = h('div', {
    class: 'seg-tabs', role: 'tablist', 'aria-label': opts.label,
    onkeydown: (e) => {
      const idx = btns.findIndex((b) => b.value === current);
      if (idx < 0 || btns.length === 0) return;
      let next = null;
      if (e.key === 'ArrowRight') next = (idx + 1) % btns.length;
      else if (e.key === 'ArrowLeft') next = (idx - 1 + btns.length) % btns.length;
      else if (e.key === 'Home') next = 0;
      else if (e.key === 'End') next = btns.length - 1;
      if (next === null) return;
      e.preventDefault();
      select(btns[next].value, true);
    },
  }, ...btns.map((b) => b.el));
  root.setValue = (v) => { current = v; paint(); };
  paint();
  return root;
}

// Zähler mit Plus/Minus. Element hat getValue().
export function stepper({ value = 1, min = 0.25, max = 50, step = 0.25, onChange, label, format } = {}) {
  const fmtV = typeof format === 'function'
    ? format
    : (x) => fmt(x, 2).replace(/,?0+$/, '');
  const clamp = (x) => Math.min(max, Math.max(min, x));
  let v = Number.isFinite(Number(value)) ? clamp(Number(value)) : min;
  const out = h('output', { class: 'stepper-value', 'aria-live': 'polite' }, fmtV(v));
  const minus = h('button', { class: 'btn-icon', type: 'button', 'aria-label': 'weniger', onclick: () => set(v - step) }, icon('minus', 20));
  const plus = h('button', { class: 'btn-icon', type: 'button', 'aria-label': 'mehr', onclick: () => set(v + step) }, icon('plus', 20));
  const refreshButtons = () => {
    minus.disabled = v <= min;
    plus.disabled = v >= max;
  };
  const set = (next) => {
    const nv = Math.round(clamp(next) * 1e6) / 1e6;
    if (nv === v) return;
    v = nv;
    out.textContent = fmtV(v);
    refreshButtons();
    if (typeof onChange === 'function') onChange(v);
  };
  refreshButtons();
  const root = h('div', { class: 'stepper', role: 'group', 'aria-label': label }, minus, out, plus);
  root.getValue = () => v;
  return root;
}

// Zählt den Text von 0 bis zum Zielwert hoch. Bei reduzierter Bewegung sofort der Endwert.
export function countUp(el, to, { digits = 0, ms = 700 } = {}) {
  if (!el) return;
  const end = Number(to);
  const reduce = typeof globalThis.matchMedia === 'function' && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!Number.isFinite(end) || reduce || ms <= 0 || typeof requestAnimationFrame !== 'function') {
    el.textContent = fmt(end, digits);
    return;
  }
  el.textContent = fmt(0, digits);
  const start = performance.now();
  const frame = (now) => {
    const t = Math.min(1, (now - start) / ms);
    const eased = 1 - Math.pow(1 - t, 3);
    el.textContent = fmt(end * eased, digits);
    if (t < 1 && el.isConnected) requestAnimationFrame(frame);
    else el.textContent = fmt(end, digits);
  };
  requestAnimationFrame(frame);
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 11) return 'Guten Morgen';
  if (hour < 18) return 'Guten Tag';
  return 'Guten Abend';
}

// "2026-12-09" → "Mittwoch, 9. Dezember". Datum um 12 Uhr gebaut, damit keine Zeitzonen-Verschiebung entsteht.
export function formatLongDate(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
  if (!m) return String(iso ?? '');
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(d);
}
