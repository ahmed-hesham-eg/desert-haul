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
  await p.setViewport({ width: 1280, height: 576, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(2000);
  const before = await p.evaluate(() => window.__audioDbg().engine);
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })));
  for (let i = 0; i < 40; i++) { const k = await p.evaluate(() => window.__truck.speed * 3.6); if (k > 8) break; await sleep(250); }
  await p.evaluate(() => { window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' })); });
  const trace = [];
  for (let i = 0; i < 14; i++) { trace.push(await p.evaluate(() => ({ e: window.__audioDbg().engine, l: window.__audioDbg().layers.brakeLight, h: window.__audioDbg().layers.brakeHard }))); await sleep(90); }
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown' })));
  await sleep(900);
  const after = await p.evaluate(() => ({ e: window.__audioDbg().engine, l: window.__audioDbg().layers }));
  console.log(JSON.stringify({ before, trace, after }));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
