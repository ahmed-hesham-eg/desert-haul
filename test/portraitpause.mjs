// Portrait must PAUSE the world: the rotate hint used to sit over a rig still doing 112 km/h.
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
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await p.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 90000 });
const go = await p.evaluate(() => { const r = document.getElementById('go').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.click(go.x, go.y);
await p.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });
// get it moving without relying on the slow software render loop: step the truck directly
await p.evaluate(() => { const t = window.__truck; t.speed = 31; if (t.dl) t.dl.v = 31; });
await new Promise((r) => setTimeout(r, 900));
const before = await p.evaluate(() => ({ speed: +window.__STATS.speed.toFixed(2), dist: +window.__STATS.distance.toFixed(1), z: +window.__truck.pos.z.toFixed(2) }));
await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await new Promise((r) => setTimeout(r, 1500));
const during = await p.evaluate(() => ({ speed: +window.__STATS.speed.toFixed(2), dist: +window.__STATS.distance.toFixed(1), z: +window.__truck.pos.z.toFixed(2),
  rotateOn: document.getElementById('rotate').classList.contains('on') }));
await new Promise((r) => setTimeout(r, 1200));
const still = await p.evaluate(() => ({ speed: +window.__STATS.speed.toFixed(2), dist: +window.__STATS.distance.toFixed(1), z: +window.__truck.pos.z.toFixed(2) }));
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await new Promise((r) => setTimeout(r, 1500));
const after = await p.evaluate(() => ({ speed: +window.__STATS.speed.toFixed(2), dist: +window.__STATS.distance.toFixed(1), z: +window.__truck.pos.z.toFixed(2),
  rotateOn: document.getElementById('rotate').classList.contains('on') }));
console.log(JSON.stringify({ before, during, still, after }, null, 1));
await b.close(); srv.close();
