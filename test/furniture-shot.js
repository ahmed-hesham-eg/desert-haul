// Photographs the roadside furniture from the chase view.  node test/furniture-shot.js <along> <out.png> [top]
const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.glb':'model/gltf-binary','.ogg':'audio/ogg','.wasm':'application/wasm','.css':'text/css','.webmanifest':'application/manifest+json' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/sw.js') { r.writeHead(404); r.end('no sw in the harness'); return; }
  const p = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
  s.listen(0, '127.0.0.1', () => res(s)); });
(async () => {
  const along = +(process.argv[2] || 600);
  const out = process.argv[3] || '/downloads/furniture.png';
  const mode = process.argv[4] || 'chase';
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage();
  await page.setViewport({ width: 844, height: 390 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 400));
  const info = await page.evaluate((along, mode) => {
    const r = window.__renderer, sc = window.__scene, cam = window.__camera, THREE = window.__THREE;
    r.setAnimationLoop(null);
    const road = window.__worldRoad(), P = road.centre;
    const at = (d) => { let i = 0; while (i < P.length - 2 && P[i + 1].dist < d) i++;
      const a = P[i], b2 = P[i + 1], t = Math.max(0, Math.min(1, (d - a.dist) / ((b2.dist - a.dist) || 1)));
      return { x: a.x + (b2.x - a.x) * t, z: a.z + (b2.z - a.z) * t,
               yaw: Math.atan2(a.ux + (b2.ux - a.ux) * t, a.uz + (b2.uz - a.uz) * t) }; };
    const p = at(along);
    const f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    cam.up.set(0, 1, 0);
    if (mode === 'near') {
      // the driver's eye a few metres before the marker: what you read as you pass it
      cam.fov = 62; cam.updateProjectionMatrix();
      cam.position.set(p.x - f.x * 11, 1.75, p.z - f.z * 11);
      cam.lookAt(new THREE.Vector3(p.x + f.x * 16, 1.6, p.z + f.z * 16));
    } else if (mode === 'top') {
      cam.position.set(p.x, 26, p.z);
      cam.up.set(0, 0, 1);
      cam.lookAt(p.x, 0, p.z);
    } else {
      // the chase rig main.js uses at about 70 km/h
      cam.fov = 62; cam.updateProjectionMatrix();
      cam.position.set(p.x - f.x * 22, 7.1, p.z - f.z * 22);
      cam.lookAt(new THREE.Vector3(p.x + f.x * 20, 3.4, p.z + f.z * 20));
    }
    window.__FREEZE = true;
    r.render(sc, cam);
    const st = window.__worldStats();
    return { calls: r.info.render.calls, tris: r.info.render.triangles, worldTris: st.worldTriangles,
             posts: window.__furniturePlanHere().posts.length, runs: window.__furniturePlanHere().runs.length,
             stones: window.__furniturePlanHere().stones.length, hectos: window.__furniturePlanHere().hectos.length };
  }, along, mode);
  await page.screenshot({ path: out });
  console.log(JSON.stringify(info), 'errors', errs.slice(0, 2));
  await b.close(); srv.close();
})();
