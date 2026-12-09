import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const SW = path.join(PUBLIC, 'sw.js');

const EXCLUDED = new Set(['sw.js', '.nojekyll', 'styleguide.html', 'js/styleguide.js']);
const TEXT_EXT = new Set(['.html', '.js', '.css', '.json', '.webmanifest', '.svg', '.mjs']);

function walk(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full, base));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

function readShell() {
  const src = fs.readFileSync(SW, 'utf8');
  const m = src.match(/const SHELL = \[([\s\S]*?)\];/);
  assert.ok(m, 'sw.js: SHELL-Liste nicht gefunden');
  return [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]);
}

test('SHELL in sw.js enthält genau alle Dateien unter public/ (außer Ausschlüssen)', () => {
  const expected = new Set(
    walk(PUBLIC).filter((f) => !EXCLUDED.has(f) && !f.startsWith('styleguide')).concat(['./'])
  );
  const shell = readShell();
  const actual = new Set(shell);
  assert.equal(actual.size, shell.length, 'SHELL enthält doppelte Einträge');

  const missing = [...expected].filter((f) => !actual.has(f)).sort();
  const extra = [...actual].filter((f) => !expected.has(f)).sort();
  assert.deepEqual(
    { fehlt: missing, überflüssig: extra },
    { fehlt: [], überflüssig: [] },
    'SHELL in sw.js passt nicht zu public/'
  );
});

test('SHELL nutzt nur relative Pfade', () => {
  for (const f of readShell()) {
    assert.ok(!f.startsWith('/'), `absoluter Pfad in SHELL: ${f}`);
  }
});

test('sw.js nutzt Cache-Name makrokueche-v3', () => {
  assert.match(fs.readFileSync(SW, 'utf8'), /const CACHE = 'makrokueche-v3'/);
});

test('index.html hat Manifest, Apple-Icon und viewport-fit=cover', () => {
  const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
  assert.match(html, /manifest/);
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /viewport-fit=cover/);
});

test('keine Datei in public/ (außer styleguide*) nutzt absolute Pfade', () => {
  const bad = [];
  const patterns = [/href="\//, /src="\//, /fetch\("\//, /import\("\//];
  for (const f of walk(PUBLIC)) {
    if (f.startsWith('styleguide') || f.includes('/styleguide')) continue;
    if (!TEXT_EXT.has(path.extname(f))) continue;
    const text = fs.readFileSync(path.join(PUBLIC, f), 'utf8');
    for (const p of patterns) {
      if (p.test(text)) bad.push(`${f}: ${p.source}`);
    }
  }
  assert.deepEqual(bad, [], 'absolute Pfade gefunden');
});
