// CampusBook service worker.
//
// What it caches: the app's own files (HTML, CSS, JS, icons, space data), so
// the directory and maps open without a connection.
// What it never caches: anything from Supabase. Request statuses always come
// from the shared system (or from the app's own clearly-dated copy), never
// from this cache — so the service worker can't show a stale "Confirmed".
//
// Strategy: network first (you always get the newest app when online), falling
// back to the cache when offline or when the network is slower than 4 seconds.

const CACHE = 'campusbook-v2';
const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/app.js',
  './js/api.js',
  './js/api-demo.js',
  './js/api-supabase.js',
  './js/config.js',
  './js/errors.js',
  './js/html.js',
  './js/icons.js',
  './js/map.js',
  './js/rules.js',
  './js/spaces.js',
  './js/time.js',
  './vendor/supabase.js',
  './icons/icon.svg',
  './icons/icon-32.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(SHELL.map((u) => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // Supabase etc. go straight to the network

  event.respondWith(networkFirst(req, req.mode === 'navigate'));
});

async function networkFirst(req, isPage) {
  const cache = await caches.open(CACHE);
  const network = fetch(req)
    .then((res) => {
      if (res.ok) cache.put(isPage ? './index.html' : req, res.clone());
      return res;
    })
    .catch(() => null);

  const timeout = new Promise((resolve) => setTimeout(() => resolve(null), 4000));
  const fast = await Promise.race([network, timeout]);
  if (fast) return fast;

  const cached = await cache.match(isPage ? './index.html' : req, { ignoreSearch: isPage });
  if (cached) return cached;
  const late = await network;
  return late || new Response('Offline and not cached yet.', { status: 503, headers: { 'Content-Type': 'text/plain' } });
}
