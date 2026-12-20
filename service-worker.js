const CACHE_VERSION = 'v1.0.0';
const SHELL_CACHE_NAME = `nikhil-transports-shell-${CACHE_VERSION}`;

// Populated automatically by the production build; dev mode falls back to runtime caching of app-shell assets.
self.__PRECACHE_URLS__ = [];

const FALLBACK_SHELL_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  const urlsToCache =
    Array.isArray(self.__PRECACHE_URLS__) && self.__PRECACHE_URLS__.length > 0
      ? self.__PRECACHE_URLS__
      : FALLBACK_SHELL_URLS;

  event.waitUntil(
    caches
      .open(SHELL_CACHE_NAME)
      .then((cache) => cache.addAll(urlsToCache))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) =>
        Promise.all(
          cacheNames
            .filter((name) => name.startsWith('nikhil-transports-shell-') && name !== SHELL_CACHE_NAME)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  const { request } = event;

  if (request.method !== 'GET') {
    return;
  }

  let requestUrl;
  try {
    requestUrl = new URL(request.url);
  } catch {
    return;
  }

  if (requestUrl.origin !== self.location.origin) {
    return;
  }

  // Never intercept or cache blob/data URLs or sensitive runtime exports/backups.
  if (
    requestUrl.protocol === 'blob:' ||
    requestUrl.protocol === 'data:' ||
    requestUrl.pathname.includes('/export/') ||
    requestUrl.pathname.includes('/backup/')
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html', { ignoreSearch: true }).then((cached) => {
        if (cached) {
          return cached;
        }
        return fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              const copy = response.clone();
              caches.open(SHELL_CACHE_NAME).then((cache) => cache.put('./index.html', copy));
            }
            return response;
          })
          .catch(() =>
            caches.match('./', { ignoreSearch: true }).then(
              (rootCached) =>
                rootCached ||
                new Response(
                  '<!doctype html><html><body><h2>Nikhil Transports is offline</h2><p>App shell cache is unavailable. Reconnect once to cache the app.</p></body></html>',
                  { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
                )
            )
          );
      })
    );
    return;
  }

  // Cache-first for static app-shell assets (JS, CSS, fonts, icons, manifest) with offline resilience.
  event.respondWith(
    caches.match(request).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.ok && networkResponse.type === 'basic') {
            const responseClone = networkResponse.clone();
            caches.open(SHELL_CACHE_NAME).then((cache) => {
              cache.put(request, responseClone);
            });
          }
          return networkResponse;
        })
        .catch(() =>
          caches.match(request, { ignoreSearch: true }).then(
            (fallbackMatch) =>
              fallbackMatch ||
              new Response('Offline resource unavailable.', {
                status: 503,
                statusText: 'Service Unavailable',
                headers: { 'Content-Type': 'text/plain; charset=utf-8' }
              })
          )
        );
    })
  );
});
