const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1280, height: 640, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(2500);
  const info = async () => p.evaluate(() => {
    const root = window.__TRUCK_ROOT, tr = root && root.getObjectByName('trailer');
    const cam = window.__CAM;
    const out = {};
    if (cam) { const m = cam.matrixWorld.elements; out.cam = [ +m[12].toFixed(2), +m[13].toFixed(2), +m[14].toFixed(2) ]; out.fov = +cam.fov.toFixed(1); }
    if (tr) {
      let minz = 1e9, maxz = -1e9, miny = 1e9, maxy = -1e9, minx = 1e9, maxx = -1e9;
      tr.traverse((o) => { if (!o.isMesh || !o.geometry) return; o.geometry.computeBoundingBox(); const bb = o.geometry.boundingBox; const m = o.matrixWorld.elements;
        for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
          const wx = m[0]*x + m[4]*y + m[8]*z + m[12]; const wy = m[1]*x + m[5]*y + m[9]*z + m[13]; const wz = m[2]*x + m[6]*y + m[10]*z + m[14];
          if (wx < minx) minx = wx; if (wx > maxx) maxx = wx;
          if (wy < miny) miny = wy; if (wy > maxy) maxy = wy;
          if (wz < minz) minz = wz; if (wz > maxz) maxz = wz; } });
      out.trailerBox = { x: [ +minx.toFixed(2), +maxx.toFixed(2) ], y: [ +miny.toFixed(2), +maxy.toFixed(2) ], z: [ +minz.toFixed(2), +maxz.toFixed(2) ] };
      out.trailerVisible = tr.visible;
      out.calls = window.__STATS && window.__STATS.calls;
    }
    return out;
  });
  console.log('CHASE ' + JSON.stringify(await info()));
  await p.screenshot({ path: '/tmp/photo/chase.png' });
  await p.click('#dhCam'); await sleep(1500);
  console.log('CAM2 ' + JSON.stringify(await info()));
  await p.screenshot({ path: '/tmp/photo/cam2.png' });
  await p.click('#dhCam'); await sleep(1500);
  console.log('CAM3 ' + JSON.stringify(await info()));
  await p.screenshot({ path: '/tmp/photo/cam3.png' });
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
