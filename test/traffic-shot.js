// Traffic frames: several presets and views in one browser session, each aimed at a car
// that is actually in the player's lane ahead.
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
  const tag = process.argv[2] || 'r2';
  const shots = [
    ['noon', 'chase', 40], ['noon', 'seat', 26], ['noon', 'top', 6],
    ['dusk', 'chase', 40], ['dusk', 'seat', 26],
    ['night', 'chase', 40], ['night', 'seat', 26], ['night', 'chase', 260], ['noon', 'seat', 12],
  ];
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 400));
  for (const [preset, mode, back] of shots) {
    const info = await page.evaluate((preset, mode, back) => {
      const r = window.__renderer, sc = window.__scene, cam = window.__camera, THREE = window.__THREE;
      r.setAnimationLoop(null);
      const road = window.__worldRoad(), P = road.centre;
      const at = (d) => { let i = 0; while (i < P.length - 2 && P[i + 1].dist < d) i++;
        const a = P[i], b2 = P[i + 1], t = Math.max(0, Math.min(1, (d - a.dist) / ((b2.dist - a.dist) || 1)));
        return { x: a.x + (b2.x - a.x) * t, z: a.z + (b2.z - a.z) * t,
                 yaw: Math.atan2(a.ux + (b2.ux - a.ux) * t, a.uz + (b2.uz - a.uz) * t) }; };
      // aim at a car that is in the lane ahead of us, not at a fixed distance
      const bodies = window.__world.traffic.bodies;
      const cars = bodies.filter((x) => x.kind === 'car').sort((a, c) => a.s - c.s);
      let target = cars.find((c) => c.s > 560) || cars[0];
      const along = Math.max(20, target.s - back);
      const p = at(along);
      const f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
      window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
      if (window.__setTimePreset) window.__setTimePreset(preset, true);
      window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
      cam.up.set(0, 1, 0);
      if (mode === 'seat') {
        cam.fov = 68; cam.updateProjectionMatrix();
        cam.position.set(p.x - f.x * 1.2, 2.05, p.z - f.z * 1.2);
        cam.lookAt(new THREE.Vector3(p.x + f.x * 40, 1.55, p.z + f.z * 40));
      } else if (mode === 'top') {
        cam.position.set(p.x, 26, p.z); cam.up.set(0, 0, 1); cam.lookAt(p.x, 0, p.z);
      } else {
        cam.fov = 62; cam.updateProjectionMatrix();
        cam.position.set(p.x - f.x * 22, 7.1, p.z - f.z * 22);
        cam.lookAt(new THREE.Vector3(p.x + f.x * 20, 3.4, p.z + f.z * 20));
      }
      window.__FREEZE = true;
      r.render(sc, cam);
      return { calls: r.info.render.calls, tris: r.info.render.triangles, target: Math.round(target.s), along: Math.round(along) };
    }, preset, mode, back);
    const out = '/downloads/tr-' + tag + '-' + preset + '-' + mode + '.png';
    await page.screenshot({ path: out });
    console.log(preset, mode, JSON.stringify(info));
  }
  console.log('errors', errs.slice(0, 3));
  await b.close(); srv.close();
})();
