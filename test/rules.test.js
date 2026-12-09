// Projektregeln aus CLAUDE.md als Prüfungen: CSP, kein innerHTML, fill() statt replaceChildren,
// reine Kernmodule, keine Keys im Code, keine npm-Abhängigkeiten, .gitignore-Muster.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");
const PUB = path.join(ROOT, "public");
const read = (...p) => fs.readFileSync(path.join(ROOT, ...p), "utf8");

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

const rel = (f) => path.relative(ROOT, f).split(path.sep).join("/");
const jsFiles = walk(path.join(PUB, "js")).filter((f) => f.endsWith(".js"));
// Kommentare entfernen, damit Hinweise wie "Kein innerHTML" nicht anschlagen.
const code = (f) => fs.readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");

test("index.html: CSP genau wie in CLAUDE.md", () => {
  const html = read("public", "index.html");
  const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/);
  assert.ok(m, "CSP-Meta-Tag fehlt");
  const csp = Object.fromEntries(m[1].split(";").map((s) => s.trim()).filter(Boolean).map((s) => {
    const [k, ...v] = s.split(/\s+/);
    return [k, v];
  }));
  assert.deepEqual(csp["default-src"], ["'self'"]);
  assert.deepEqual(csp["connect-src"], ["'self'", "https://generativelanguage.googleapis.com", "https://openrouter.ai"]);
  assert.deepEqual(csp["img-src"], ["'self'", "data:"]);
  assert.deepEqual(csp["style-src"], ["'self'", "'unsafe-inline'"]);
  assert.deepEqual(csp["base-uri"], ["'self'"]);
  assert.ok(!("script-src" in csp), "script-src darf default-src nicht aufweichen");
});

test("kein innerHTML, outerHTML, insertAdjacentHTML, document.write, eval", () => {
  for (const f of jsFiles) {
    const src = code(f);
    for (const bad of [/\.innerHTML\b/, /\.outerHTML\b/, /insertAdjacentHTML/, /document\.write/, /\beval\s*\(/, /new Function\s*\(/]) {
      assert.ok(!bad.test(src), `${rel(f)}: ${bad}`);
    }
  }
});

test("natives replaceChildren nur in ui.js (fill/clear), sonst fill() nutzen", () => {
  for (const f of jsFiles) {
    if (rel(f) === "public/js/ui.js") continue;
    assert.ok(!/\.replaceChildren\s*\(/.test(code(f)), `${rel(f)} nutzt replaceChildren`);
  }
});

test("Kernmodule sind rein: keine DOM-, Browser-Speicher- oder Node-APIs", () => {
  for (const f of jsFiles.filter((f) => rel(f).startsWith("public/js/core/"))) {
    const src = code(f);
    for (const bad of [/\bdocument\./, /\bwindow\./, /\blocalStorage\b/, /\bsessionStorage\b/, /from\s+["']node:/, /\brequire\s*\(/, /\bfetch\s*\(/]) {
      assert.ok(!bad.test(src), `${rel(f)}: ${bad}`);
    }
  }
});

test("keine API-Keys in public/ oder im Repo-Code", () => {
  const files = [...walk(PUB), path.join(ROOT, "server.js")].filter((f) => /\.(js|mjs|json|html|webmanifest|css|svg)$/.test(f));
  for (const f of files) {
    const src = fs.readFileSync(f, "utf8");
    assert.ok(!/AIza[0-9A-Za-z_-]{20,}/.test(src), `${rel(f)}: Google-Key-Muster`);
    assert.ok(!/sk-or-[0-9A-Za-z-]{20,}/.test(src), `${rel(f)}: OpenRouter-Key-Muster`);
  }
});

test("package.json: keine npm-Abhängigkeiten, ES-Module, Test über node --test", () => {
  const pkg = JSON.parse(read("package.json"));
  for (const k of ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"]) {
    assert.ok(!pkg[k] || Object.keys(pkg[k]).length === 0, `${k} ist nicht leer`);
  }
  assert.equal(pkg.type, "module");
  assert.equal(pkg.scripts.test, "node --test");
});

test(".gitignore: .env ausgeschlossen, public/data/ nicht", () => {
  const lines = read(".gitignore").split(/\r?\n/).map((l) => l.trim());
  assert.ok(lines.includes(".env"), ".env fehlt in .gitignore");
  assert.ok(!lines.includes("data/") && !lines.includes("data"), "Muster 'data/' schließt public/data/ aus, '/data/' verwenden");
  assert.ok(!lines.some((l) => /^\/?public(\/|$)/.test(l)), "public/ darf nicht ausgeschlossen sein");
});

test("Pages-Workflow lädt public/ hoch", () => {
  const yml = read(".github", "workflows", "pages.yml");
  assert.match(yml, /path:\s*['"]?\.?\/?public\/?['"]?/);
});
