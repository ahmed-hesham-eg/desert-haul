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
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(1500);
  const probe = () => p.evaluate(() => {
    const t = window.__truck, THREE = window.__THREE;
    const res = { mode: (window.__STATS||{}).camMode, truckModelUrl: t.model ? (t.model.name || '') : 'none' };
    // the trailer node that comes from semi.glb
    const tr = t.model && t.model.getObjectByName('trailer');
    if (tr) { let vis = 0, tris = 0; const bb = new THREE.Box3();
      tr.traverse(o => { if (o.isMesh) { const shown = o.visible && (!o.parent || o.parent.visible); if (shown) { vis++; const g = o.geometry; tris += g.index ? g.index.count/3 : g.attributes.position.count/3; bb.expandByObject(o); } } });
      res.trailer = { visibleMeshes: vis, tris: Math.round(tris), sizeM: bb.isEmpty() ? null : bb.getSize(new THREE.Vector3()).toArray().map(v => +v.toFixed(2)), inScene: !!tr.parent };
    } else res.trailer = 'node not found';
    // the old bonneted tractor's parts must all be invisible
    const hidden = ['body','door_L','door_R','fittings','wheel_FL','wheel_FR','wheel_ML','wheel_MR','wheel_RL','wheel_RR'];
    res.oldTractor = hidden.map(n => { const o = t.model && t.model.getObjectByName(n); return o ? (n + ':' + (o.visible ? 'VISIBLE' : 'hidden')) : (n + ':absent'); });
    res.scaniaBody = !!t.model.getObjectByName('body');
    return res;
  });
  const out = {};
  out.chase = await probe();
  for (let i = 0; i < 10; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'orbit') break; await p.evaluate(() => document.getElementById('dhCam').click()); await sleep(1200); }
  out.orbit = await probe();
  for (let i = 0; i < 10; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.evaluate(() => document.getElementById('dhCam').click()); await sleep(1200); }
  out.cockpit = await probe();
  out.audio = await p.evaluate(() => { const a = window.__audioCtx || null; return a ? { state: a.state, rate: a.sampleRate } : 'not exposed'; });
  out.errors = await p.evaluate(() => (window.__STATS || {}).errors || []);
  console.log(JSON.stringify(out, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
