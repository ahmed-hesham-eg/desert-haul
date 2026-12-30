const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json',
  '.glb':'model/gltf-binary','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => {
    if (e) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d);
  });
});
const label = (g, dir) => dir === 0 ? 'N' : dir < 0 ? 'R' : (g <= 1 ? 'C' + (g + 1) : 'D' + (g - 1));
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
  const snap = () => p.evaluate(() => { const t = window.__truck;
    return { time: +t.time.toFixed(2), kmh: +(t.speed*3.6).toFixed(1), rpm: Math.round(t.rpm), gear: t.gear,
      pitch: +t.pitch.toFixed(4), rigX: t.eyeRig ? +t.eyeRig.rotation.x.toFixed(4) : null,
      rigY: t.eyeRig ? +t.eyeRig.position.y.toFixed(4) : null, bob: +t.bob.toFixed(4),
      camY: +window.__camera.position.y.toFixed(4), fps: (window.__STATS||{}).fps,
      hudD: (document.querySelector('#gearsel button[data-dir="1"]')||{}).textContent }; });
  const rest = await snap();
  const wall0 = Date.now();
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })));
  let at20 = null, at60 = null, shrunk = false;
  const t0 = Date.now();
  for (let i = 0; i < 2000; i++) {
    const s = await snap();
    if (i % 8 === 0) console.error('t+' + ((Date.now()-t0)/1000).toFixed(0) + 's sim ' + s.time + ' ' + s.kmh + ' km/h fps ' + s.fps);
    if (!at20 && s.kmh >= 20) { at20 = s; await p.screenshot({ path: '/tmp/photo/heave-20.png' }); console.error('--- 20 km/h captured'); }
    if (!shrunk && at20 && Date.now() - t0 > 45000) { shrunk = true; await p.setViewport({ width: 700, height: 315, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); console.error('--- shrunk viewport to speed the sim'); }
    if (s.kmh >= 60) { at60 = s; await p.screenshot({ path: '/tmp/photo/heave-60.png' }); break; }
    await sleep(120);
  }
  const wall = ((Date.now() - wall0) / 1000).toFixed(1);
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' })));
  if (at20) at20.label = label(at20.gear, 1);
  if (at60) at60.label = label(at60.gear, 1);
  console.log(JSON.stringify({ rest: { ...rest, label: label(rest.gear, 1) }, at20, at60,
    wallS: wall, simS: at60 ? +(at60.time - rest.time).toFixed(2) : null }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
