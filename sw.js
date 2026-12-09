/**
 * Cosmic Billiards service worker.
 *
 * The whole game is static: precaching the shell, every bundled asset and the
 * supplied icons/logo makes it playable offline after the first visit. The
 * soundtrack streams from the CDN and is intentionally outside the cache.
 * Bump CACHE_VERSION whenever the shipped files change (a new build always
 * does); activate() deletes caches from older versions.
 *
 * The PRECACHE marker is replaced by vite.config.js during `npm run build` with
 * the real contents of dist — bundling hashes file names, so the list cannot be
 * maintained by hand. Bump CACHE_VERSION after changing shipped media.
 *
 * Navigation is network-first so a new deployment is picked up immediately,
 * with the cached shell as the offline fallback. Hashed bundles and media are
 * cache-first, which is safe because their URLs change with every build.
 */

const CACHE_VERSION = 'v8';
const CACHE_NAME = `cosmic-billiards-${CACHE_VERSION}`;

const PRECACHE = ['__PRECACHE__'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE))
      // A new worker takes over immediately; the page reloads itself once,
      // guarded in src/main.js so the first install does not loop.
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith('cosmic-billiards-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      ))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(() => caches.match('./index.html')),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    }),
  );
});
