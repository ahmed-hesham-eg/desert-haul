const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  fs.rmSync('/tmp/vid', { recursive: true, force: true }); fs.mkdirSync('/tmp/vid', { recursive: true });
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(1200);
  for (let i = 0; i < 5; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.click('#dhCam'); await sleep(1200); }
  const stamp = await p.evaluate(() => (document.getElementById('stampTag')||{}).textContent || '');
  const client = await p.target().createCDPSession();
  const frames = [];
  client.on('Page.screencastFrame', async (ev) => {
    frames.push({ ts: ev.metadata.timestamp, data: ev.data });
    fs.writeFileSync('/tmp/vid/f' + String(frames.length - 1).padStart(4, '0') + '.jpg', Buffer.from(ev.data, 'base64'));
    fs.writeFileSync('/tmp/vid/meta.json', JSON.stringify({ stamp, frames: frames.map(f => f.ts), log }));
    client.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
  });
  await client.send('Page.startScreencast', { format: 'jpeg', quality: 55, maxWidth: 1600, maxHeight: 720, everyNthFrame: 1 });
  await sleep(700);                                    // a beat at rest, cluster live
  const wall0 = Date.now();
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })));
  const log = [];
  for (let i = 0; i < 900; i++) {
    const s = await p.evaluate(() => { const t = window.__truck;
      return { t: +t.time.toFixed(2), kmh: +(t.speed*3.6).toFixed(1), rpm: Math.round(t.rpm), gear: t.gear,
        shiftT: t.dbg ? +(t.dbg.shiftT || 0).toFixed(2) : 0 }; });
    log.push(s);
    if (i % 20 === 0) console.error('t+' + ((Date.now()-wall0)/1000).toFixed(0) + 's sim ' + s.t + ' ' + s.kmh + ' km/h g' + s.gear + ' frames ' + frames.length);
    if (s.kmh >= 42) break;
    await sleep(250);
  }
  await sleep(600);                                    // hold the last frame on screen
  await client.send('Page.stopScreencast');
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' })));
  fs.writeFileSync('/tmp/vid/meta.json', JSON.stringify({ stamp, frames: frames.map(f => f.ts), log, wallS: ((Date.now()-wall0)/1000).toFixed(1) }));
  console.log(JSON.stringify({ stamp, frameCount: frames.length, spanS: +(frames[frames.length-1].ts - frames[0].ts).toFixed(2), samples: log.length,
    start: log[0], end: log[log.length-1] }));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
