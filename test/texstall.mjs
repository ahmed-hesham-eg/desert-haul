// Does a slow texture kill the boot? Serves every file normally except one texture, which is
// trickled at a fixed rate so the download takes longer than the old fixed 8 s deadline.
//   node test/texstall.mjs [dir] [trickleKBps] [which]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = process.argv[2] || '/workspace/tp-clean';
const KBPS = Number(process.argv[3] || 40);
const WHICH = process.argv[4] || '/assets/asp_n.webp';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.glb': 'model/gltf-binary',
  '.ogg': 'audio/ogg', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png',
  '.wasm': 'application/wasm', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const f = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nf'); return; }
  const type = MIME[path.extname(f)] || 'application/octet-stream';
  if (u === WHICH) {
    // trickle: 8 KB every (8/KBPS) s, headers first so the request is alive the whole time
    const buf = fs.readFileSync(f);
    res.writeHead(200, { 'content-type': type, 'content-length': String(buf.length), 'cache-control': 'no-store' });
    let off = 0;
    const CH = 8192;
    const gap = Math.round((CH / 1024 / KBPS) * 1000);
    const tick = () => {
      if (off >= buf.length) { res.end(); return; }
      res.write(buf.subarray(off, off + CH));
      off += CH;
      setTimeout(tick, gap);
    };
    tick();
    return;
  }
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
});
const page = await browser.newPage();
await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const t0 = Date.now();
await page.goto(`http://127.0.0.1:${port}/index.html?cb=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
let outcome = 'timeout', readyMs = null;
try {
  await page.waitForFunction("window.__READY === true || (window.__BOOT && (window.__BOOT.stage === 'failed' || window.__BOOT.stage === 'stalled'))", { timeout: 70000, polling: 100 });
  const st = await page.evaluate(() => ({ ready: window.__READY === true, stage: window.__BOOT.stage, err: window.__BOOT.err, texFailed: window.__BOOT.texFailed || null, pct: (document.getElementById('pct') || {}).textContent }));
  outcome = st.ready ? 'ready' : st.stage;
  readyMs = Date.now() - t0;
  const extra = await page.evaluate(() => ({ pct: (document.getElementById('pct') || {}).textContent }));
  console.log(JSON.stringify({ which: WHICH, kbps: KBPS, outcome, ms: readyMs, stage: st.stage, err: st.err, texFailed: st.texFailed, pct: extra.pct, errs: errs.slice(0, 3) }, null, 1));
} catch (e) {
  console.log(JSON.stringify({ which: WHICH, kbps: KBPS, outcome: 'no-state', ms: Date.now() - t0, err: String(e.message).slice(0, 200), errs: errs.slice(0, 3) }, null, 1));
}
await browser.close();
server.close();
