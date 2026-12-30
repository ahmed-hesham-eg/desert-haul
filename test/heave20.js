const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(1000);
  for (let i = 0; i < 5; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.click('#dhCam'); await sleep(1200); }
  await p.screenshot({ path: '/tmp/photo/heave-rest.png' });
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })));
  let s = null, peak = 0;
  for (let i = 0; i < 700; i++) {
    s = await p.evaluate(() => { const t = window.__truck; return { time: +t.time.toFixed(2), kmh: +(t.speed*3.6).toFixed(1), rpm: Math.round(t.rpm), gear: t.gear,
      pitch: +t.pitch.toFixed(4), rigX: t.eyeRig ? +t.eyeRig.rotation.x.toFixed(4) : null, rigY: t.eyeRig ? +t.eyeRig.position.y.toFixed(4) : null,
      bob: +t.bob.toFixed(4), camY: +window.__camera.position.y.toFixed(4) }; });
    peak = Math.min(peak, s.pitch);
    if (s.kmh >= 20) break;
    await sleep(120);
  }
  await p.screenshot({ path: '/tmp/photo/heave20-final.png' });
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' })));
  console.log(JSON.stringify({ at20: s, peakPitch: peak }));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
