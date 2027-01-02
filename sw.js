// THE VERSION STRING IS THE DEPLOY'S OWN HANDLE ON THIS CACHE, and it has to be bumped on
// every deploy: activate() deletes every cache whose name is not this one, so a new string is
// what turns a returning player's stale copy into a fresh precache. THIS FILE IS THE SOURCE -
// build.sh copies it to sw.js, so an edit made to the root sw.js is thrown away by the next
// build and never ships. That is how v150 was written, deployed and lost.
// THE PRECACHE RUNS ONE TO TWO LOADS BEHIND, ON PURPOSE, AND IT IS NOT A BUG. A returning player
// gets the served build on the very next load, because the document and the JS are network-first
// with no-cache. What lags is this cache: the running worker has to notice the new sw.js, install,
// activate and then precache, which lands on the load after that. Measured on the v159 deploy in a
// profile that was on v158: load 1 served the previous stamp, load 2 served the new one, and the
// cache name caught up within the next load or two with no manual clearing. Do not "fix" it by
// forcing skipWaiting to reload the page - a build that swaps under a running game is worse than a
// cache that is one deploy old, and the game's own rule refuses exactly that (safeToReload).
const CACHE = 'desert-haul-v194';   // v168: the dash lamp - one point light with falloff over the panel, and roughness 0.6 / metalness 0.08 on Object_17  // v166: the stack rebuilt at his sizes in the free band, E5 unburied, and the brightness rule on top - nothing brighter than the instrument face  // v165: the stack brightness pass - nothing in it brighter than the instrument face; E1 unmirrored, E6 and E3 and E4 dark with one bright edge  // v164: the dash stack comes out from behind the surface - sign flip, six measured offsets, E1 canvas redrawn at display size, E6 as a 5.4 x 12.1 cm band, cluster moved clear of the rim; E5 held buried  // v160: the build rule in one place, and the heal at the end of a run   // v159: the condition trace and run identity   // v158: the shop polish pass   // v157: the worker's update check bypasses the HTTP cache   // v156: the interior trim hidden from the first frame   // v155: the shop's final pass   // v154: the shop screen   // v153: speed, road-holding and lean-ratio assertions   // v152: the two 80 m rail breaks trimmed to gap width   // v151: the two-copy cab note   // v150: rail gaps, and the
                                    // doc fetch revalidates   // v149: dash face
// Everything here must be a file the build actually requests. air.ogg was retired but stayed in
// this list, and cache.addAll is all-or-nothing: that one 404 rejected the whole install, so the
// worker never registered, there was no offline play, no installable PWA, and the air release
// was never cached either. cab-interior.glb was listed at 1.1 MB and is never requested at boot.
const CORE = [
  './', './index.html', './bundle.js', './manifest.webmanifest',
  './assets/icon-192.png', './assets/icon-512.png', './assets/sky.jpg',
  // the two big models are NOT precached: they are fetched on every boot anyway and the fetch
  // handler below caches them on the way through, so precaching them only makes the worker
  // race the boot for bandwidth on a slow connection - which is what a texture deadline
  // firing at 11% on the preview looked like.
  './assets/engine.ogg', './assets/tyre.ogg',
  './assets/brake-air-release.ogg', './assets/brake-squeal-loop.ogg', './assets/tyre-scrub.ogg',
  './assets/wind-hiss-loop.ogg', './assets/air-leak.ogg', './assets/air-compressor.ogg',
  './assets/asp_d.webp', './assets/asp_n.webp', './assets/asp_a.webp',
  './assets/sand_d.webp', './assets/sand_n.webp', './assets/sand_r.webp'
];
self.addEventListener('install', (e) => {
  // one entry at a time, each allowed to fail: a single missing file must cost that file, not
  // the whole worker. addAll rejects on the first 404 and takes everything with it.
  e.waitUntil((async () => {
    const c = await caches.open(CACHE);
    const results = await Promise.all(CORE.map((u) => c.add(u).then(() => null).catch((err) => u + ': ' + err.message)));
    const failed = results.filter(Boolean);
    if (failed.length) console.warn('[sw] precache missed ' + failed.length + ' of ' + CORE.length, failed);
    await self.skipWaiting();
  })());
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
    // NO-CACHE, NOT THE BROWSER'S COPY. QA proved that after a deploy a normal navigation still
    // loaded the previous bundle: this handler was already network-first, but fetch() honours the
    // HTTP cache by default, and GitHub Pages sends index.html with a max-age, so the "network"
    // answer was the browser's stale HTML pointing at the old stamp. no-cache still revalidates
    // with the server (cheap, 304 when nothing changed) and never returns a stale document.
    e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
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
