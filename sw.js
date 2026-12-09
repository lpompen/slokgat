// Cache-first voor de app-bestanden. CACHE_VERSIE moet gelijk blijven aan VERSION in js/versie.js.
const CACHE_VERSIE = 'slokgat-2.2.0';
const FILES = ['./', './index.html', './style.css', './manifest.webmanifest', './icon.svg', './icon-180.png', './icon-512.png',
  './js/main.js', './js/ui.js', './js/sim.js', './js/levels.js', './js/opslag.js', './js/view3d.js', './js/audio.js', './js/versie.js', './js/samen.js', './js/net.js',
  './js/vendor/three.module.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE_VERSIE)
  .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys()
  .then(keys => Promise.all(keys.filter(k => k.startsWith('slokgat-') && k !== CACHE_VERSIE).map(k => caches.delete(k))))
  .then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== self.location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => hit || fetch(e.request)));
});
