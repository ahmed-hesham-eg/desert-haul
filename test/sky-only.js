// Renders the sky dome alone (everything else hidden) so an edge in the sky itself is not
// confused with a terrain silhouette. node test/sky-only.js <preset> <out.png>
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
  const preset = process.argv[2] || 'noon';
  const out = process.argv[3] || '/downloads/sky-only.png';
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 300));
  const info = await page.evaluate((preset) => {
    const r = window.__renderer, sc = window.__scene, cam = window.__camera, THREE = window.__THREE;
    r.setAnimationLoop(null);
    if (window.__setTimePreset) window.__setTimePreset(preset, true);
    const P = window.__worldRoad().centre;
    const p = P[Math.floor(P.length * 0.35)];
    window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
    cam.fov = 68; cam.updateProjectionMatrix();
    cam.up.set(0, 1, 0);
    cam.position.set(p.x, 2.05, p.z);
    cam.lookAt(new THREE.Vector3(p.x, 2.05, p.z + 40));   // level, so the horizon sits on row 195
    sc.traverse((o) => { if (o.isMesh && !(o.geometry && o.geometry.type === 'SphereGeometry' && o.geometry.parameters.radius > 1000)) o.visible = false; });
    sc.fog = null;
    window.__FREEZE = true;
    r.render(sc, cam);
    return { calls: r.info.render.calls };
  }, preset);
  await page.screenshot({ path: out });
  console.log(preset, JSON.stringify(info));
  await b.close(); srv.close();
})();
