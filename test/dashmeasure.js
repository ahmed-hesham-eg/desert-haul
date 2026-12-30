const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.ogg':'audio/ogg','.webp':'image/webp','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
const TAG = process.argv[2] || 'cur';
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(1000);
  for (let i = 0; i < 10; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.evaluate(() => document.getElementById('dhCam').click()); await sleep(1100); }
  const shots = [];
  const snap = async (label) => { const s = await p.evaluate(() => { const t = window.__truck, THREE = window.__THREE, cam = window.__camera;
      const proj = (obj) => { if (!obj || !obj.isObject3D) return null; const bb = new THREE.Box3().setFromObject(obj); if (bb.isEmpty()) return null;
        const c = bb.getCenter(new THREE.Vector3()).project(cam);
        return { x: +((c.x * 0.5 + 0.5)).toFixed(4), y: +((-c.y * 0.5 + 0.5)).toFixed(4) }; };
      let wheel = null; window.__scene.traverse(o => { if (!wheel && /steering.?wheel/i.test(o.name || '') && o.isObject3D) wheel = o; });
      let disp = null; window.__scene.traverse(o => { if (!disp && o.name === 'centreDisplay') disp = o; });
      return { kmh: +(t.speed*3.6).toFixed(1), rpm: Math.round(t.rpm), gear: t.gear,
        eye: t.eyeRig ? { x: +t.eyeRig.position.x.toFixed(3), y: +t.eyeRig.position.y.toFixed(3), z: +t.eyeRig.position.z.toFixed(3) } : null,
        wheelCentre: proj(wheel), displayCentre: proj(disp), camX: +cam.position.x.toFixed(3) }; });
    const f = '/tmp/photo/dash-' + TAG + '-' + label + '.png'; await p.screenshot({ path: f }); shots.push({ label, file: f, ...s }); };
  await snap('rest');
  await p.evaluate(() => { window.__MANUAL = true; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })); });
  await sleep(700);
  for (const target of [30, 60]) {
    for (let i = 0; i < 200; i++) { const k = await p.evaluate(() => window.__truck.speed * 3.6);
      if (k >= target) break; await p.evaluate(() => window.__step(30)); }
    await snap(String(target));
  }
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' })));
  console.log(JSON.stringify(shots));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
