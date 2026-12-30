const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.ogg':'audio/ogg','.webp':'image/webp','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars','--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  const errs = []; p.on('pageerror', e => errs.push(String(e).slice(0, 120))); p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 120)); });
  await p.setViewport({ width: 1280, height: 576, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(2000);
  await p.evaluate(() => { window.__MANUAL = true; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })); });
  await sleep(600);
  await p.evaluate(() => window.__step(300));   // 5 s of sim, throttle on
  // freeze the sim so the engine base gain cannot move: the only thing that can change
  // the engine gain from here is the duck itself
  await p.evaluate(() => { window.__MANUAL = true; });
  const s1 = await p.evaluate(() => ({ kmh: +(window.__truck.speed * 3.6).toFixed(1), brk: window.__STATS.brk, thr: window.__STATS.thr, dbg: window.__audioDbg() }));
  // throttle stays held so load does not change: the only thing that moves the engine gain is the duck
  const pre = await p.evaluate(() => window.__audioDbg().engine);
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })));
  const trace = [];
  for (let i = 0; i < 26; i++) { const d = await p.evaluate(() => { const a = window.__audioDbg(); return { e: a.engine, duck: a.duck, mix: a.mix, brk: +window.__STATS.brk.toFixed(2) }; }); trace.push(d); await sleep(30); }
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown' })));
  await sleep(700);
  const post = await p.evaluate(() => window.__audioDbg().engine);
  console.log(JSON.stringify({ s1, pre, trace, post, errs }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
