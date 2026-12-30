// Photographs the same stretch at each time preset, from the seat and the chase.
//   node test/time-shot.js <preset> <out.png> [chase|seat|top] [along] [headlightsOff]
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
  const preset = process.argv[2] || 'dusk';
  const out = process.argv[3] || '/downloads/time.png';
  const mode = process.argv[4] || 'chase';
  const along = +(process.argv[5] || 700);
  const hlOff = process.argv[6] === 'off';
  const track = process.argv[7] === 'track';
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage();
  await page.setViewport({ width: 844, height: 390 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + port + '/?track=' + (track ? '1' : '0'), { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 400));
  const info = await page.evaluate((preset, mode, along, hlOff) => {
    const r = window.__renderer, sc = window.__scene, cam = window.__camera, THREE = window.__THREE;
    r.setAnimationLoop(null);
    const road = window.__worldRoad(), P = road.centre;
    const at = (d) => { let i = 0; while (i < P.length - 2 && P[i + 1].dist < d) i++;
      const a = P[i], b2 = P[i + 1], t = Math.max(0, Math.min(1, (d - a.dist) / ((b2.dist - a.dist) || 1)));
      return { x: a.x + (b2.x - a.x) * t, z: a.z + (b2.z - a.z) * t,
               yaw: Math.atan2(a.ux + (b2.ux - a.ux) * t, a.uz + (b2.uz - a.uz) * t) }; };
    const p = at(along);
    const f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    // update first - the road drives the preset - then pin the preset, so the frame is the
    // preset asked for and not whatever the distance happens to put it at
    if (window.__world) window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
    if (window.__setTimePreset) window.__setTimePreset(preset, true);
    if (window.__world) window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
    if (hlOff) window.__hlIntensity(0);
    cam.up.set(0, 1, 0);
    if (mode === 'seat') {
      cam.fov = 68; cam.updateProjectionMatrix();
      cam.position.set(p.x - f.x * 1.2, 2.05, p.z - f.z * 1.2);
      cam.lookAt(new THREE.Vector3(p.x + f.x * 40, 1.55, p.z + f.z * 40));
    } else if (mode === 'top') {
      cam.position.set(p.x, 30, p.z); cam.up.set(0, 0, 1); cam.lookAt(p.x, 0, p.z);
    } else {
      cam.fov = 62; cam.updateProjectionMatrix();
      cam.position.set(p.x - f.x * 22, 7.1, p.z - f.z * 22);
      cam.lookAt(new THREE.Vector3(p.x + f.x * 20, 3.4, p.z + f.z * 20));
    }
    window.__FREEZE = true;
    r.render(sc, cam);
    return { calls: r.info.render.calls, tris: r.info.render.triangles,
             tod: window.__timeOfDay ? window.__timeOfDay() : null, lights: window.__lightStats ? window.__lightStats() : null };
  }, preset, mode, along, hlOff);
  await page.screenshot({ path: out });
  console.log(JSON.stringify(info), 'errors', errs.slice(0, 3));
  await b.close(); srv.close();
})();
