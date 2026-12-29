const CACHE = 'desert-haul-v4';
const CORE = [
  './', './index.html', './bundle.js', './manifest.webmanifest',
  './assets/icon-192.png', './assets/icon-512.png', './assets/sky.jpg',
  './assets/semi.glb', './assets/cab-interior.glb', './assets/scania-final.glb',
  './assets/engine.ogg', './assets/tyre.ogg', './assets/air.ogg',
  './assets/asp_d.webp', './assets/asp_n.webp', './assets/asp_a.webp',
  './assets/sand_d.webp', './assets/sand_n.webp', './assets/sand_r.webp'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const isDoc = url.pathname.endsWith('/') || url.pathname.endsWith('index.html') || url.pathname.endsWith('bundle.js')
    || url.pathname.endsWith('.css') || url.pathname.endsWith('.js');
  if (isDoc) {
    e.respondWith(fetch(e.request).then((r) => {
      const c = r.clone();
      caches.open(CACHE).then((x) => x.put(e.request, c));
      return r;
    }).catch(() => caches.match(e.request).then((h) => h || caches.match('./index.html'))));
    return;
  }
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((r) => {
    if (r.ok) { const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); }
    return r;
  })));
});
