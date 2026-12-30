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
  await p.click('#go'); await sleep(900);
  const info = await p.evaluate(() => {
    window.__FREEZE = true;
    const t = window.__truck, cam = window.__camera, THREE = window.__THREE;
    cam.position.set(15.5, 5.6, 24); cam.lookAt(0, 2.1, 4.5);
    cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    window.__renderer.render(window.__scene, cam);
    // project the rig's own bounding box to screen and take the width it covers
    const box = new THREE.Box3().setFromObject(t.model);
    let minx = 1e9, maxx = -1e9;
    for (let i = 0; i < 8; i++) {
      const v = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z);
      v.project(cam);
      const x = (v.x * 0.5 + 0.5) * innerWidth;
      minx = Math.min(minx, x); maxx = Math.max(maxx, x);
    }
    return { box: { min: box.min.toArray().map(v => +v.toFixed(2)), max: box.max.toArray().map(v => +v.toFixed(2)) },
      left: Math.round(minx), right: Math.round(maxx), sharePct: +(((maxx - minx) / innerWidth) * 100).toFixed(2),
      cam: cam.position.toArray().map(v => +v.toFixed(1)), fov: cam.fov };
  });
  await sleep(500);
  await p.screenshot({ path: '/tmp/photo/exterior-close.png' });
  console.log(JSON.stringify(info));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
