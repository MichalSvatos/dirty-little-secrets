/* ============================================================
 * Dirty Little Secrets — service worker
 *
 * The app is a fully static shell (no APIs, no external assets),
 * so the whole offline story is: precache everything on install.
 *
 * Strategy:
 *   - navigation + assets:  cache-first, network fallback
 *   - preferences.json:     network-first so config edits land
 *                            immediately; the precached copy is
 *                            the offline fallback
 *
 * Bump CACHE_VERSION when the precached set changes to push the
 * new shell to already-installed clients (old caches are deleted
 * on activate).
 * ============================================================ */

const CACHE_VERSION = 'v1.5.5';

const PRECACHE = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './manifest.webmanifest',
  './preferences.json',
  './strings.json',
  './assets/fonts/vegan-style.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(PRECACHE))
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Navigations: fresh page first, cached shell when offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then((c) => c.put(request, copy));
        return res;
      }).catch(() => caches.match('./index.html'))
    );
    return;
  }

  // preferences.json: network-first, cache fallback.
  if (url.pathname.endsWith('preferences.json')) {
    event.respondWith(
      fetch(request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then((c) => c.put(request, copy));
        return res;
      }).catch(() => caches.match(request))
    );
    return;
  }

  // Everything else: cache-first, then network (and cache the result).
  event.respondWith(
    caches.match(request).then((cached) =>
      cached ||
      fetch(request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE_VERSION).then((c) => c.put(request, copy));
        return res;
      })
    )
  );
});
