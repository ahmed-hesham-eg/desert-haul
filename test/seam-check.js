// Puts two vehicles either side of the seam and photographs them at noon, then reports the
// instance scale each one was written with.
const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.glb':'model/gltf-binary','.ogg':'audio/ogg','.wasm':'application/wasm','.css':'text/css','.webmanifest':'application/manifest+json' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/sw.js') { r.writeHead(404); r.end('no sw'); return; }
  const p = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
  s.listen(0, '127.0.0.1', () => res(s)); });
(async () => {
  const out = process.argv[2] || '/downloads/seam-noon.png';
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 300));
  const info = await page.evaluate(() => {
    const r = window.__renderer, sc = window.__scene, cam = window.__camera, THREE = window.__THREE;
    r.setAnimationLoop(null);
    const road = window.__worldRoad(), P = road.centre;
    const routeLen = P[P.length - 1].dist;
    const T = window.__world.traffic;
    // two cars: one well inside the lap, one in the middle of the seam fade
    const cars = T.bodies.filter((x) => x.kind === 'car');
    const rest = T.bodies.filter((x) => x.kind !== 'car');
    cars.forEach((c, i) => { c.s = routeLen - 900 - i * 60; });     // park the others well back
    cars[0].s = routeLen - 60;      // inside the fade
    cars[1].s = routeLen - 400;     // full size, same lane, for comparison
    rest.forEach((c, i) => { c.s = 300 + i * 50; });
    const now = performance.now() / 1000;
    T.step(now, null, false); T.step(now, null, false);
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    const probe = (d) => { cars[0].s = d; T.step(now, null, false); cars[0].mesh.getMatrixAt(cars[0].i, m); m.decompose(v, q, s); return [+d.toFixed(0), +s.x.toFixed(3)]; };
    const table = [routeLen - 300, routeLen - 200, routeLen - 150, routeLen - 100, routeLen - 50, routeLen - 10, 0, 50, 100, 150, 200].map((d) => probe(((d % routeLen) + routeLen) % routeLen));
    cars[0].s = routeLen - 75;
    T.step(now, null, false);
    cars[0].mesh.getMatrixAt(cars[0].i, m); m.decompose(v, q, s);
    const scales = [{ s: Math.round(cars[0].s), scale: +s.x.toFixed(3) }, { s: Math.round(cars[1].s), scale: 1 }];
    const T2 = table;
    const at = (d) => { let i = 0; while (i < P.length - 2 && P[i + 1].dist < d) i++;
      const a = P[i], b2 = P[i + 1], t = Math.max(0, Math.min(1, (d - a.dist) / ((b2.dist - a.dist) || 1)));
      return { x: a.x + (b2.x - a.x) * t, z: a.z + (b2.z - a.z) * t, yaw: Math.atan2(a.ux + (b2.ux - a.ux) * t, a.uz + (b2.uz - a.uz) * t) }; };
    const p = at(routeLen - 100);
    const f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
    if (window.__setTimePreset) window.__setTimePreset('noon', true);
    window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
    T.step(now, null, false);
    cam.fov = 68; cam.updateProjectionMatrix(); cam.up.set(0, 1, 0);
    cam.position.set(p.x - f.x * 1.2, 2.05, p.z - f.z * 1.2);
    cam.lookAt(new THREE.Vector3(p.x + f.x * 40, 1.55, p.z + f.z * 40));
    window.__FREEZE = true;
    r.render(sc, cam);
    return { routeLen: Math.round(routeLen), scales, table: T2, calls: r.info.render.calls, tris: r.info.render.triangles };
  });
  await page.screenshot({ path: out });
  console.log(JSON.stringify(info), 'errors', errs.slice(0, 2));
  await b.close(); srv.close();
})();
