// Steering-wheel clip diagnostic. Reproduces the live build, drives the wheel
// through the real touch path, and measures what moves and what it covers.
// ROOT=... ANGLES=0,45,... OUT=/tmp/wheel node test/wheelclip.js
const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.ogg': 'audio/ogg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.ico': 'image/x-icon' };
const root = process.env.ROOT || '/workspace/live-0902';
const OUT = process.env.OUT || '/tmp/wheel';
const ANGLES = (process.env.ANGLES || '0,45').split(',').map(Number);
const PORT = Number(process.env.PORT || 8111);
fs.mkdirSync(OUT, { recursive: true });
const srv = http.createServer((req, res) => {
  let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => {
    if (e) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d);
  });
});

const T0=Date.now();const log=(m)=>console.error('['+((Date.now()-T0)/1000).toFixed(1)+'s] '+m);
(async () => {
  log('start');
  await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
  const b = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--hide-scrollbars', '--mute-audio']
  });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  const logs = []; p.on('console', m => { const t = m.text(); if (/WHEEL|wheel|split/i.test(t)) logs.push(t); });
  await p.goto('http://127.0.0.1:' + PORT + '/index.html', { waitUntil: 'load', timeout: 90000 });
  log('loaded');
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  log('ready');
  await p.click('#go'); await sleep(1200);
  for (let i = 0; i < 10; i++) {
    const m = await p.evaluate(() => (window.__STATS || {}).camMode);
    if (m === 'cockpit') break;
    await p.evaluate(() => document.getElementById('dhCam').click()); await sleep(900);
  }
  await p.evaluate(() => { window.__FREEZE = true; });

  await p.evaluate(() => {
    const THREE = window.__THREE;
    window.__setup = () => {
      const spin = window.__truck.cab.wheelSpin;
      const meshes = []; window.__scene.traverse(o => { if (o.isMesh) meshes.push(o); });
      window.__meshes = meshes;
      window.__base = meshes.map(m => { m.updateWorldMatrix(true, false); return m.matrixWorld.clone(); });
      window.__spin = spin;
      const cd = window.__truck.cab.centreDisplay;
      window.__gauge = (cd && cd.mesh) ? cd.mesh.parent : null;
      const inside = []; spin.traverse(o => { if (o.isMesh) inside.push(o); });
      window.__inside = inside;
      // wheel centre in world space and the rim radius, from the pivot itself
      const wp = new THREE.Vector3().setFromMatrixPosition(spin.matrixWorld);
      let maxR = 0;
      for (const m of inside) {
        const pa = m.geometry.attributes.position;
        const v = new THREE.Vector3();
        for (let i = 0; i < pa.count; i += 7) { v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); maxR = Math.max(maxR, v.distanceTo(wp)); }
      }
      const dashes = [];
      window.__scene.traverse(o => { if (o.isMesh && /dash|dashbd|Dash/i.test((o.name || '') + ' ' + ((o.material && o.material.name) || ''))) dashes.push(o); });
      window.__dashes = dashes;
      const dInfo = dashes.slice(0, 6).map(o => ({ name: o.name || '(anon)', mat: (o.material && o.material.name) || null,
        box: (() => { const bb = new THREE.Box3().setFromObject(o); return { min: bb.min.toArray().map(v => +v.toFixed(3)), max: bb.max.toArray().map(v => +v.toFixed(3)) }; })() }));
      return {
        dashCandidates: dInfo,
        spinName: spin.name, mountName: spin.parent ? spin.parent.name : null,
        insideCount: inside.length,
        insideNames: inside.map(o => o.name || '(anon)'),
        insideGeom: inside.map(o => ({ name: o.name || '(anon)', type: o.geometry.type,
          verts: o.geometry.attributes.position.count,
          worldBox: (() => { const bb = new THREE.Box3().setFromObject(o); return { min: bb.min.toArray().map(v => +v.toFixed(3)), max: bb.max.toArray().map(v => +v.toFixed(3)) }; })() })),
        gaugeName: window.__gauge ? (window.__gauge.name || '(anon)') : null,
        gaugeInsideSpin: window.__gauge ? (() => { let q = window.__gauge, hit = false; while (q) { if (q === spin) hit = true; q = q.parent; } return hit; })() : null,
        spinWorld: wp.toArray().map(v => +v.toFixed(3)),
        rimRadiusWorld: +maxR.toFixed(4),
        camToHub: +wp.distanceTo(window.__camera.position).toFixed(4),
        wheelDeg: window.__STATS.wheelDeg
      };
    };
    // project a mesh's own vertices (not its AABB) to screen px, ignoring anything behind the near plane
    window.__vproj = (obj) => {
      const cam = window.__camera, W = innerWidth, H = innerHeight;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, zmin = 1e9, zmax = -1e9, n = 0;
      obj.traverse((o) => {
        if (!o.isMesh) return;
        const pa = o.geometry.attributes.position, v = new THREE.Vector3();
        for (let i = 0; i < pa.count; i += 2) {
          v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld);
          const z = -v.clone().applyMatrix4(cam.matrixWorldInverse).z;
          zmin = Math.min(zmin, z); zmax = Math.max(zmax, z);
          if (z <= 0.05) continue;
          v.project(cam); n++;
          const px = (v.x * 0.5 + 0.5) * W, py = (-v.y * 0.5 + 0.5) * H;
          x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
        }
      });
      if (!n) return null;
      return { x0: Math.round(x0), y0: Math.round(y0), x1: Math.round(x1), y1: Math.round(y1),
        w: Math.round(x1 - x0), h: Math.round(y1 - y0), near: +zmin.toFixed(3), far: +zmax.toFixed(3), verts: n };
    };
    window.__measure = () => {
      const THREE = window.__THREE, scene = window.__scene, spin = window.__spin;
      scene.updateMatrixWorld(true);
      const moved = [];
      window.__meshes.forEach((m, i) => {
        const b = window.__base[i], e = m.matrixWorld.elements, be = b.elements;
        let d = 0; for (let k = 0; k < 16; k++) d = Math.max(d, Math.abs(e[k] - be[k]));
        if (d > 1e-7) moved.push({ name: m.name || '(anon)', d: +d.toFixed(5) });
      });
      const insideMoved = window.__inside.filter(m => moved.some(x => x.name === (m.name || '(anon)'))).length;
      const wp = new THREE.Vector3().setFromMatrixPosition(spin.matrixWorld);
      const sc = new THREE.Vector3(); spin.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), sc);
      return {
        wheelDeg: window.__STATS.wheelDeg,
        steerRad: +(window.__STATS.steerAngle || 0).toFixed(4),
        spinRotZ: +spin.rotation.z.toFixed(4),
        spinWorldPos: wp.toArray().map(v => +v.toFixed(4)),
        spinWorldScale: sc.toArray().map(v => +v.toFixed(5)),
        movedCount: moved.length, movedNames: moved.slice(0, 40).map(x => x.name),
        insideMoved,
        inside: window.__inside.map(m => ({ name: m.name || '(anon)', box: window.__vproj(m) })),
        gaugeBox: window.__gauge ? window.__vproj(window.__gauge) : null,
        inDash: (window.__dashes || []).slice(0, 6).map((d) => {
          const bb = new THREE.Box3().setFromObject(d);
          let hit = 0, tot = 0;
          for (const m of window.__inside) {
            const pa = m.geometry.attributes.position, v = new THREE.Vector3();
            for (let i = 0; i < pa.count; i += 5) { tot++; v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); if (bb.containsPoint(v)) hit++; }
          }
          return { dash: d.name || '(anon)', hit, tot };
        }),
        camPos: window.__camera.position.toArray().map(v => +v.toFixed(3))
      };
    };
    // pixel coverage: render with and without the spin pivot, diff in the drawing buffer
    window.__cover = (rects) => {
      const r = window.__renderer, gl = r.getContext(), scene = window.__scene, cam = window.__camera;
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight;
      const grab = () => { r.render(scene, cam); const buf = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, buf); return buf; };
      const A = grab(); window.__spin.visible = false; const B = grab(); window.__spin.visible = true; r.render(scene, cam);
      const sx = innerWidth / W, sy = innerHeight / H;
      let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
      const per = (rects || []).map(() => 0);
      for (let y = 0; y < H; y++) {
        const py = H - 1 - y;
        for (let x = 0; x < W; x++) {
          const i = (py * W + x) * 4;
          const d = Math.abs(A[i] - B[i]) + Math.abs(A[i + 1] - B[i + 1]) + Math.abs(A[i + 2] - B[i + 2]);
          if (d < 9) continue;
          n++;
          const cxp = x * sx, cyp = y * sy;
          if (cxp < x0) x0 = cxp; if (cxp > x1) x1 = cxp;
          if (cyp < y0) y0 = cyp; if (cyp > y1) y1 = cyp;
          for (let k = 0; k < (rects || []).length; k++) {
            const R = rects[k];
            if (R && cxp >= R.x0 && cxp <= R.x1 && cyp >= R.y0 && cyp <= R.y1) per[k]++;
          }
        }
      }
      return { bufW: W, bufH: H, px: +sx.toFixed(4), count: n,
        bbox: n ? { x0: Math.round(x0), y0: Math.round(y0), x1: Math.round(x1), y1: Math.round(y1), w: Math.round(x1 - x0), h: Math.round(y1 - y0) } : null,
        perRect: per };
    };
  });

  log('cockpit');
  const setup = await p.evaluate(() => window.__setup());
  log('setup done');
  const cal = await p.evaluate(() => {
    const el = document.getElementById('wheel');
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, rw = r.width / 2;
    const mk = (t, x, y) => new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 71, pointerType: 'touch', isPrimary: true });
    const before = window.__STATS.wheelDeg;
    const rad = 0.8 * rw, a = 30 * Math.PI / 180;
    el.dispatchEvent(mk('pointerdown', cx + rad, cy));
    el.dispatchEvent(mk('pointermove', cx + Math.cos(a) * rad, cy + Math.sin(a) * rad));
    return { before, after: window.__STATS.wheelDeg, rect: { w: Math.round(r.width), h: Math.round(r.height) }, cx: Math.round(cx), cy: Math.round(cy) };
  });
  await sleep(1800);
  const calSettled = await p.evaluate(() => {
    const el = document.getElementById('wheel'); const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = 0.8 * r.width / 2;
    const mk = (t, x, y) => new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 71, pointerType: 'touch', isPrimary: true });
    el.dispatchEvent(mk('pointerup', cx + rad, cy));
    return window.__STATS.wheelDeg;
  });
  await sleep(1500);
  const sign = (calSettled - cal.before) >= 0 ? 1 : -1;

  const drive = async (target) => p.evaluate((target, sign) => {
    const el = document.getElementById('wheel');
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, rw = r.width / 2;
    const mk = (t, x, y) => new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 72, pointerType: 'touch', isPrimary: true });
    const cur = window.__STATS.wheelDeg;
    const need = target - cur;
    const dzDeg = (2 / (rw * 0.75)) * 180 / Math.PI;
    const arc = sign * (Math.abs(need) + dzDeg) * Math.PI / 180;
    const rad = 0.8 * rw;
    el.dispatchEvent(mk('pointerdown', cx + rad, cy));
    // a single move of more than half a turn is unwrapped to a small delta, so walk it in
    // steps of 90 degrees: that is what a finger actually does around the rim
    const total = arc, STEP = Math.PI / 2;
    const n = Math.max(1, Math.ceil(Math.abs(total) / STEP));
    for (let k = 1; k <= n; k++) {
      const a2 = total * (k / n);
      el.dispatchEvent(mk('pointermove', cx + Math.cos(a2) * rad, cy + Math.sin(a2) * rad));
    }
    return { asked: target, arcDeg: +(arc * 180 / Math.PI).toFixed(1), steps: n };
  }, target, sign);
  const release = async () => p.evaluate(() => {
    const el = document.getElementById('wheel');
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = 0.8 * r.width / 2;
    const mk = (t, x, y) => new PointerEvent(t, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 72, pointerType: 'touch', isPrimary: true });
    el.dispatchEvent(mk('pointerup', cx + rad, cy));
  });

  const rows = [];
  let clusterRest = null;
  const jsonl = path.join(OUT, 'rows.jsonl');
  const done = fs.existsSync(jsonl) ? fs.readFileSync(jsonl, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
  for (const d0 of done) { rows.push(d0); if (!clusterRest && d0.gaugeBox) clusterRest = d0.gaugeBox; }
  for (const target of ANGLES) {
    if (rows.some(r => r.target === target)) continue;
    await drive(target);
    let deg = 0;
    for (let i = 0; i < 40; i++) {
      await sleep(80);
      deg = await p.evaluate(() => window.__STATS.wheelDeg);
      if (Math.abs(deg - target) < 1.5) break;
    }
    log('angle '+target+' reached '+deg);
    const m = await p.evaluate(() => window.__measure());
    log('measured');
    if (!clusterRest && m.gaugeBox) clusterRest = m.gaugeBox;
    const cov = await p.evaluate((rest) => window.__cover([rest]), clusterRest);
    log('covered');
    const f = path.join(OUT, 'w-' + String(target).padStart(3, '0') + '.jpg');
    const du = await p.evaluate(() => { window.__renderer.render(window.__scene, window.__camera); return window.__renderer.domElement.toDataURL('image/jpeg', 0.82); });
    fs.writeFileSync(f, Buffer.from(du.split(',')[1], 'base64'));
    log('captured');
    const row = { target, reached: m.wheelDeg, cov, file: f, ...m };
    rows.push(row);
    fs.appendFileSync(jsonl, JSON.stringify(row) + '\n');
    await release();
    await sleep(400);
  }
  console.log(JSON.stringify({ setup, cal, calSettled, sign, clusterRest, rows, errs: errs.slice(0, 3), logs: logs.slice(0, 12) }, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
