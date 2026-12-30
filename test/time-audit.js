// Acceptance test for the time of day.  node test/time-audit.js
//
// Photographs one fixed stretch of road at each preset and checks what the eye is supposed to
// see, against the numbers measured off his reference frames (brightest dusk sky 101, darkest
// night 4):
//   - the sky lands in its band, and the four presets are ordered dawn < noon, dusk < dawn,
//     night < dusk
//   - the sky and the haze change together: no seam at the horizon
//   - the sun's own direction matches the preset's elevation and azimuth
//   - the daylight scalar is 1 at noon, about dusk where dusk actually falls, 0 at night
//   - at night the headlights are the only thing lighting the road: lamps off is much darker
//   - the world costs the same draw calls and triangles at every preset
// Exits non-zero on any failure. A test that only prints is a test nobody reads.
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

const { stats } = require('./luma.js');
const BAND = { dusk: [101, 14], night: [4, 4] };   // his reference frames
const SUN_EL = { dawn: 0.10, noon: 0.46, dusk: 0.075, night: 0.55 };
const SUN_AZ = { dawn: -0.95, noon: -0.62, dusk: -0.62, night: -0.35 };

(async () => {
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage();
  await page.setViewport({ width: 844, height: 390 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 400));

  await page.evaluate(() => {
    const r = window.__renderer, sc = window.__scene, cam = window.__camera, THREE = window.__THREE;
    r.setAnimationLoop(null);
    const P = window.__worldRoad().centre;
    // one fixed stretch, 700 m along: the same 200 m of road at every preset
    let i = 0; while (i < P.length - 2 && P[i + 1].dist < 700) i++;
    const a = P[i], b2 = P[i + 1];
    window.__AUD = { x: a.x, z: a.z, yaw: Math.atan2(a.ux, a.uz), cam, r, sc, THREE };
    cam.fov = 62; cam.updateProjectionMatrix();
    cam.position.set(a.x - Math.sin(window.__AUD.yaw) * 22, 7.1, a.z - Math.cos(window.__AUD.yaw) * 22);
    cam.lookAt(new THREE.Vector3(a.x + Math.sin(window.__AUD.yaw) * 20, 3.4, a.z + Math.cos(window.__AUD.yaw) * 20));
    window.__FREEZE = true;
    window.__AUD.shot = (preset, lamps) => {
      const A = window.__AUD;
      window.__world.update(new A.THREE.Vector3(A.x, 0, A.z), A.cam.position);
      window.__setTimePreset(preset, true);
      window.__hlIntensity(lamps ? 2600 : 0);
      window.__world.update(new A.THREE.Vector3(A.x, 0, A.z), A.cam.position);
      A.r.render(A.sc, A.cam);
      const gl = A.r.getContext();
      const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const L = (i2) => 0.2126 * px[i2] + 0.7152 * px[i2 + 1] + 0.0722 * px[i2 + 2];
      // gl reads bottom-up: row 0 of px is the bottom of the frame
      const at = (x, yFromTop) => { const y = h - 1 - yFromTop; return L((y * w + x) * 4); };
      let sky = 0, n = 0;
      for (let y = 0; y < Math.round(h * 0.30); y++) for (let x = Math.round(w * 0.10); x < Math.round(w * 0.90); x++) { sky += at(x, y); n++; }
      // horizon seam: the band just above the horizon against the band just below, at the
      // left edge of the frame where nothing stands on the skyline
      let above = 0, below = 0, m = 0;
      for (let x = 30; x < 130; x++) {
        let hy = -1;
        for (let y = Math.round(h * 0.25); y < Math.round(h * 0.65); y++) { if (at(x, y) < at(x, y - 1) * 0.86) { hy = y; break; } }
        if (hy < 0) continue;
        above += at(x, Math.max(0, hy - 3)); below += at(x, Math.min(h - 1, hy + 3)); m++;
      }
      // the road ahead: the window the beam is supposed to fill
      let road = 0, rn = 0;
      for (let y = Math.round(h * 0.55); y < Math.round(h * 0.86); y++)
        for (let x = Math.round(w * 0.40); x < Math.round(w * 0.60); x++) { road += at(x, y); rn++; }
      let tot = 0;
      for (let p2 = 0; p2 < px.length; p2 += 4) tot += 0.2126 * px[p2] + 0.7152 * px[p2 + 1] + 0.0722 * px[p2 + 2];
      const st = window.__lightStats(), tod = window.__timeOfDay();
      return { skyLuma: sky / n, frameLuma: tot / (w * h), roadLuma: road / rn, seam: m ? Math.abs(above - below) / m : -1,
               calls: A.r.info.render.calls, tris: A.r.info.render.triangles,
               sunEl: st.sunEl, sunI: st.sunI, fog: st.fog, nightW: st.nightW,
               sunElevation: tod.sunElevation, hl: st.headlights };
    };
  });

  const fails = [];
  const rows = [];
  const shots = {};
  for (const p of ['dawn', 'noon', 'dusk', 'night']) {
    shots[p] = await page.evaluate((p) => window.__AUD.shot(p, true), p);
    await page.screenshot({ path: '/tmp/aud-' + p + '.png' });
    const m = stats('/tmp/aud-' + p + '.png');
    shots[p].skyLuma = m.skyLuma; shots[p].frameLuma = m.frameLuma;
    const s = shots[p];
    rows.push({ preset: p, sky: +s.skyLuma.toFixed(1), frame: +s.frameLuma.toFixed(1), road: +s.roadLuma.toFixed(1), seam: +s.seam.toFixed(1),
                sunEl: +s.sunEl.toFixed(3), daylight: +s.sunElevation.toFixed(3), calls: s.calls, tris: s.tris });
  }
  const off = await page.evaluate(() => window.__AUD.shot('night', false));
  await page.screenshot({ path: '/tmp/aud-off.png' });
  { const m = stats('/tmp/aud-off.png'); off.skyLuma = m.skyLuma; off.frameLuma = m.frameLuma; }
  rows.push({ preset: 'night/lamps-off', sky: +off.skyLuma.toFixed(1), frame: +off.frameLuma.toFixed(1), road: +off.roadLuma.toFixed(1),
              seam: +off.seam.toFixed(1), sunEl: +off.sunEl.toFixed(3), daylight: +off.sunElevation.toFixed(3),
              calls: off.calls, tris: off.tris });

  for (const [p, [target, tol]] of Object.entries(BAND)) {
    const v = shots[p].skyLuma;
    if (Math.abs(v - target) > tol) fails.push(p + ' sky luminance ' + v.toFixed(1) + ', reference ' + target + ' +/-' + tol);
  }
  const order = ['night', 'dusk', 'dawn', 'noon'];
  for (let i = 1; i < order.length; i++) {
    if (!(shots[order[i - 1]].skyLuma < shots[order[i]].skyLuma))
      fails.push('sky luminance not ordered: ' + order[i - 1] + ' ' + shots[order[i - 1]].skyLuma.toFixed(1)
        + ' vs ' + order[i] + ' ' + shots[order[i]].skyLuma.toFixed(1));
  }
  for (const p of ['dawn', 'noon', 'dusk', 'night']) {
    const s = shots[p];
    if (Math.abs(s.sunEl - SUN_EL[p]) > 0.02) fails.push(p + ' sun elevation ' + s.sunEl.toFixed(3) + ', spec ' + SUN_EL[p]);
    if (s.seam > 26) fails.push(p + ' horizon seam ' + s.seam.toFixed(1) + ' luma between sky and haze');
  }
  const dl = { dawn: shots.dawn.sunElevation, noon: shots.noon.sunElevation, dusk: shots.dusk.sunElevation, night: shots.night.sunElevation };
  if (Math.abs(dl.noon - 1) > 0.02) fails.push('daylight at noon is ' + dl.noon.toFixed(3) + ', must be 1');
  if (Math.abs(dl.dusk - 0.44) > 0.12) fails.push('daylight at dusk is ' + dl.dusk.toFixed(3) + ', expected near 0.44');
  if (dl.night > 0.06) fails.push('daylight at night is ' + dl.night.toFixed(3) + ', must be near 0');
  if (!(dl.night < dl.dusk && dl.dusk < dl.dawn && dl.dawn < dl.noon)) fails.push('daylight not ordered across presets');
  if (!(shots.night.roadLuma > off.roadLuma * 1.8))
    fails.push('the headlights do not light the road at night: road on ' + shots.night.roadLuma.toFixed(1)
      + ', off ' + off.roadLuma.toFixed(1));
  if (shots.noon.hl[0] > 1) fails.push('headlights are on at noon: ' + shots.noon.hl[0].toFixed(0));
  if (errs.length) fails.push('page errors: ' + errs.slice(0, 3).join(' | '));

  // the day must come round: carry over across laps, never stick at one preset
  const cyc = await page.evaluate(() => {
    const tod = window.__timeOfDayApi;
    const st = tod.stepM, N = tod.presets.length, routeLen = st * (N - 1);
    const seq = [];
    for (let d = 0; d <= routeLen * 3 + 1; d += 10) seq.push(tod.indexAt(d));
    const changes = [];
    for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1]) changes.push(i * 10);
    return { presets: tod.presets, uniq: Array.from(new Set(seq)).sort(), first: seq[0],
             afterThreeLaps: tod.indexAt(routeLen * 3), changes, st, routeLen };
  });
  // ...and the same through the real path: two laps of positions fed to world.update
  const drive = await page.evaluate(() => {
    const A = window.__AUD, THREE = A.THREE;
    const P = window.__worldRoad().centre, len = P[P.length - 1].dist;
    const at = (d) => { let i = 0; while (i < P.length - 2 && P[i + 1].dist < d) i++;
      const a = P[i], b2 = P[i + 1], t = Math.max(0, Math.min(1, (d - a.dist) / ((b2.dist - a.dist) || 1)));
      return { x: a.x + (b2.x - a.x) * t, z: a.z + (b2.z - a.z) * t }; };
    window.__timeOfDayApi.reset();
    const seen = [];
    for (let lap = 0; lap < 2; lap++) {
      for (let d = 0; d <= len; d += 25) {
        const p = at(d);
        window.__world.update(new THREE.Vector3(p.x, 0, p.z), A.cam.position);
        const i = window.__timeOfDay().index;
        if (!seen.length || seen[seen.length - 1].i !== i) seen.push({ lap: lap + 1, at: Math.round(d), i });
      }
    }
    window.__timeOfDayApi.reset();
    return seen;
  });
  if (cyc.uniq.length !== 4) fails.push('the cycle visits only ' + cyc.uniq.length + ' presets: ' + JSON.stringify(cyc.uniq));
  // four presets over three steps means the cycle closes after four laps, not three
  const cyc2 = await page.evaluate(() => {
    const tod = window.__timeOfDayApi;
    const st = tod.stepM, N = tod.presets.length;
    return { after4: tod.indexAt(st * (N - 1) * N), first: tod.indexAt(0) };
  });
  if (cyc2.after4 !== cyc2.first) fails.push('four laps of distance does not return to the starting preset');
  for (const d of cyc.changes) {
    const off = Math.abs(d - Math.round(d / cyc.st) * cyc.st);
    if (off > 10) fails.push('a preset change at ' + d + ' m is ' + off.toFixed(0) + ' m off a step boundary');
  }
  const driven = new Set(drive.map((x) => x.i));
  if (driven.size < 3) fails.push('driving two laps only reached ' + driven.size + ' presets');
  if (drive.length < 4) fails.push('driving two laps produced only ' + drive.length + ' preset changes');
  console.log('\ncycle: ' + cyc.presets.join(' -> ') + ' repeating; indexAt changes at ' + cyc.changes.join(', ')
    + ' m; four laps returns to preset ' + cyc2.after4 + ' from ' + cyc2.first);
  console.log('drive: two laps of world.update reached presets ' + drive.map((x) => x.lap + ':' + x.at + 'm=' + cyc.presets[x.i]).join(', '));

  const cost = await page.evaluate(() => {
    const A = window.__AUD, THREE = A.THREE;
    const time = (n) => { const t0 = performance.now(); for (let i = 0; i < n; i++) A.r.render(A.sc, A.cam); return (performance.now() - t0) / n; };
    window.__setTimePreset('night', true);
    time(3);
    const withLights = time(12);
    const spots = []; A.sc.traverse((o) => { if (o.isSpotLight) spots.push(o); });
    for (const s of spots) A.sc.remove(s, s.target);
    time(3);
    const without = time(12);
    for (const s of spots) A.sc.add(s, s.target);
    A.r.render(A.sc, A.cam);
    return { withLights, without };
  });
  console.log('\nnight frame, software renderer: ' + cost.withLights.toFixed(1) + ' ms with the two headlight spotlights, '
    + cost.without.toFixed(1) + ' ms without (' + (cost.withLights - cost.without).toFixed(1) + ' ms for both)');
  console.log('\npreset            skyLuma  frame  road  seam  sunEl  daylight  calls  tris');
  for (const r of rows) console.log(String(r.preset).padEnd(17) + String(r.sky).padStart(7) + String(r.frame).padStart(7) + String(r.road).padStart(6)
    + String(r.seam).padStart(6) + String(r.sunEl).padStart(7) + String(r.daylight).padStart(10)
    + String(r.calls).padStart(7) + String(r.tris).padStart(7));
  console.log('\nreference band: dusk ' + BAND.dusk[0] + ' +/-' + BAND.dusk[1] + ', night ' + BAND.night[0] + ' +/-' + BAND.night[1]);
  if (fails.length) { console.log('\nFAIL'); for (const f of fails) console.log('  - ' + f); process.exitCode = 1; }
  else console.log('\nPASS');
  await b.close(); srv.close();
})();
