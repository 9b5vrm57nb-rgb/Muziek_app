// Eerst het netwerk, zodat updates meteen verschijnen; de cache is er voor offline openen.
// Alleen bestanden van de app zelf: muziek en hoezen lopen hier niet langs.
const CACHE = 'groef-3';
const SHELL = ['./', 'style.css', 'js/app.js', 'js/api.js', 'js/player.js', 'js/store.js', 'js/yt.js', 'js/offline.js', 'icons/icon.svg', 'manifest.webmanifest',
  'fonts/gabarito-latin-wght-normal.woff2', 'fonts/gabarito-latin-ext-wght-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('groef-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(e.request, copy))); }
    return r;
  }).catch(async () => (await caches.match(e.request, { ignoreSearch: true })) || Response.error()));
});
