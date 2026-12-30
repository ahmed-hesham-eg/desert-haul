const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
const BUDGET = 62000;
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const dir = '/tmp/vt'; fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(800);
  for (let i = 0; i < 5; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.click('#dhCam'); await sleep(900); }
  const stamp = await p.evaluate(() => (document.getElementById('stampTag')||{}).textContent || '');
  const client = await p.target().createCDPSession();
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })));
  const t0 = Date.now(); let frames = 0, log = [], done = false;
  const expired = () => new Promise(r => client.once('Emulation.virtualTimeBudgetExpired', r));
  await client.send('Emulation.setVirtualTimePolicy', { policy: 'pauseIfNetworkFetchesPending', budget: 100, maxVirtualTimeTaskStarvationCount: 10000 });
  while (Date.now() - t0 < BUDGET && frames < 400) {
    const ev = expired();
    await Promise.race([ev, sleep(3000)]);
    const shot = await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 92, captureBeyondViewport: false });
    fs.writeFileSync(dir + '/f' + String(frames).padStart(4,'0') + '.jpg', Buffer.from(shot.data, 'base64'));
    frames++;
    const s = await p.evaluate(() => { const t = window.__truck; return { t: +t.time.toFixed(2), kmh: +(t.speed*3.6).toFixed(1), rpm: Math.round(t.rpm), gear: t.gear }; });
    log.push(s);
    if (s.kmh >= 50) break;
    await client.send('Emulation.setVirtualTimePolicy', { policy: 'pauseIfNetworkFetchesPending', budget: 100, maxVirtualTimeTaskStarvationCount: 10000 });
  }
  fs.writeFileSync(dir + '/log.json', JSON.stringify({ stamp, frames, log, wallS: ((Date.now()-t0)/1000).toFixed(1) }));
  console.log(JSON.stringify({ stamp, frames, wallS: ((Date.now()-t0)/1000).toFixed(1), start: log[0], end: log[log.length-1] }));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
