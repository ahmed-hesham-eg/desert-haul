const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const out = process.argv[2] || '/tmp/photo/g1-eye.png';
const W = +(process.argv[3] || 1568), H = +(process.argv[4] || 720);
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const logs = []; p.on('pageerror', e => logs.push('ERR ' + e.message));
  p.on('console', m => { const t = m.text(); if (/CAB|transmission|asset/i.test(t)) logs.push(t.slice(0, 200)); });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1500);
  await p.click('#dhCam'); await sleep(1200);
  await p.click('#dhCam'); await sleep(1800);
  await p.screenshot({ path: out });
  const st = await p.evaluate(() => {
    const r = { cam: window.__STATS && window.__STATS.camMode, calls: window.__STATS && window.__STATS.calls,
      tris: window.__STATS && window.__STATS.tris, stamp: window.__VERSION || (window.__STATS && window.__STATS.stamp) || null,
      wheelDeg: window.__STATS && window.__STATS.wheelDeg, roadDeg: window.__STATS && window.__STATS.roadDeg };
    const root = window.__CAB_ROOT;
    if (root) {
      const w = (o) => { const m = o.matrixWorld.elements; return [ +m[12].toFixed(3), +m[13].toFixed(3), +m[14].toFixed(3) ]; };
      const sw = root.getObjectByName('SteeringWheel');
      if (sw) { r.hubWorld = w(sw); r.swScale = +sw.matrixWorld.elements[0].toFixed(4);
        if (sw.geometry) { sw.geometry.computeBoundingBox(); const bb = sw.geometry.boundingBox;
          const m = sw.matrixWorld.elements; const top = []; const bot = [];
          const xs=[bb.min.x,bb.max.x], ys=[bb.min.y,bb.max.y], zs=[bb.min.z,bb.max.z];
          for (const x of xs) for (const y of ys) for (const z of zs) {
            const wy = m[1]*x + m[5]*y + m[9]*z + m[13]; const wz = m[2]*x + m[6]*y + m[10]*z + m[14];
            top.push([+wy.toFixed(3), +wz.toFixed(3)]); bot.push(wy);
          }
          r.swBoxY = [ +Math.min(...bot).toFixed(3), +Math.max(...bot).toFixed(3) ];
        } }
      const dial = root.getObjectByName('Gauge_Faces'); if (dial) r.dialWorld = w(dial);
    }
    const cam = (window.__CAM || window.__camera || (window.__STATS && window.__STATS.cam));
    if (cam && cam.isCamera) { const m = cam.matrixWorld.elements; r.camWorld = [ +m[12].toFixed(3), +m[13].toFixed(3), +m[14].toFixed(3) ]; r.camFov = cam.fov; r.camAspect = +cam.aspect.toFixed(3); }
    if (root) { const rows = [];
      root.traverse((o) => { if (!o.isMesh || !o.visible) return; if (!o.geometry) return;
        o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox; const m = o.matrixWorld.elements;
        let ymin = 1e9, ymax = -1e9, zmin = 1e9, zmax = -1e9;
        for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
          const wy = m[1]*x + m[5]*y + m[9]*z + m[13]; const wz = m[2]*x + m[6]*y + m[10]*z + m[14];
          if (wy < ymin) ymin = wy; if (wy > ymax) ymax = wy; if (wz < zmin) zmin = wz; if (wz > zmax) zmax = wz; }
        rows.push([o.name || (o.parent && o.parent.name) || '?', +ymin.toFixed(2), +ymax.toFixed(2), +zmin.toFixed(2), +zmax.toFixed(2)]); });
      r.meshBox = rows; }
    return r;
  });
  console.log(JSON.stringify({ st, logs: logs.slice(0, 8) }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
