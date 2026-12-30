const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
const BUDGET = +(process.env.BUDGET || 95000);
const TARGET = +(process.env.TARGET || 50);
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const dir = '/tmp/mc'; if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(800);
  for (let i = 0; i < 5; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.click('#dhCam'); await sleep(900); }
  const stamp = await p.evaluate(() => (document.getElementById('stampTag')||{}).textContent || '');
  await p.evaluate(() => { window.__MANUAL = true; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })); });
  await sleep(700);                                   // let the throttle ramp on the real clock
  const state = () => p.evaluate(() => { const t = window.__truck; return { t: +t.time.toFixed(3), kmh: +(t.speed*3.6).toFixed(1), rpm: Math.round(t.rpm), gear: t.gear }; });
  let frames = fs.existsSync(dir + '/log.json') ? JSON.parse(fs.readFileSync(dir + '/log.json')).frames : 0;
  const prev = frames ? JSON.parse(fs.readFileSync(dir + '/log.json')) : null;
  // resume: fast-forward the sim to where the last saved frame left off, without capturing
  if (prev && prev.log.length) { const need = Math.round((prev.log[prev.log.length-1].t - prev.log[0].t) * 600);
    await p.evaluate(n => window.__step(n), need); }
  const t0 = Date.now(); const log = prev ? prev.log : [];
  await p.screenshot({ path: dir + '/f' + String(frames++).padStart(4,'0') + '.jpg', type: 'jpeg', quality: 82, optimizeForSpeed: true });
  let s = await state();
  while (Date.now() - t0 < BUDGET) {
    await p.evaluate(() => window.__step(6));          // 100 ms of sim per captured frame
    s = await state(); log.push(s);
    await p.screenshot({ path: dir + '/f' + String(frames++).padStart(4,'0') + '.jpg', type: 'jpeg', quality: 82, optimizeForSpeed: true });
    if (s.kmh >= TARGET) break;
  }
  fs.writeFileSync(dir + '/log.json', JSON.stringify({ stamp, frames, log, wallS: ((Date.now()-t0)/1000).toFixed(1) }));
  console.log(JSON.stringify({ stamp, frames, wallS: ((Date.now()-t0)/1000).toFixed(1), start: log[0], end: log[log.length-1] }));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
