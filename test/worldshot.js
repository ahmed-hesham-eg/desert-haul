// World-lane shot harness: serves the project over http, drives the game headless,
// takes frozen-camera shots and prints draw calls / triangles / first-load bytes.
//   node test/worldshot.js [outdir] [tag]
const puppeteer = require('puppeteer-core');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] || '/tmp/worldshots';
const TAG = process.argv[3] || 'shot';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.png': 'image/png',
  '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.wasm': 'application/wasm',
};

function serve() {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const u = decodeURIComponent(req.url.split('?')[0]);
      const p = path.join(ROOT, u === '/' ? '/index.html' : u);
      if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
        res.writeHead(404); res.end('nf'); return;
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' });
      fs.createReadStream(p).pipe(res);
    });
    srv.listen(0, '127.0.0.1', () => resolve(srv));
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await serve();
  const port = srv.address().port;
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--use-gl=angle',
      '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage', '--window-size=880,400', '--hide-scrollbars'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = [];
  page.on('pageerror', (e) => logs.push('ERR ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') logs.push('CONSOLE ' + m.text()); });
  page.on('requestfailed', (r) => logs.push('REQFAIL ' + r.url().split('/').pop()));

  const t0 = Date.now();
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction('window.__READY === true', { timeout: 120000 });
  const loadMs = Date.now() - t0;
  await page.click('#go');
  await sleep(1200);

  const net = await page.evaluate(() => {
    const rs = performance.getEntriesByType('resource');
    const nav = performance.getEntriesByType('navigation')[0];
    return {
      kb: Math.round((rs.reduce((a, r) => a + (r.transferSize || r.encodedBodySize || 0), 0) + (nav ? nav.transferSize || 0 : 0)) / 1024),
      files: rs.length,
    };
  });

  await page.screenshot({ path: `${OUT}/${TAG}-1-chase.png` });

  // frozen views: [name, camPos, lookAt]
  const views = [
    ['2-high', [14, 16, -18], [0, 1, 60]],
    ['3-low', [7.2, 1.6, 10], [-4, 2.2, 120]],
    ['4-side', [34, 4.5, 40], [-2, 2.0, 90]],
    ['5-horizon', [0, 6.5, -12], [0, 3.2, 400]],
  ];
  for (const [name, p, l] of views) {
    await page.evaluate((p, l) => window.__setCam(p[0], p[1], p[2], l[0], l[1], l[2]), p, l);
    await sleep(450);
    await page.screenshot({ path: `${OUT}/${TAG}-${name}.png` });
  }

  const stats = await page.evaluate(() => ({
    calls: window.__STATS.calls, tris: window.__STATS.tris, err: window.__STATS.errors,
    scale: window.__STATS.renderScale,
  }));
  console.log(JSON.stringify({ tag: TAG, loadMs, net, ...stats, logs: logs.slice(0, 8) }));
  await browser.close();
  srv.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
