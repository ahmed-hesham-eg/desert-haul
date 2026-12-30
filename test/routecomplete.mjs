// Route complete: does the end of the road give a way out and a summary?
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT = '/workspace/tp-clean2';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]); const f = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); s.end('nf'); return; }
  s.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(s); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await p.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 90000 });
const go = await p.evaluate(() => { const r = document.getElementById('go').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.click(go.x, go.y);
await p.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });
// put the rig at the last metre of the road rather than driving 2 km in software GL
await p.evaluate(() => { const t = window.__truck; t.pos.z = 1999.4; t.odometer = 2140; t.speed = 12; });
await p.waitForFunction('window.__ROUTE_DONE === true', { timeout: 30000 });
await new Promise((r) => setTimeout(r, 600));
const shown = await p.evaluate(() => ({ done: window.__ROUTE_DONE, panelOn: document.getElementById('done').classList.contains('on'),
  stats: document.getElementById('doneStats').textContent, speed: +window.__STATS.speed.toFixed(2),
  distance: Math.round(window.__STATS.distance), btn: !!document.getElementById('doneAgain') }));
await p.screenshot({ path: '/tmp/route-done.png' });
const btn = await p.evaluate(() => { const r = document.getElementById('doneAgain').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.click(btn.x, btn.y);
await new Promise((r) => setTimeout(r, 500));
const after = await p.evaluate(() => ({ done: window.__ROUTE_DONE, panelOn: document.getElementById('done').classList.contains('on'),
  distance: Math.round(window.__STATS.distance), speed: +window.__STATS.speed.toFixed(2), playing: window.__LOOP.playing }));
await new Promise((r) => setTimeout(r, 800));
const moving = await p.evaluate(() => ({ distance: Math.round(window.__STATS.distance), playing: window.__LOOP.playing }));
console.log(JSON.stringify({ shown, after, moving }, null, 1));
await b.close(); srv.close();
