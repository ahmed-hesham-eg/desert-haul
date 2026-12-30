const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1568, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1500);
  await p.click('#dhCam'); await sleep(1200); await p.click('#dhCam'); await sleep(2500);
  const r = await p.evaluate(() => {
    const out = {}; const T = { eye: window.__CAM, camera: window.__CAM };
    const wp = (o) => { const m = o.matrixWorld.elements; return [ +m[12].toFixed(3), +m[13].toFixed(3), +m[14].toFixed(3) ]; };
    if (T.eye) out.eye = wp(T.eye);
    if (T.eyeTarget) out.eyeTarget = wp(T.eyeTarget);
    const cab = window.__CAB_ROOT;
    const sw = cab && cab.getObjectByName('SteeringWheel');
    if (sw) out.hubNode = wp(sw);
    for (const nm of ['Object_6', 'Object_18', 'Gauge_Faces']) {
      const o = cab && cab.getObjectByName(nm);
      if (!o) continue;
      const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
      o.traverse((c) => { if (!c.isMesh || !c.geometry) return; c.geometry.computeBoundingBox(); const bb = c.geometry.boundingBox; const m = c.matrixWorld.elements;
        for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
          const w = [m[0]*x + m[4]*y + m[8]*z + m[12], m[1]*x + m[5]*y + m[9]*z + m[13], m[2]*x + m[6]*y + m[10]*z + m[14]];
          for (let i = 0; i < 3; i++) { if (w[i] < mn[i]) mn[i] = w[i]; if (w[i] > mx[i]) mx[i] = w[i]; } } });
      out[nm] = { min: mn.map((v) => +v.toFixed(3)), max: mx.map((v) => +v.toFixed(3)), size: [0, 1, 2].map((i) => +(mx[i] - mn[i]).toFixed(3)) };
    }
    const cam = window.__CAM || window.__camera || (window.__STATS && window.__STATS.cam);
    if (cam && cam.isCamera) { const m = cam.matrixWorld.elements; out.camWorld = [ +m[12].toFixed(3), +m[13].toFixed(3), +m[14].toFixed(3) ]; out.fov = +cam.fov.toFixed(2); out.aspect = +cam.aspect.toFixed(3); out.camMode = window.__STATS && window.__STATS.camMode; }
    if (T.eye && sw) { const a = wp(T.eye), c = wp(sw); out.dist = +Math.hypot(a[0] - c[0], a[1] - c[1], a[2] - c[2]).toFixed(3); }
    return out;
  });
  console.log(JSON.stringify(r));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
