self.__PRECACHE__ = ["./assets/index-BR26GRsA.css","./assets/index-DP2tTAJp.js","./assets/index-dC2rLTjK.js","./assets/node.browser-CfQvcoNG.js","./assets/node.browser-CIvHRQXq.js","./icon-192.png","./icon-512.png","./icon-maskable-512.png","./icon.svg","./manifest.webmanifest","./data/cefr.json","./data/lexicon.json"];
self.__VERSION__ = 'mxadlqz3';
// Service worker: makes the app work offline.
// The build replaces self.__PRECACHE__ with the list of all generated files.
const PRECACHE = self.__PRECACHE__ || [];
const VERSION = self.__VERSION__ || 'dev';
const CACHE = `my-english-${VERSION}`;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(['./', './index.html', ...PRECACHE])).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('my-english-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // e.g. the optional Claude API – never cached

  if (req.mode === 'navigate') {
    // network first so updates arrive, cached app shell when offline
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html', { ignoreVary: true })),
    );
    return;
  }
  // hashed build assets: cache first
  event.respondWith(
    // ignoreVary: module scripts send an Origin header that the precache request did not have
    caches.match(req, { ignoreVary: true }).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        }),
    ),
  );
});
