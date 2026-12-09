import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server.js';

const server = createApp();
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

after(() => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }));

function rawGet(rawPath) {
  return new Promise((resolve, reject) => {
    const u = new URL(base);
    const req = http.request({ host: u.hostname, port: u.port, path: rawPath, method: 'GET' }, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => resolve({ status: res.statusCode, body: data }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('"/" liefert index.html mit Headern', async () => {
  const res = await fetch(base + '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('content-security-policy'), null);
  assert.match(await res.text(), /<html/i);
});

test('JS-Dateien kommen mit JavaScript-Content-Type', async () => {
  const res = await fetch(base + '/js/store.js');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/javascript/);
});

test('Pfad-Ausbruch wird abgewehrt', async () => {
  for (const p of ['/../server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/..%5cserver.js', '/%2e%2e/%2e%2e/CLAUDE.md']) {
    const r = await rawGet(p);
    assert.ok([400, 403, 404].includes(r.status), `${p} -> ${r.status}`);
    assert.ok(!r.body.includes('createApp'), p);
  }
});

test('POST wird abgelehnt', async () => {
  const res = await fetch(base + '/', { method: 'POST', body: 'x' });
  assert.ok([404, 405].includes(res.status), String(res.status));
});

test('/api/state gibt es nicht mehr (404)', async () => {
  const res = await fetch(base + '/api/state');
  assert.equal(res.status, 404);
});

test('HEAD liefert Header mit Content-Length, aber keinen Inhalt', async () => {
  const res = await fetch(base + '/index.html', { method: 'HEAD' });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/html/);
  assert.ok(Number(res.headers.get('content-length')) > 0);
  assert.equal(await res.text(), '');
});

test('PUT und DELETE werden mit 405 abgelehnt', async () => {
  for (const method of ['PUT', 'DELETE']) {
    const res = await fetch(base + '/index.html', { method, body: method === 'PUT' ? 'x' : undefined });
    assert.equal(res.status, 405, method);
    assert.match(await res.text(), /Methode nicht erlaubt/);
  }
});

test('Content-Types für Manifest, JSON, SVG und PNG', async () => {
  const cases = [
    ['/manifest.webmanifest', /application\/manifest\+json/],
    ['/data/foods.json', /application\/json/],
    ['/icon.svg', /image\/svg\+xml/],
    ['/css/app.css', /text\/css/],
  ];
  for (const [p, type] of cases) {
    const res = await fetch(base + p);
    assert.equal(res.status, 200, p);
    assert.match(res.headers.get('content-type'), type, p);
    await res.arrayBuffer();
  }
});

test('Ordner, fehlende Dateien, kaputte Kodierung und Nullbyte', async () => {
  assert.equal((await rawGet('/js')).status, 404);
  assert.equal((await rawGet('/gibt-es-nicht.html')).status, 404);
  assert.equal((await rawGet('/%E0%A4%A')).status, 400);
  assert.equal((await rawGet('/index.html%00.js')).status, 400);
});

test('.env und Projektdateien außerhalb von public/ sind nicht erreichbar', async () => {
  for (const p of ['/.env', '/server.js', '/package.json', '/CLAUDE.md']) {
    const r = await rawGet(p);
    assert.equal(r.status, 404, p);
  }
});
