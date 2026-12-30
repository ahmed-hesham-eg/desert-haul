// Screenshot the ?track=1 build at a given distance along the track, in cockpit or chase.
//   node test/trackshot.js <metres> <cockpit|chase> <out.png> [lateral]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { trackCentreline } from '../src/track.js';

const ROOT = '/workspace/tp-clean';
const AT = Number(process.argv[2] || 7600);
const CAM = process.argv[3] || 'cockpit';
const OUT = process.argv[4] || '/tmp/track.png';
const LAT = Number(process.argv[5] || 0);

const centre = trackCentreline(10);
let best = centre[0];
for (const p of centre) if (Math.abs(p.dist - AT) < Math.abs(best.dist - AT)) best = p;
const lx = best.uz, lz = -best.ux;
const pos = { x: best.x + lx * LAT, z: best.z + lz * LAT, yaw: Math.atan2(best.ux, best.uz) };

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
await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(`http://127.0.0.1:${port}/index.html?track=1`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForFunction('window.__READY === true', { timeout: 90000 });
await new Promise((r) => setTimeout(r, 600));
const go = await page.evaluate(() => { const b = document.getElementById('go'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await page.mouse.click(go.x, go.y);
await page.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });
if (CAM === 'cockpit') await page.evaluate(() => { const b = document.querySelector('#panel [data-cam="cockpit"]'); if (b) b.click(); });
await new Promise((r) => setTimeout(r, 1200));
// put the truck where we want it, stopped, and let the camera settle
await page.evaluate((p) => {
  const t = window.__truck;
  t.pos.set(p.x, 0, p.z);
  t.yaw = p.yaw; t.trailerYaw = p.yaw; t.speed = 0; t.dl.v = 0;
  t.roadZ = p.z;
}, pos);
await new Promise((r) => setTimeout(r, 1800));
const st = await page.evaluate(() => ({ cam: window.__STATS.camMode, x: +window.__STATS.x.toFixed(1), z: +window.__truck.pos.z.toFixed(1), calls: window.__STATS.calls, tris: window.__STATS.tris }));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
await page.screenshot({ path: OUT });
console.log(JSON.stringify({ at: AT, pos: { x: +pos.x.toFixed(1), z: +pos.z.toFixed(1) }, cam: st, out: OUT, errs: errs.slice(0, 3) }));
await browser.close();
server.close();
