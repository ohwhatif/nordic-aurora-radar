const CACHE_PREFIX = 'aurora-radar-shell-';
const CACHE_NAME = 'aurora-radar-shell-v110';
const FETCH_TIMEOUT_MS = 3500;
const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './src/glossary.js',
  './src/locale-runtime.js',
  './src/locale-ja.js',
  './src/locale-ko.js',
  './src/locale-zh-hans.js',
  './src/horizon-data.js',
  './src/geo-catalog.js',
  './src/aurora-physics.js',
  './src/space-weather-parsers.js',
  './src/weather-assimilation.js',
  './src/verdict-copy.js',
  './src/aurora-engine.js',
  './src/charts.js',
  './src/storage.js',
  './src/i18n.js',
  './src/data-client.js',
  './src/analytics.js',
  './src/copy-formatters.js',
  './src/share-card.js',
  './src/spot-live.js',
  './src/verification-page.js',
  './src/standby-hud.js',
  './src/trip-watchlist.js',
  './src/trust-sheet.js',
  './src/app.js',
  './manifest.json',
  './icon.svg',
  './apple-touch-icon.png',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => Promise.all(
        SHELL_ASSETS.map(url => fetch(new Request(url, { cache: 'reload' })).then(res => {
          if (!res.ok) throw new Error(`Shell asset HTTP ${res.status}: ${url}`);
          return cache.put(url, res);
        }))
      ))
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys
          .filter(k => k.startsWith(CACHE_PREFIX) && k !== CACHE_NAME)
          .map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function fetchWithTimeout(req, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  return fetch(req, { signal: ctrl.signal }).finally(() => clearTimeout(timer));
}

// Atomic versioned app-shell SW:
// - Root HTML + static shell (.js/.css/.svg/.png/.json) ALWAYS serve from the same atomic CACHE_NAME
//   so a deploy NEVER mixes new index.html with stale styles.css / src/app.js (zero split-brain UI!).
// - /spots/* SEO pages and /verification/* rolling daily JSON serve network-first (never frozen in shell cache!).
// - Never intercepts third-party live APIs (NOAA, MET Norway, Open-Meteo, Windy, sky cams).
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isNav = req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html');
  const isSpotsPage = url.pathname.includes('/spots/');
  const isVerificationJson = url.pathname.includes('/verification/');

  if (isVerificationJson) {
    // Rolling daily independent verification JSON: ALWAYS network-first with cache fallback
    event.respondWith(
      fetchWithTimeout(new Request(req, { cache: 'no-cache' }), FETCH_TIMEOUT_MS)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(CACHE_NAME).then(c => c.put(req, copy)).catch(() => {}));
          }
          return res;
        })
        .catch(() => caches.open(CACHE_NAME).then(c => c.match(req, { ignoreSearch: true })).then(hit => hit || new Response('', { status: 503, statusText: 'Offline' })))
    );
    return;
  }

  if (isNav) {
    if (isSpotsPage) {
      // Let static SEO landing pages pass through network-first under their own URL (never overwrite ./index.html!)
      event.respondWith(
        fetchWithTimeout(req, FETCH_TIMEOUT_MS)
          .catch(() => caches.open(CACHE_NAME).then(c => c.match(req, { ignoreSearch: true })).then(hit => hit || new Response('Offline', { status: 503, statusText: 'Offline' })))
      );
      return;
    }
    // Atomic app-shell cache-first: guarantees index.html matches the exact styles.css & src/*.js in CACHE_NAME
    event.respondWith(
      caches.open(CACHE_NAME).then(cache =>
        cache.match('./index.html').then(hit => {
          if (hit) return hit;
          return fetchWithTimeout(req, FETCH_TIMEOUT_MS)
            .then(res => {
              if (res && res.ok) event.waitUntil(cache.put('./index.html', res.clone()).catch(() => {}));
              return res;
            })
            .catch(() => new Response('Offline', { status: 503, statusText: 'Offline' }));
        })
      )
    );
    return;
  }

  // Static versioned shell assets: serve from atomic CACHE_NAME (zero 10s blackhole stalls, zero version skew)
  event.respondWith(
    caches.open(CACHE_NAME).then(cache =>
      cache.match(req, { ignoreSearch: true }).then(cached => {
        if (cached) return cached;
        return fetchWithTimeout(req, FETCH_TIMEOUT_MS)
          .then(res => {
            if (res && res.ok) event.waitUntil(cache.put(req, res.clone()).catch(() => {}));
            return res;
          })
          .catch(() => new Response('', { status: 503, statusText: 'Offline' }));
      })
    )
  );
});
