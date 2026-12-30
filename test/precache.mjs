// What does the v18 precache actually cost on a first visit? Loads live cold, waits for the
// worker to take control, then reads the real bytes stored in the cache and the page's own
// transfer totals.
import puppeteer from 'puppeteer-core';
const URL0 = process.argv[2] || 'https://ahmed-hesham-eg.github.io/desert-haul/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await b.createBrowserContext();
const p = await ctx.newPage();
await p.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const t0 = Date.now();
await p.goto(`${URL0}?cb=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 90000 });
const readyMs = Date.now() - t0;
const page = await p.evaluate(() => {
  const res = performance.getEntriesByType('resource');
  const by = {};
  for (const r of res) { const k = r.name.split('/').pop().split('?')[0] || 'doc'; by[k] = (by[k] || 0) + (r.transferSize || 0); }
  const total = res.reduce((a, r) => a + (r.transferSize || 0), 0);
  return { count: res.length, total, top: Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 8) };
});
// wait for the worker to install and claim
let sw = null;
try {
  await p.waitForFunction('navigator.serviceWorker.controller !== null', { timeout: 40000, polling: 250 });
  sw = await p.evaluate(async () => {
    const keys = await caches.keys();
    const c = await caches.open(keys[0]);
    const reqs = await c.keys();
    const rows = [];
    for (const r of reqs) { const m = await c.match(r); const bl = m ? await m.blob() : null; rows.push({ u: new URL(r.url).pathname, bytes: bl ? bl.size : 0 }); }
    rows.sort((a, b) => b.bytes - a.bytes);
    const sum = (f) => rows.filter(f).reduce((a, r) => a + r.bytes, 0);
    return { cache: keys[0], entries: rows.length, totalBytes: rows.reduce((a, r) => a + r.bytes, 0),
      audioBytes: sum((r) => r.u.endsWith('.ogg')), textureBytes: sum((r) => r.u.endsWith('.webp') || r.u.endsWith('.jpg')),
      codeBytes: sum((r) => r.u.endsWith('.js') || r.u.endsWith('.html') || r.u.endsWith('.webmanifest') || r.u.endsWith('.png') || r.u.endsWith('/')),
      modelBytes: sum((r) => r.u.endsWith('.glb')), rows };
  });
} catch (e) { sw = { error: String(e.message).slice(0, 120) }; }
console.log(JSON.stringify({ readyMs, page, sw }, null, 1));
await b.close();
