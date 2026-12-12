// Service Worker: App-Hülle zwischenspeichern. Alle Pfade relativ zum Service-Worker-Ort (Unterpfad-tauglich).
const CACHE = 'makrokueche-v4';
// Alle Dateien unter public/ außer sw.js, .nojekyll, styleguide.html, js/styleguide.js. Der Test test/pwa.test.js hält die Liste aktuell.
const SHELL = [
  './',
  'css/app.css',
  'css/views/einkauf.css',
  'css/views/einstellungen.css',
  'css/views/gewicht.css',
  'css/views/heute.css',
  'css/views/kuehlschrank.css',
  'css/views/plan.css',
  'css/views/profil.css',
  'css/views/rechner.css',
  'css/views/rezepte.css',
  'data/foods.json',
  'data/recipes.json',
  'icon.svg',
  'icons/apple-touch-icon.png',
  'icons/favicon-32.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'index.html',
  'js/ai.js',
  'js/api.js',
  'js/app.js',
  'js/core/diary.js',
  'js/core/foodmatch.js',
  'js/core/fridge.js',
  'js/core/macros.js',
  'js/core/plan.js',
  'js/core/radar.js',
  'js/core/shopping.js',
  'js/core/starter.js',
  'js/core/suggest.js',
  'js/core/targets.js',
  'js/core/weight.js',
  'js/store.js',
  'js/theme-boot.js',
  'js/ui.js',
  'js/views/einkauf.js',
  'js/views/einstellungen.js',
  'js/views/gewicht.js',
  'js/views/heute.js',
  'js/views/ich.js',
  'js/views/kuehlschrank.js',
  'js/views/plan.js',
  'js/views/profil.js',
  'js/views/rechner.js',
  'js/views/rezepte.js',
  'manifest.webmanifest',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  if (req.headers.has('range')) return; // Range-Anfragen unverändert durchreichen
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // fremde Origins (Google, OpenRouter) nicht anfassen

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
