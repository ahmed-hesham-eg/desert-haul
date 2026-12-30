// The minimap, measured in the page at 844x390: its rendered box, its canvas, its background
// and the line widths the drawing code uses.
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
await new Promise((r) => setTimeout(r, 1200));
const out = await p.evaluate(() => {
  const el = document.getElementById('dhMap');
  const cv = document.getElementById('dhMapCanvas');
  const r = el.getBoundingClientRect();
  const cs = getComputedStyle(el);
  // sample the canvas: is anything actually drawn on it?
  let ink = 0, total = 0;
  if (cv) { const c = cv.getContext('2d'); const d = c.getImageData(0, 0, cv.width, cv.height).data;
    for (let i = 3; i < d.length; i += 4) { total++; if (d[i] > 8) ink++; } }
  return { box: { x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1) },
    canvas: cv ? { w: cv.width, h: cv.height } : null,
    background: cs.backgroundColor, opacity: cs.opacity, borderRadius: cs.borderRadius,
    inkPct: total ? +(100 * ink / total).toFixed(1) : null,
    routeSet: !!(window.__hud && window.__hud.route) };
});
await p.screenshot({ path: '/tmp/minimap.png' });
console.log(JSON.stringify(out, null, 1));
await b.close(); srv.close();
