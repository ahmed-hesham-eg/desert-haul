// Decisive: shoot from near the route end (where QA sees the band), then hide each candidate by
// name and report what the band loses, with each mesh's own bounding box so hills and road
// decals cannot be confused for one another.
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
  const tag = process.argv[2] || 'd';
  const along = +(process.argv[3] || 1900);
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 400));
  const info = await page.evaluate((along) => {
    const r = window.__renderer, sc = window.__scene, cam = window.__camera, THREE = window.__THREE;
    r.setAnimationLoop(null);
    const road = window.__worldRoad(), P = road.centre;
    const at = (d) => { let i = 0; while (i < P.length - 2 && P[i + 1].dist < d) i++;
      const a = P[i], b2 = P[i + 1], t = Math.max(0, Math.min(1, (d - a.dist) / ((b2.dist - a.dist) || 1)));
      return { x: a.x + (b2.x - a.x) * t, z: a.z + (b2.z - a.z) * t,
               yaw: Math.atan2(a.ux + (b2.ux - a.ux) * t, a.uz + (b2.uz - a.uz) * t) }; };
    const p = at(along), f = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    if (window.__setTimePreset) window.__setTimePreset('night', true);
    window.__world.update(new THREE.Vector3(p.x, 0, p.z), new THREE.Vector3(p.x, 2, p.z));
    cam.fov = 68; cam.updateProjectionMatrix();
    cam.position.set(p.x - f.x * 1.2, 2.05, p.z - f.z * 1.2);
    cam.lookAt(new THREE.Vector3(p.x + f.x * 60, 1.9, p.z + f.z * 60));
    window.__FREEZE = true;
    window.__world.update(new THREE.Vector3(p.x, 0, p.z), cam.position.clone());
    const gl = r.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
    const grab = () => { const buf = new Uint8Array(W * H * 4);
      r.render(sc, cam); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf); return buf; };
    // the band rows, found from the frame: rows where the centre column is brighter than both
    // the row 40 px above and the row 40 px below
    const colAt = (buf, x, y) => { const o = ((H - 1 - Math.round(y * H / 390)) * W + Math.round(x * W / 844)) * 4;
      return [buf[o], buf[o + 1], buf[o + 2]]; };
    const base = grab();
    let bestY = 0, bestL = -1;
    for (let y = 120; y < 240; y++) { const c = colAt(base, 420, y);
      const l = c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1; if (l > bestL) { bestL = l; bestY = y; } }
    const Y0 = bestY - 6, Y1 = bestY + 6;
    const band = (buf) => { let s = 0, n = 0, mx = -1, mxC = null;
      for (let y = Y0; y <= Y1; y++) for (let x = 300; x <= 760; x += 2) {
        const c = colAt(buf, x, y); const l = c[0] * 0.3 + c[1] * 0.6 + c[2] * 0.1;
        s += l; n++; if (l > mx && !(c[0] > 250 && c[1] > 250 && c[2] > 250)) { mx = l; mxC = [x, y, ...c]; } }
      return { mean: +(s / n).toFixed(1), peak: +mx.toFixed(1), peakAt: mxC }; };
    const cands = [];
    sc.traverse((o) => { if (!o.isMesh) return; const m = o.material; if (!m) return;
      if (m.type === 'MeshBasicMaterial' || m.type === 'ShaderMaterial' || (m.type === 'MeshStandardMaterial' && o.geometry.attributes.position.count > 4000)) cands.push(o); });
    const b0 = band(base);
    const rows = [];
    for (const o of cands) {
      const g = o.geometry; g.computeBoundingBox();
      const bb = g.boundingBox;
      o.visible = false; const a = band(grab()); o.visible = true;
      rows.push({ type: o.type, mat: o.material.type, colour: o.material.color ? o.material.color.getHexString() : '-',
        verts: g.attributes.position.count, fog: o.material.fog,
        yMin: +bb.min.y.toFixed(1), yMax: +bb.max.y.toFixed(1),
        radius: +Math.hypot(bb.max.x - bb.min.x, bb.max.z - bb.min.z).toFixed(0),
        drop: +(b0.mean - a.mean).toFixed(2), peakDrop: +(b0.peak - a.peak).toFixed(1) });
    }
    rows.sort((x, y) => y.drop - x.drop);
    r.render(sc, cam);
    return { bandRow: bestY, base: b0, rows, above: colAt(base, 420, Y0 - 30), below: colAt(base, 420, Y1 + 30) };
  }, along);
  await page.screenshot({ path: '/downloads/hz-' + tag + '-night.png' });
  console.log('bandRow', info.bandRow, 'base', JSON.stringify(info.base), 'sky', JSON.stringify(info.above), 'ground', JSON.stringify(info.below));
  for (const r of info.rows.slice(0, 10)) console.log(JSON.stringify(r));
  await b.close(); srv.close();
})();
