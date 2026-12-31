// Tail lamp vs rail reflector, measured out of the rendered frame at known distances.
// Reads the drawing buffer directly, so the numbers are the pixels the phone would show.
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
  const tag = process.argv[2] || 'a';
  const preset = process.argv[3] || 'night';
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 400));
  for (const dist of [14, 60, 150]) {
    const info = await page.evaluate((preset, dist) => {
      const r = window.__renderer, sc = window.__scene, cam = window.__camera, THREE = window.__THREE;
      r.setAnimationLoop(null);
      const road = window.__worldRoad(), P = road.centre;
      const at = (d) => { let i = 0; while (i < P.length - 2 && P[i + 1].dist < d) i++;
        const a = P[i], b2 = P[i + 1], t = Math.max(0, Math.min(1, (d - a.dist) / ((b2.dist - a.dist) || 1)));
        return { x: a.x + (b2.x - a.x) * t, z: a.z + (b2.z - a.z) * t,
                 ux: a.ux + (b2.ux - a.ux) * t, uz: a.uz + (b2.uz - a.uz) * t }; };
      const along = 560;
      // settle, then set the preset, then step: __setTimePreset called before any update left
      // the frame on the previous preset, which is very likely why one distance measured a lamp
      // that was not lit at all
      window.__world.update(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 2, 0));
      if (window.__setTimePreset) window.__setTimePreset(preset, true);
      window.__world.update(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 2, 0));
      const bodies = window.__world.traffic.bodies;
      const pick = bodies.filter((x) => x.dir > 0 && x.kind === 'car');
      const target = pick[0];
      target.s = (along + dist) % road.length;
      // every other vehicle, in both directions, well out of the frame: this measurement is
      // about one car's lamps and one rail reflector, and a flare 40 m up the road is not it
      let k2 = 0;
      for (const o of bodies) { if (o !== target) o.s = (along + 700 + (k2++) * 55) % road.length; }
      const p = at(along), L = Math.hypot(p.ux, p.uz) || 1;
      const fx = p.ux / L, fz = p.uz / L, lx = p.uz / L, lz = -p.ux / L;
      cam.fov = 68; cam.updateProjectionMatrix();
      cam.position.set(p.x, 2.05, p.z);
      const eye = cam.position.clone();
      window.__world.update(new THREE.Vector3(p.x, 0, p.z), eye.clone());
      // aim at the middle of the car's rear, so both lamps are in frame
      const tp = at(target.s);
      cam.lookAt(new THREE.Vector3(tp.x, 0.85, tp.z));
      // Drive traffic.step directly with a controlled clock. Going through world.update let the
      // body positions and the flare counts disagree, which is what made the 60 m reading
      // impossible: one step to settle the clock, then the positions, then one step to write.
      const tr = window.__world.traffic;
      tr.step(1000, 0, false, eye);
      target.s = (along + dist) % road.length;
      k2 = 0;
      for (const o of bodies) { if (o !== target) o.s = (along + 700 + (k2++) * 55) % road.length; }
      tr.step(1000.016, 0, false, eye);
      window.__FREEZE = true;
      r.render(sc, cam);
      const gl = r.getContext();
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const buf = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf);
      const px = (x, y) => {            // x,y in CSS pixels, y down; buffer is bottom-up
        const bx = Math.round(x * W / 844), by = Math.round(H - 1 - y * H / 390);
        if (bx < 0 || by < 0 || bx >= W || by >= H) return null;
        const o = (by * W + bx) * 4;
        return [buf[o], buf[o + 1], buf[o + 2]];
      };
      const peak = (v, rad) => {        // brightest pixel in a box around a projected point
        const s = v.clone().project(cam);
        const x = (s.x * 0.5 + 0.5) * 844, y = (-s.y * 0.5 + 0.5) * 390;
        let best = null, bestSum = -1;
        for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
          const c = px(x + dx, y + dy);
          if (!c) continue;
          const sum = c[0] + c[1] + c[2];
          if (sum > bestSum) { bestSum = sum; best = c; }
        }
        return { at: [Math.round(x), Math.round(y)], rgb: best };
      };
      // A red-dominant peak, not a brightness peak: at 60 m the player's own headlights light the
      // car body to (255,255,251) and a max-sum window reports the body, not the lamp. A tail
      // lamp is the pixel where red leads green and blue, and nothing else in the frame is.
      const redPeak = (v, rad) => {
        const q = v.clone().project(cam);
        const x = (q.x * 0.5 + 0.5) * 844, y = (-q.y * 0.5 + 0.5) * 390;
        let best = null, bs = -1;
        for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
          const c = px(x + dx, y + dy); if (!c) continue;
          if (c[0] - Math.max(c[1], c[2]) < 30) continue;
          const s2 = c[0] + c[1] + c[2]; if (s2 > bs) { bs = s2; best = c; }
        }
        return best;
      };
      const flareOn = peak(target.lp[0], 5);
      const redOnA = redPeak(target.lp[0], 6), redOnB = redPeak(target.lp[1], 6);
      const flareN = tr.meshes[6] ? tr.meshes[6].count : -1;
      if (tr.meshes[6]) tr.meshes[6].visible = false;
      r.render(sc, cam);
      const gl2 = r.getContext();
      const buf2 = new Uint8Array(W * H * 4);
      gl2.readPixels(0, 0, W, H, gl2.RGBA, gl2.UNSIGNED_BYTE, buf2);
      const px2 = (x, y) => {
        const bx = Math.round(x * W / 844), by = Math.round(H - 1 - y * H / 390);
        if (bx < 0 || by < 0 || bx >= W || by >= H) return null;
        const o = (by * W + bx) * 4; return [buf2[o], buf2[o + 1], buf2[o + 2]];
      };
      const peakLens = (v, rad) => {
        const q = v.clone().project(cam);
        const x = (q.x * 0.5 + 0.5) * 844, y = (-q.y * 0.5 + 0.5) * 390;
        let best = null, bs = -1;
        for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
          const c = px2(x + dx, y + dy); if (!c) continue;
          const sum = c[0] + c[1] + c[2]; if (sum > bs) { bs = sum; best = c; }
        }
        return best;
      };
      const lensOnly = peakLens(target.lp[0], 5);
      const redOffA = (() => {   // the same red-dominant peak with the flare hidden
        const q = target.lp[0].clone().project(cam);
        const x = (q.x * 0.5 + 0.5) * 844, y = (-q.y * 0.5 + 0.5) * 390;
        let best = null, bs = -1;
        for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
          const c = px2(x + dx, y + dy); if (!c) continue;
          if (c[0] - Math.max(c[1], c[2]) < 30) continue;
          const s2 = c[0] + c[1] + c[2]; if (s2 > bs) { bs = s2; best = c; }
        }
        return best;
      })();
      if (tr.meshes[6]) tr.meshes[6].visible = true;
      r.render(sc, cam);
      const lampA = peak(target.lp[0], 5), lampB = peak(target.lp[1], 5);
      // A rail reflector, taken from the rail's own segment midpoints so the window is on a
      // plate and not on the W-beam: nearest segment to the car, each side, plate height 0.70.
      const bars = window.__world.barriers;
      const refPeak = (side) => {
        let best = null, bd = Infinity;
        for (const g of bars) {
          if (g.side !== side) continue;
          const dx = g.mx - tp.x, dz = g.mz - tp.z, d = dx * dx + dz * dz;
          if (d < bd) { bd = d; best = g; }
        }
        if (!best) return null;
        return peak(new THREE.Vector3(best.mx - best.nx * 0.07, 0.70, best.mz - best.nz * 0.07), 5);
      };
      const inFrame = (o) => o && o.at[0] > 4 && o.at[0] < 840 && o.at[1] > 4 && o.at[1] < 386;
      const r1 = refPeak(1), r2 = refPeak(-1);
      const useRefl = inFrame(r1) ? r1 : (inFrame(r2) ? r2 : r1);
      const ms = window.__world.traffic.meshes;
      const centrePx = (v) => { const q = v.clone().project(cam);
        return px((q.x * 0.5 + 0.5) * 844, (-q.y * 0.5 + 0.5) * 390); };
      const diag = { meshCount: ms.length, tailCount: ms[6] ? ms[6].count : null,
                     haloCount: ms[5] ? ms[5].count : null,
                     centreA: centrePx(target.lp[0]), centreB: centrePx(target.lp[1]) };
      return { dist, flareN, redOnA, redOnB, redOffA, flareOn, lensOnly, diag, frame: [W, H], lampA, lampB, refl: useRefl, reflBoth: [r1, r2],
               gapPx: Math.round(Math.hypot(lampA.at[0] - lampB.at[0], lampA.at[1] - lampB.at[1])),
               calls: r.info.render.calls, tris: r.info.render.triangles };
    }, preset, dist);
    await page.screenshot({ path: '/downloads/tl-' + tag + '-' + preset + '-' + dist + '.png' });
    console.log(JSON.stringify(info));
  }
  console.log('errors', JSON.stringify(errs));
  await b.close(); srv.close();
})();
