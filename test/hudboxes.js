// HUD box measurement: the mission card against the corner dials, at three viewports.
// Reads real rects from the rendered DOM, with the shipped mission name and with a long one,
// because the card's whole risk is that it grows with the name.
//   node test/hudboxes.js <dir> [outPrefix]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = process.argv[2] || '/workspace/tp-clean';
const PREFIX = process.argv[3] || '/tmp/hud';
const LONG = 'Al Quoz depot to Jebel Ali port, container 40 ft';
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
const page = await browser.newPage();
await page.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await page.goto(`http://127.0.0.1:${port}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction('window.__READY === true', { timeout: 90000 });
const go = await page.evaluate(() => { const b = document.getElementById('go'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await page.mouse.click(go.x, go.y);
await page.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });

const measure = () => page.evaluate(() => {
  const R = (id) => { const e = document.getElementById(id); if (!e) return null; const r = e.getBoundingClientRect();
    return { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1), right: +(r.x + r.width).toFixed(1) }; };
  const card = R('dhMission');
  return {
    vw: innerWidth, vh: innerHeight,
    gL: R('gL'), gR: R('gR'), card,
    job: R('dhJob'), status: R('dhStatus'), obj: R('dhObj'), time: R('dhTime'),
    gapCardToLeftDial: card && R('gL') ? +(card.x - R('gL').right).toFixed(1) : null,
    cardInsideViewport: card ? (card.x >= 0 && card.right <= innerWidth) : null,
    statusInsideCard: card && R('dhStatus') ? (R('dhStatus').right <= card.right + 0.5) : null,
    timeInsideCard: card && R('dhTime') ? (R('dhTime').right <= card.right + 0.5) : null,
    jobOverflowing: (() => { const e = document.getElementById('dhJob'); return e ? e.scrollWidth > e.clientWidth + 1 : null; })(),
  };
});

const rows = [];
for (const [w, h] of [[844, 390], [390, 844], [640, 360]]) {
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await new Promise((r) => setTimeout(r, 900));
  const shipped = await measure();
  await page.evaluate((name) => { document.getElementById('dhJob').textContent = name; }, LONG);
  await new Promise((r) => setTimeout(r, 250));
  const long = await measure();
  await page.evaluate(() => { document.getElementById('dhJob').textContent = 'Desert Highway'; });
  await page.screenshot({ path: `${PREFIX}-${w}x${h}.png` });
  rows.push({ viewport: `${w}x${h}`, shipped, long });
}
console.log(JSON.stringify({ root: ROOT, rows, errs: errs.slice(0, 3) }, null, 1));
await browser.close();
server.close();
