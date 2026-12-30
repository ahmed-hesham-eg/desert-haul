// Cold load cost on a throttled Android profile.  node test/load-cost.js <root> [runs]
// Measures navigation start to the loading bar finishing (__READY), navigation start to the
// first frame drawn after it, and the peak JS heap sampled through the load.
const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(process.argv[2] || '.');
const RUNS = +(process.argv[3] || 3);
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.glb':'model/gltf-binary','.ogg':'audio/ogg','.wasm':'application/wasm','.css':'text/css','.webmanifest':'application/manifest+json' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/sw.js') { r.writeHead(404); r.end('no sw in the harness'); return; }
  const p = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
  s.listen(0, '127.0.0.1', () => res(s)); });

(async () => {
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--enable-precise-memory-info','--disable-dev-shm-usage','--window-size=844,390'] });
  const out = [];
  for (let run = 0; run < RUNS; run++) {
    const page = await b.newPage();
    await page.setViewport({ width: 844, height: 390 });
    const cdp = await page.target().createCDPSession();
    // a mid-range Android on a slow connection, not a desktop
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: 150, downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: +(process.env.CPU || 1) });
    await page.evaluateOnNewDocument(() => {
      window.__peakHeap = 0;
      const t = setInterval(() => {
        if (performance.memory) window.__peakHeap = Math.max(window.__peakHeap, performance.memory.usedJSHeapSize);
      }, 25);
      window.addEventListener('load', () => setTimeout(() => clearInterval(t), 30000));
    });
    await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction('window.__READY === true', { timeout: 180000, polling: 50 });
    const ready = await page.evaluate(() => performance.now());
    // the first frame the player actually sees: one rendered frame after ready
    const firstFrame = await page.evaluate(() => new Promise((res) => {
      requestAnimationFrame(() => requestAnimationFrame(() => res(performance.now())));
    }));
    const peak = await page.evaluate(() => window.__peakHeap || 0);
    const nav = await page.evaluate(() => performance.timing ? performance.timing.responseEnd - performance.timing.navigationStart : 0);
    out.push({ ready: Math.round(ready), firstFrame: Math.round(firstFrame), peakMB: +(peak / 1048576).toFixed(1), nav: Math.round(nav) });
    await page.close();
  }
  const med = (k) => { const v = out.map((o) => o[k]).sort((a, b2) => a - b2); return v[Math.floor(v.length / 2)]; };
  console.log(JSON.stringify({ root: path.basename(ROOT), runs: out,
    median: { ready: med('ready'), firstFrame: med('firstFrame'), peakMB: med('peakMB') } }, null, 1));
  await b.close(); srv.close();
})();
