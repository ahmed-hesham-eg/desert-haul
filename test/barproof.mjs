// When does the bar read 100%, and when does the last model actually finish? One cold load.
//   node test/barproof.mjs [url]   (default: the local tree)
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const LIVE = process.argv[2] || null;
const ROOT = '/workspace/tp-clean2';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
let srv = null, port = 0;
if (!LIVE) {
  srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]); const f = path.join(ROOT, u === '/' ? '/index.html' : u);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); s.end('nf'); return; }
    s.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(s); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  port = srv.address().port;
}
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await b.createBrowserContext();
const p = await ctx.newPage();
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1 });
const url = LIVE ? `${LIVE}?cb=${Date.now()}` : `http://127.0.0.1:${port}/index.html?cb=${Date.now()}`;
const t0 = Date.now();
await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
const samples = await p.evaluate(async () => {
  const out = [];
  const start = performance.now();
  const read = () => { const el = document.getElementById('pct'); return el ? el.textContent : ''; };
  for (;;) {
    const txt = read();
    out.push({ ms: Math.round(performance.now() - start), txt });
    if (window.__READY === true) break;
    if (performance.now() - start > 60000) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const glb = performance.getEntriesByType('resource').filter((r) => /\.glb/.test(r.name))
    .map((r) => ({ f: r.name.split('/').pop().split('?')[0], end: Math.round(r.responseEnd) }));
  return { out, glb, readyAt: Math.round(performance.now() - start) };
});
const first100 = samples.out.find((s) => s.txt.startsWith('100'));
const lastGlb = samples.glb.reduce((a, g) => (a === null || g.end > a.end ? g : a), null);
console.log(JSON.stringify({ target: LIVE || 'local', readyAt: samples.readyAt,
  barReads100At: first100 ? first100.ms : null, lastModelEndsAt: lastGlb ? lastGlb.end : null,
  gapMs: first100 && lastGlb ? first100.ms - lastGlb.end : null, glb: samples.glb }, null, 1));
await b.close(); if (srv) srv.close();
