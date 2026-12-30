const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const VARIANTS = JSON.parse(process.argv[2]);
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  for (const v of VARIANTS) {
    const p = await b.newPage();
    await p.setViewport({ width: 1568, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await p.evaluateOnNewDocument((eye) => { window.__CAB_EYE = eye; }, v.eye);
    await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
    await p.waitForFunction('window.__READY === true', { timeout: 120000 });
    await p.click('#go'); await sleep(1500);
    await p.click('#dhCam'); await sleep(1200);
    await p.click('#dhCam'); await sleep(3000);
    await p.screenshot({ path: v.out });
    const st = await p.evaluate(() => {
      const cam = window.__CAM; const r = { fov: cam && +cam.fov.toFixed(2), cam: cam && [ +cam.matrixWorld.elements[12].toFixed(2), +cam.matrixWorld.elements[13].toFixed(2), +cam.matrixWorld.elements[14].toFixed(2) ] };
      const g = window.__CAB_ROOT && window.__CAB_ROOT.getObjectByName('Gauge_Faces');
      if (g) { const m = g.matrixWorld.elements; r.dial = [ +m[12].toFixed(3), +m[13].toFixed(3), +m[14].toFixed(3) ]; }
      return r;
    });
    console.log(JSON.stringify({ name: v.name, st }));
    await p.close();
  }
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
