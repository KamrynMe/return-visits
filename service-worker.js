// Bump CACHE on every deploy.
const CACHE = 'rv-v0.2.5';
const ASSETS = ['./', 'index.html', 'manifest.json', 'css/styles.css', 'js/app.js', 'js/storage.js', 'js/territory.js',
  'vendor/leaflet.js', 'vendor/leaflet.css', 'icons/icon-192.png', 'icons/icon-512.png'];
const TILES = 'rv-tiles-v1';
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS))); self.skipWaiting(); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== TILES).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname.endsWith('planninglabs.nyc')) return; // address lookups: always live
  if (url.hostname === 'tile.openstreetmap.org') {
    // map tiles: cache what you've seen so the territory map works with a weak signal
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    }));
    return;
  }
  if (url.origin === location.origin && url.pathname.endsWith('version.json')) return; // always live
  if (url.origin === location.origin) {
    // App files: network first so updates show up on the next open; cache when offline.
    e.respondWith(fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true })));
  }
});
