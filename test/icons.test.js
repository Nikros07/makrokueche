import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const PUBLIC = path.join(import.meta.dirname, '..', 'public');
const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function pngSize(file) {
  const buf = readFileSync(file);
  for (let i = 0; i < SIGNATURE.length; i++) {
    assert.equal(buf[i], SIGNATURE[i], `${file}: keine PNG-Signatur`);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function readManifest() {
  return JSON.parse(readFileSync(path.join(PUBLIC, 'manifest.webmanifest'), 'utf8'));
}

test('PNG-Icons haben die vorgesehenen Größen', () => {
  const expected = {
    'icons/icon-192.png': 192,
    'icons/icon-512.png': 512,
    'icons/icon-maskable-512.png': 512,
    'icons/apple-touch-icon.png': 180,
    'icons/favicon-32.png': 32,
  };
  for (const [name, size] of Object.entries(expected)) {
    const file = path.join(PUBLIC, name);
    assert.ok(existsSync(file), `fehlt: ${name}`);
    const { width, height } = pngSize(file);
    assert.equal(width, size, `${name}: Breite`);
    assert.equal(height, size, `${name}: Höhe`);
  }
});

test('icon.svg existiert und ist ein SVG', () => {
  const svg = readFileSync(path.join(PUBLIC, 'icon.svg'), 'utf8');
  assert.match(svg, /<svg[\s>]/);
});

test('Manifest ist gültiges JSON mit den Pflichtfeldern', () => {
  const m = readManifest();
  assert.equal(m.name, 'Makroküche');
  assert.equal(m.short_name, 'Makroküche');
  assert.equal(typeof m.description, 'string');
  assert.equal(m.lang, 'de');
  assert.equal(m.id, './');
  assert.equal(m.start_url, './');
  assert.equal(m.scope, './');
  assert.equal(m.display, 'standalone');
  assert.deepEqual(m.display_override, ['standalone', 'minimal-ui']);
  assert.equal(m.background_color, '#0a0a0c');
  assert.equal(m.theme_color, '#0a0a0c');
  assert.deepEqual(m.categories, ['health', 'food', 'lifestyle']);
});

test('Manifest: alle Pfade relativ, jedes Icon existiert, genau ein maskable-Icon', () => {
  const m = readManifest();
  const urls = [...m.shortcuts.map((s) => s.url), ...m.icons.map((i) => i.src), m.start_url, m.scope, m.id];
  for (const u of urls) {
    assert.ok(!u.startsWith('/'), `führender Schrägstrich: ${u}`);
  }
  for (const icon of m.icons) {
    assert.ok(existsSync(path.join(PUBLIC, icon.src)), `Icon fehlt: ${icon.src}`);
  }
  const maskable = m.icons.filter((i) => i.purpose === 'maskable');
  assert.equal(maskable.length, 1);
  assert.ok(m.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any'));
  assert.ok(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'any'));
});

test('Manifest: Verknüpfungen Heute und Rechner', () => {
  const m = readManifest();
  const names = m.shortcuts.map((s) => s.name);
  assert.deepEqual(names, ['Heute', 'Rechner']);
  assert.equal(m.shortcuts[0].url, './#/heute');
  assert.equal(m.shortcuts[1].url, './#/rechner');
});
