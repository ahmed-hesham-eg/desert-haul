const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--disable-dev-shm-usage', '--allow-file-access-from-files', '--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1568, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1500);
  await p.click('#dhCam'); await sleep(1000); await p.click('#dhCam'); await sleep(2000);
  const r = await p.evaluate(() => {
    const cam = window.__CAM; const cab = window.__CAB_ROOT; const out = {};
    if (cam) {
      const m = cam.matrixWorld.elements;
      out.cam = [ +m[12].toFixed(3), +m[13].toFixed(3), +m[14].toFixed(3) ];
      // forward vector is -Z of the camera in world space
      const f = { x: -m[8], y: -m[9], z: -m[10] };
      out.pitchDeg = +(Math.atan2(f.y, Math.hypot(f.x, f.z)) * 180 / Math.PI).toFixed(2);
      out.fov = +cam.fov.toFixed(2);
    }
    const box = (nm) => { const o = cab && cab.getObjectByName(nm); if (!o) return null;
      const bb = new (window.THREE ? THREE.Box3 : Object)();
      let mn = 1e9, mx = -1e9;
      o.traverse((c) => { if (!c.isMesh || !c.geometry) return; c.geometry.computeBoundingBox(); const g = c.geometry.boundingBox; const m = c.matrixWorld.elements;
        for (const x of [g.min.x, g.max.x]) for (const y of [g.min.y, g.max.y]) for (const z of [g.min.z, g.max.z]) {
          const wy = m[1]*x + m[5]*y + m[9]*z + m[13]; if (wy < mn) mn = wy; if (wy > mx) mx = wy; } });
      return [ +mn.toFixed(3), +mx.toFixed(3) ]; };
    out.dashY = box('Object_17');
    out.dash18Y = box('Object_18');
    out.hubY = box('SteeringWheel');
    out.rimY = box('Object_6');
    return out;
  });
  console.log(JSON.stringify(r));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
