// What draws the 232 px ring at the bottom-left corner? Walks every element that
// touches the region the eye tester measured and reports its rendered box.
//   node test/ringprobe.mjs [dir] [outPrefix]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const ROOT = process.argv[2] || '/workspace/tp-clean';
const PREFIX = process.argv[3] || '/tmp/ring';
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
await new Promise((r) => setTimeout(r, 1200));

const out = await page.evaluate(() => {
  const desc = (e) => {
    if (!e) return null;
    const r = e.getBoundingClientRect();
    const cs = getComputedStyle(e);
    return {
      tag: e.tagName.toLowerCase(),
      id: e.id || null,
      cls: (e.getAttribute && e.getAttribute('class')) || null,
      x: +r.x.toFixed(1), y: +r.y.toFixed(1), w: +r.width.toFixed(1), h: +r.height.toFixed(1),
      bottom: +(r.y + r.height).toFixed(1),
      radius: cs.borderRadius, transform: cs.transform, opacity: cs.opacity,
      overflow: cs.overflow, display: cs.display, zIndex: cs.zIndex,
    };
  };
  const hits = [];
  for (const e of document.querySelectorAll('*')) {
    const r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.right < -40 || r.left > 260 || r.bottom < 140 || r.top > 400) continue;
    const d = desc(e);
    d.pixels = +(r.width * r.height).toFixed(0);
    hits.push(d);
  }
  const svg = document.querySelector('#wheelInner svg');
  const svgInfo = svg ? { rect: desc(svg), vb: svg.getAttribute('viewBox'), ctm: (() => { const m = svg.getScreenCTM(); return m ? [m.a, m.d].map((v) => +v.toFixed(3)) : null; })() } : null;
  const circles = svg ? [...svg.querySelectorAll('circle')].map((c) => {
    const r = c.getBoundingClientRect();
    const cs = getComputedStyle(c);
    return { cls: c.getAttribute('class'), cx: c.getAttribute('cx'), r: c.getAttribute('r'),
      drawnX: +r.x.toFixed(1), drawnY: +r.y.toFixed(1), drawnW: +r.width.toFixed(1), drawnH: +r.height.toFixed(1),
      stroke: cs.stroke, strokeWidth: cs.strokeWidth, fill: cs.fill };
  }) : [];
  return { vw: innerWidth, vh: innerHeight, wheel: desc(document.getElementById('wheel')),
    inner: desc(document.getElementById('wheelInner')), ctl: desc(document.getElementById('ctl')), svgInfo, circles, hits };
});
await page.screenshot({ path: `${PREFIX}-full.png` });
await page.screenshot({ path: `${PREFIX}-crop.png`, clip: { x: 0, y: 140, width: 260, height: 250 } });
console.log(JSON.stringify({ ...out, errs: errs.slice(0, 3) }, null, 1));
await browser.close();
server.close();
