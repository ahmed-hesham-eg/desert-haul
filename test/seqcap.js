const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
const BUDGET = 86000;
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const dir = '/tmp/seq'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(800);
  for (let i = 0; i < 5; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.click('#dhCam'); await sleep(1000); }
  // deterministic clock: the loop advances exactly 100 ms of sim only when we ask
  await p.evaluate(() => {
    const raf = window.requestAnimationFrame.bind(window);
    let vt = performance.now(); window.__adv = false; window.__fc = 0;
    window.requestAnimationFrame = (cb) => raf(() => {
      if (window.__adv) { vt += 100; window.__adv = false; window.__fc++; }
      cb(vt);
    });
  });
  const stamp = await p.evaluate(() => (document.getElementById('stampTag')||{}).textContent || '');
  const t0 = Date.now();
  let n = 0, frames = 0, log = [];
  await p.screenshot({ path: dir + '/f' + String(frames++).padStart(4,'0') + '.jpg', type: 'jpeg', quality: 92 });
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })));
  while (Date.now() - t0 < BUDGET) {
    await p.evaluate(() => { window.__adv = true; });
    try { await p.waitForFunction('window.__fc > ' + n, { timeout: 4000 }); } catch (_) { break; }
    n++;
    const s = await p.evaluate(() => { const t = window.__truck; return { t: +t.time.toFixed(2), kmh: +(t.speed*3.6).toFixed(1), rpm: Math.round(t.rpm), gear: t.gear }; });
    log.push(s);
    await p.screenshot({ path: dir + '/f' + String(frames++).padStart(4,'0') + '.jpg', type: 'jpeg', quality: 92 });
    if (s.kmh >= 50) break;
  }
  fs.writeFileSync(dir + '/log.json', JSON.stringify({ stamp, frames, log, wallS: ((Date.now()-t0)/1000).toFixed(1) }));
  console.log(JSON.stringify({ stamp, frames, wallS: ((Date.now()-t0)/1000).toFixed(1), start: log[0], end: log[log.length-1] }));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
