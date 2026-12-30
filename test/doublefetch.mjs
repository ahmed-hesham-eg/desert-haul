// One cold load: how many times is each GLB fetched, how many bytes total, and do both
// consumers (body + cab) still get a complete model?
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT = '/workspace/tp-clean2';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const SERVED = {};   // bytes actually written per path: the wire count, not the browser's view
const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]); const f = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); s.end('nf'); return; }
  s.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  const k = u.split('/').pop() || 'doc'; SERVED[k] = SERVED[k] || { n: 0, bytes: 0 }; SERVED[k].n++;
  fs.createReadStream(f).on('data', (c) => { SERVED[k].bytes += c.length; }).pipe(s); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await b.createBrowserContext();
const p = await ctx.newPage();
const reqs = [];
p.on('request', (r) => reqs.push(r.url().split('?')[0].split('/').pop()));
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const t0 = Date.now();
await p.goto(`http://127.0.0.1:${port}/index.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 90000 });
const readyMs = Date.now() - t0;
const perf = await p.evaluate(() => {
  const res = performance.getEntriesByType('resource');
  const by = {};
  for (const r of res) { const k = r.name.split('/').pop().split('?')[0] || 'doc'; by[k] = by[k] || { n: 0, bytes: 0 }; by[k].n++; by[k].bytes += (r.transferSize || 0); }
  return { total: res.reduce((a, r) => a + (r.transferSize || 0), 0), by };
});
const go = await p.evaluate(() => { const r = document.getElementById('go').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.click(go.x, go.y);
await p.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });
await new Promise((r) => setTimeout(r, 1200));
const chase = await p.evaluate(() => ({ calls: window.__STATS.calls, tris: window.__STATS.tris, cam: window.__STATS.camMode }));
await p.screenshot({ path: '/tmp/df-chase.png' });
await p.keyboard.press('c');
await new Promise((r) => setTimeout(r, 1200));
const cockpit = await p.evaluate(() => ({ calls: window.__STATS.calls, tris: window.__STATS.tris, cam: window.__STATS.camMode }));
await p.screenshot({ path: '/tmp/df-cockpit.png' });
const counts = reqs.reduce((a, k) => (a[k] = (a[k] || 0) + 1, a), {});
console.log(JSON.stringify({ readyMs, glbRequests: Object.fromEntries(Object.entries(counts).filter(([k]) => k.endsWith('.glb'))),
  bytes: { total: perf.total, scania: perf.by['scania-v8.glb'], semi: perf.by['semi.glb'], trailer: perf.by['semi_trailer_v2.glb'] },
  chase, cockpit, served: { total: Object.values(SERVED).reduce((a, v) => a + v.bytes, 0), glb: Object.fromEntries(Object.entries(SERVED).filter(([k]) => k.endsWith('.glb'))) } }, null, 1));
await b.close(); srv.close();
