const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = '/workspace/world-lane/work';
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.glb':'model/gltf-binary','.ogg':'audio/ogg','.css':'text/css','.webmanifest':'application/manifest+json' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/sw.js') { r.writeHead(404); r.end('no sw'); return; }
  const p = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
  s.listen(0, '127.0.0.1', () => res(s)); });
(async () => {
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  const out = await page.evaluate(() => {
    const THREE = window.__THREE, cam = window.__camera, road = window.__worldRoad();
    const P = road.centre;
    const at = (d) => { let i = 0; while (i < P.length - 2 && P[i + 1].dist < d) i++;
      const a = P[i], b2 = P[i + 1], t = Math.max(0, Math.min(1, (d - a.dist) / ((b2.dist - a.dist) || 1)));
      return { x: a.x + (b2.x - a.x) * t, z: a.z + (b2.z - a.z) * t, yaw: Math.atan2(a.ux + (b2.ux - a.ux) * t, a.uz + (b2.uz - a.uz) * t) }; };
    const stone = { along: 1000, lateral: 8.4 / 2 + 3.2, h: 1.05 };
    const camAt = (along) => {
      const p = at(along), f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
      cam.fov = 62; cam.updateProjectionMatrix();
      cam.position.set(p.x - f.x * 22, 7.1, p.z - f.z * 22);
      cam.up.set(0, 1, 0);
      cam.lookAt(new THREE.Vector3(p.x + f.x * 20, 3.4, p.z + f.z * 20));
      cam.updateMatrixWorld(); cam.updateProjectionMatrix();
    };
    const st = at(stone.along), sf = { x: Math.sin(st.yaw), z: Math.cos(st.yaw) }, sn = { x: -Math.cos(st.yaw), z: Math.sin(st.yaw) };
    const sx = st.x + sn.x * stone.lateral, sz = st.z + sn.z * stone.lateral;
    const rows = [];
    for (const d of [60, 50, 40, 30, 20, 12]) {
      camAt(stone.along - d);
      const base = new THREE.Vector3(sx, 0, sz).project(cam);
      const top = new THREE.Vector3(sx, stone.h, sz).project(cam);
      const px = Math.abs((top.y - base.y) * 390 / 2);
      rows.push({ aheadM: d, pxTall: Math.round(px * 10) / 10, pxWide: Math.round(Math.abs(stone.lateral) * 0 + 0.42 * (px / stone.h) * 10) / 10 });
    }
    return { rows, screen: [844, 390], fov: 62 };
  });
  console.log(JSON.stringify(out));
  await b.close(); srv.close();
})();
