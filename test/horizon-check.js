// The night horizon band, before and after: band / sky above / ground below at fixed rows near
// the route end, plus the far ring's material colour at every preset so noon can be shown
// unchanged rather than asserted.
const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/sw.js') { r.writeHead(404); r.end('no sw'); return; }
  const p = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
  s.listen(0, '127.0.0.1', () => res(s)); });
(async () => {
  const tag = process.argv[2] || 'h';
  const only = process.argv[3];   // one preset per page load: switching inside the session left
                                  // the material colour from the previous preset, which made the
                                  // first version of this harness report dawn twice
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 400));
  await page.evaluate((only) => { window.__ONLY = only; }, only);
  const out = await page.evaluate(() => {
    const r = window.__renderer, sc = window.__scene, cam = window.__camera, THREE = window.__THREE;
    r.setAnimationLoop(null);
    const road = window.__worldRoad(), P = road.centre;
    const at = (d) => { let i = 0; while (i < P.length - 2 && P[i + 1].dist < d) i++;
      const a = P[i], b2 = P[i + 1], t = Math.max(0, Math.min(1, (d - a.dist) / ((b2.dist - a.dist) || 1)));
      return { x: a.x + (b2.x - a.x) * t, z: a.z + (b2.z - a.z) * t,
               yaw: Math.atan2(a.ux + (b2.ux - a.ux) * t, a.uz + (b2.uz - a.uz) * t) }; };
    const p = at(1900), f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    const gl = r.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    let ring = null;
    sc.traverse((o) => { if (o.isMesh && o.material && o.material.type === 'MeshBasicMaterial'
      && o.geometry.attributes.position.count === 3960) ring = o; });
    const grab = () => { const buf = new Uint8Array(W * H * 4);
      r.render(sc, cam); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf); return buf; };
    const px = (buf, x, y) => { const o = ((H - 1 - Math.round(y * H / 390)) * W + Math.round(x * W / 844)) * 4;
      return [buf[o], buf[o + 1], buf[o + 2]]; };
    const strip = (buf, y) => { let s = [0, 0, 0], n = 0;
      for (let x = 330; x <= 760; x += 2) { const c = px(buf, x, y); s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; n++; }
      return s.map((v) => Math.round(v / n)); };
    const res = {};
    for (const name of ['dawn', 'noon', 'dusk', 'night']) {
      if (window.__ONLY && name !== window.__ONLY) continue;
      // the same order time-audit.js uses: settle the world, then set the preset, then step it
      // once more. Anything else left the frame on the previous preset.
      window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
      if (window.__setTimePreset) window.__setTimePreset(name, true);
      window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
      cam.fov = 68; cam.updateProjectionMatrix();
      cam.position.set(p.x - f.x * 1.2, 2.05, p.z - f.z * 1.2);
      cam.lookAt(new THREE.Vector3(p.x + f.x * 60, 1.9, p.z + f.z * 60));
      window.__FREEZE = true;
      window.__world.update(new THREE.Vector3(p.x, 0, p.z), cam.position.clone());
      const buf = grab();
      res[name] = { ringColour: ring ? ring.material.color.getHexString() : '-',
        sky: strip(buf, 160), band: strip(buf, 186), ground: strip(buf, 206),
        bandMax: (() => { let m = -1, c = null;
          for (let y = 176; y <= 196; y++) for (let x = 300; x <= 780; x += 2) {
            const q = px(buf, x, y); const l = q[0] * 0.3 + q[1] * 0.6 + q[2] * 0.1;
            if (l > m) { m = l; c = [x, y, ...q]; } } return { l: +m.toFixed(1), at: c }; })() };
    }
    r.render(sc, cam);
    return res;
  });
  await page.screenshot({ path: '/downloads/hz-' + tag + '-final.png' });
  for (const k of Object.keys(out)) console.log(k, JSON.stringify(out[k]));
  await b.close(); srv.close();
})();
