// The minimap must be painted, and it must follow the road's curve rather than a straight line.
// The numeric check is the mean x of the drawn route at three heights: a straight map gives the
// same number three times, a curved one does not.
const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/sw.js') { r.writeHead(404); r.end('no sw'); return; }
  const p = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
  s.listen(0, '127.0.0.1', () => res(s)); });
(async () => {
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 500));
  // wait until the world's centreline actually has its curve in it, so the test measures the
  // map rather than the load order
  await page.waitForFunction(() => {
    const r = window.__worldRoad && window.__worldRoad();
    if (!r || !r.centre || r.centre.length < 10) return false;
    let mn = Infinity, mx = -Infinity;
    for (const p of r.centre) { if (p.x < mn) mn = p.x; if (p.x > mx) mx = p.x; }
    return (mx - mn) > 100;
  }, { timeout: 20000 });
  await page.addScriptTag({ type: 'module', url: '/src/minimap.js' });
  await new Promise(r => setTimeout(r, 1200));
  const info = await page.evaluate(() => {
    const c = document.getElementById('dhMapCanvas');
    const g = c.getContext('2d');
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const W = c.width, H = c.height;
    let painted = 0;
    // the route is the pale core; find it by brightness, row by row
    const rows = [];
    for (let y = 0; y < H; y++) {
      let sx = 0, n = 0;
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        if (d[i + 3] > 8) painted++;
        const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
        if (d[i + 3] > 100 && l > 120) { sx += x; n++; }
      }
      if (n > 2) rows.push({ y, meanX: sx / n, n });
    }
    const at = (f) => rows.length ? +rows[Math.round(f * (rows.length - 1))].meanX.toFixed(1) : null;
    return { size: [W, H], painted, ready: !!(window.__minimap && window.__minimap.ready),
             rows: rows.length, meanX: [at(0.05), at(0.35), at(0.65), at(0.95)] };
  });
  const box = await page.evaluate(() => { const c = document.getElementById('dhMapCanvas');
    const r = c.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });
  console.log('box', JSON.stringify(box));
  console.log('info', JSON.stringify(info));
  // the canvas's own pixels, not a screen grab: the map sits in the HUD stack and a screen
  // capture of its box shows whatever is composited over it
  const dataUrl = await page.evaluate(() => document.getElementById('dhMapCanvas').toDataURL('image/png'));
  fs.writeFileSync('/downloads/minimap.png', Buffer.from(dataUrl.split(',')[1], 'base64'));
  await page.screenshot({ path: '/downloads/minimap-page.png' });
  // ---- the screen, not just the canvas -------------------------------------------------
  // A canvas drawn at 260 px and displayed at 108 px is correct and unreadable: that is the bug
  // that made this map a black disc on the live build. These checks are about the box the page
  // gives it, at the two sizes the HUD has actually used.
  const sizeChecks = [];
  for (const px of [108, 166]) {
    await page.evaluate((px) => {
      const c = document.getElementById('dhMapCanvas');
      c.style.width = px + 'px'; c.style.height = px + 'px';
      if (window.__minimap && window.__minimap.draw) window.__minimap.draw();
    }, px);
    await new Promise(r => setTimeout(r, 350));
    const r = await page.evaluate(() => {
      const c = document.getElementById('dhMapCanvas');
      const box = c.getBoundingClientRect();
      const g = c.getContext('2d');
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const W = c.width, H = c.height;
      const runs = [];
      for (let y = 0; y < H; y++) {
        let run = 0;
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
          if (d[i + 3] > 100 && l > 120) { run++; } else if (run) { runs.push(run); run = 0; }
        }
        if (run) runs.push(run);
      }
      runs.sort((a, b) => a - b);
      const median = runs.length ? runs[runs.length >> 1] : 0;
      // is there text in the bottom-left corner
      let labelPx = 0;
      for (let y = H - 18; y < H; y++) for (let x = 0; x < Math.round(W * 0.55); x++) {
        const i = (y * W + x) * 4;
        if (d[i + 3] > 100 && (d[i] + d[i + 1] + d[i + 2]) / 3 > 110) labelPx++;
      }
      return { box: [Math.round(box.width), Math.round(box.height)], backing: [W, H], medianRun: median, labelPx };
    });
    sizeChecks.push({ css: px, ...r });
    const du = await page.evaluate(() => document.getElementById('dhMapCanvas').toDataURL('image/png'));
    fs.writeFileSync('/downloads/minimap-' + px + '.png', Buffer.from(du.split(',')[1], 'base64'));
  }
  console.log('screen sizes ' + JSON.stringify(sizeChecks));
  const sizeOk = sizeChecks.every((c) => Math.abs(c.backing[0] - c.box[0] * 1) <= 2 && c.medianRun >= 2 && c.medianRun <= 8);
  console.log(sizeOk ? 'PASS: the backing store matches the box and the route line is 2-8 px at both sizes'
                     : 'FAIL: ' + JSON.stringify(sizeChecks));
  if (!sizeOk) process.exitCode = 1;

  // PASS/FAIL, so a change that flattens the map fails a test instead of a review.
  // A straight route gives the same mean x at every height; a curved one does not.
  const spread = Math.max.apply(null, info.meanX.filter((v) => v !== null))
               - Math.min.apply(null, info.meanX.filter((v) => v !== null));
  const ok = info.painted > 1000 && info.rows > 100 && spread >= 20 && info.ready && errs.length === 0 && sizeOk;
  console.log(JSON.stringify(info));
  console.log('meanX spread ' + spread.toFixed(1) + ' px across the panel (a straight map gives 0)');
  console.log(ok ? 'PASS: the minimap is painted and it follows the curve'
                 : 'FAIL: painted=' + info.painted + ' rows=' + info.rows + ' spread=' + spread.toFixed(1));
  process.exitCode = ok ? 0 : 1;
  console.log('errors', JSON.stringify(errs));
  await b.close(); srv.close();
})();
