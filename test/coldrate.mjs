// Cold-load rate: N fresh contexts, fresh cache each time, ?cb= unique so nothing is a hit.
//   node test/coldrate.mjs [dir] [attempts]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = process.argv[2] || '/workspace/tp-clean';
const N = Number(process.argv[3] || 8);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const rows = [];
for (let i = 1; i <= N; i++) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const t0 = Date.now();
  let row = { n: i, outcome: 'timeout', ms: null };
  try {
    await page.goto(`http://127.0.0.1:${port}/index.html?cb=${Date.now()}${i}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction("window.__READY === true || (window.__BOOT && (window.__BOOT.stage === 'failed' || window.__BOOT.stage === 'stalled'))", { timeout: 90000, polling: 100 });
    const st = await page.evaluate(() => ({ ready: window.__READY === true, stage: window.__BOOT.stage, err: window.__BOOT.err, texFailed: window.__BOOT.texFailed || null }));
    row = { n: i, outcome: st.ready ? 'ready' : st.stage, ms: Date.now() - t0, err: st.err, texFailed: st.texFailed };
  } catch (e) {
    row = { n: i, outcome: 'no-state', ms: Date.now() - t0, err: String(e.message).slice(0, 120) };
  }
  row.errs = errs.slice(0, 2);
  rows.push(row);
  await ctx.close();
}
const ok = rows.filter((r) => r.outcome === 'ready');
const ms = ok.map((r) => r.ms).sort((a, b) => a - b);
console.log(JSON.stringify({ attempts: rows.length, ready: ok.length, minMs: ms[0], medianMs: ms[Math.floor(ms.length / 2)], maxMs: ms[ms.length - 1], anyTexFailed: rows.some((r) => r.texFailed), rows }, null, 1));
await browser.close();
server.close();
