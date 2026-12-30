const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(800);
  for (let i = 0; i < 5; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.click('#dhCam'); await sleep(900); }
  const cdp = await p.target().createCDPSession();
  const T = async (label, fn) => { const a = Date.now(); const r = await fn(); console.error(label + ' ' + (Date.now()-a) + 'ms'); return r; };
  const cdp0 = await p.target().createCDPSession();
  await T('cdp-surface-true', () => cdp0.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 }));
  await T('cdp-surface-false', () => cdp0.send('Page.captureScreenshot', { format: 'jpeg', quality: 90, fromSurface: false }));
  await T('cdp-surface-false-2', () => cdp0.send('Page.captureScreenshot', { format: 'jpeg', quality: 90, fromSurface: false }));
  await T('cdp-opt', () => cdp0.send('Page.captureScreenshot', { format: 'jpeg', quality: 90, fromSurface: false, optimizeForSpeed: true }));
  await T('canvas-todata', () => p.evaluate(() => { const c = document.getElementById('c'); return c.toDataURL('image/jpeg', 0.9).length; }));
  await p.evaluate(() => { window.__MANUAL = true; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })); });
  await sleep(700);
  for (let i = 0; i < 0; i++) {
    await T('step6', () => p.evaluate(() => window.__step(6)));
    await T('shot-manual-p', () => p.screenshot({ type: 'jpeg', quality: 90 }));
    await T('shot-manual-cdp', () => cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 90 }));
  }
  const s = await p.evaluate(() => ({ t: +window.__truck.time.toFixed(2), kmh: +(window.__truck.speed*3.6).toFixed(1) }));
  console.error('STATE ' + JSON.stringify(s));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
