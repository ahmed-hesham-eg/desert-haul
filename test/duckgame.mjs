// The duck, measured IN THE RUNNING GAME: sample the audio graph across a real brake release.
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
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage();
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await p.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 90000 });
const go = await p.evaluate(() => { const r = document.getElementById('go').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.click(go.x, go.y);
await p.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });
// throttle on for a moment so the engine is loaded and the truck is moving
const gas = await p.evaluate(() => { const r = document.getElementById('gas').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
const brake = await p.evaluate(() => { const r = document.getElementById('brake').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.move(gas.x, gas.y); await p.mouse.down();
await new Promise((r) => setTimeout(r, 2500));
await p.mouse.up();
await new Promise((r) => setTimeout(r, 200));
console.error('PROBE ' + JSON.stringify(await p.evaluate(() => ({ started: window.__STATS.started, speed: +window.__STATS.speed.toFixed(2), fps: window.__STATS.fps ? +window.__STATS.fps.toFixed(2) : null, audioFrames: window.__audioDbg().frames, loop: window.__LOOP, ctx: window.__audioDbg().ctxState, docHidden: document.hidden }))));
// sample continuously across the release: the interval runs in the page while the brake is
// pressed from outside, so the duck window is captured rather than missed
const sampling = p.evaluate(async () => {
  const out = [];
  const t0 = performance.now();
  const iv = setInterval(() => { const d = window.__audioDbg();
    out.push({ ms: Math.round(performance.now() - t0), engine: d.engine, duck: d.mix.duck, base: d.mix.base, dt0: d.mix.dt0, frames: d.frames, live: d.dt0live,
      target: d.mix.target, ctxTime: d.ctxTime, duckStart: d.duckStart, flag: d.duck }); }, 12);
  await new Promise((r) => setTimeout(r, 1400));
  clearInterval(iv);
  return out;
});
await new Promise((r) => setTimeout(r, 200));
await p.mouse.move(brake.x, brake.y); await p.mouse.down();
const rows = await sampling;
await p.mouse.up();
const idx = rows.findIndex((r) => r.duckStart !== null);
const lowest = rows.reduce((a, r) => (r.engine !== null && (a === null || r.engine < a.engine) ? r : a), null);
const before = idx > 0 ? rows[Math.max(0, idx - 3)] : null;
console.log(JSON.stringify({ releaseAt: idx >= 0 ? rows[idx].ms : null,
  window: idx >= 0 ? rows.slice(idx, idx + 26).map((r) => ({ ms: r.ms, eng: r.engine, dk: r.duck, dt0: r.dt0, frames: r.frames, live: r.live })) : null,
  before, lowestEngine: lowest, rows: rows.length }, null, 1));
await b.close(); srv.close();
