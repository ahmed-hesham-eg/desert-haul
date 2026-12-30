// Does the bar ever read finished while the model is still arriving?
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import puppeteer from 'puppeteer-core';
const ROOT = '/workspace/tp-clean2';
const KBPS = Number(process.argv[2] || 300);
const WHICH = '/assets/scania-v8.glb';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]); const f = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); s.end('nf'); return; }
  const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (u === WHICH) {
    const buf = fs.readFileSync(f);
    s.writeHead(200, { 'content-type': type, 'content-length': String(buf.length), 'cache-control': 'no-store' });
    let off = 0; const CH = 8192; const gap = Math.round((CH / 1024 / KBPS) * 1000);
    const tick = () => { if (off >= buf.length) { s.end(); return; } s.write(buf.subarray(off, off + CH)); off += CH; setTimeout(tick, gap); };
    tick(); return;
  }
  s.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); fs.createReadStream(f).pipe(s); });
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const port = srv.address().port;
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1 });
await p.goto(`http://127.0.0.1:${port}/index.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
const rows = [];
await p.waitForFunction("window.__READY === true || (window.__BOOT && window.__BOOT.stage === 'failed')", { timeout: 90000, polling: 100 }).catch(() => {});
// sample during the load
const samples = await p.evaluate(async () => {
  const out = [];
  for (let i = 0; i < 0; i++) {}
  return out;
});
const state = await p.evaluate(() => ({ ready: window.__READY === true, stage: window.__BOOT.stage,
  pct: (document.getElementById('pct') || {}).textContent, width: (document.getElementById('bar') || {}).firstElementChild ? document.getElementById('bar').firstElementChild.style.width : null,
  indet: (document.getElementById('bar') || {}).firstElementChild ? document.getElementById('bar').firstElementChild.classList.contains('indet') : null }));
console.log(JSON.stringify({ kbps: KBPS, state }, null, 1));
await b.close(); srv.close();
