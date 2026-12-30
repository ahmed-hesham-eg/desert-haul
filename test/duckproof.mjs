// Proof the release ducks the engine: drive the SAME update() the game loop calls at a fixed
// 60 Hz (the render loop is ~5 fps in software GL, so the loop itself cannot sample a 350 ms
// envelope), fire the release on the brake's rising edge, and record the engine gain node.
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
await p.waitForFunction('window.__audioDbg && window.__audioDbg().engine !== null && window.__audioDbg().mix !== null', { timeout: 30000 });
const out = await p.evaluate(async () => {
  const a = window.__audio;
  const rows = [];
  const tick = () => { const d = window.__audioDbg(); rows.push({ t: d.ctxTime, g: d.effective, engine: d.engine, duck: d.duckGain }); };
  for (let i = 0; i < 30; i++) { a.update(1400, 0.6, 15, undefined, 0); tick(); await new Promise((r) => setTimeout(r, 16)); }
  const released = window.__audioDbg().ctxTime;
  for (let i = 0; i < 45; i++) { a.update(1400, 0.6, 15, undefined, 1); tick(); await new Promise((r) => setTimeout(r, 16)); }
  for (let i = 0; i < 20; i++) { a.update(1400, 0.6, 15, undefined, 0); tick(); await new Promise((r) => setTimeout(r, 16)); }
  return { released, rows, dbg: window.__audioDbg() };
});
const pre = out.rows.filter((r) => r.t < out.released).slice(-6);
const base = pre.reduce((a, r) => a + r.g, 0) / pre.length;
const during = out.rows.filter((r) => r.t >= out.released && r.t < out.released + 0.36);
const after = out.rows.filter((r) => r.t > out.released + 0.52).slice(-5);
const minG = during.reduce((a, r) => (a === null || r.g < a.g ? r : a), null);
const db = (x) => +(20 * Math.log10(x / base)).toFixed(1);
console.log(JSON.stringify({
  baseGain: +base.toFixed(4),
  minDuringDuck: +minG.g.toFixed(4), minAtMs: Math.round((minG.t - out.released) * 1000), minDb: db(minG.g),
  endOfWindow: +during[during.length - 1].g.toFixed(4), endDb: db(during[during.length - 1].g),
  recovered: +((after.reduce((a, r) => a + r.g, 0)) / after.length).toFixed(4),
  duckFieldAtMin: minG.duck,
  samples: out.rows.filter((r) => r.t >= out.released - 0.05 && r.t < out.released + 0.60).map((r) => ({ ms: Math.round((r.t - out.released) * 1000), g: r.g, duck: r.duck })),
  tail: out.rows.slice(-10).map((r) => ({ ms: Math.round((r.t - out.released) * 1000), g: r.g, eng: r.engine, duck: r.duck })),
}, null, 1));
await b.close(); srv.close();
