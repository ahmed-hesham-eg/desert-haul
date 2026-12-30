const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  for (let i = 0; i < 5; i++) {
    const m = await p.evaluate(() => (window.__STATS||{}).camMode);
    if (m === 'cockpit') break;
    await p.click('#dhCam'); await sleep(1600);
  }
  const out = await p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, tr = window.__truck;
    window.__scene.updateMatrixWorld(true); cam.updateMatrixWorld(true);
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const tipL = new TH.Vector3(-0.1169, 1, -0.1687);
    const res = {};
    for (const n of tr.cab.needles) {
      const nm = n.node.name;
      const setRot = (deg) => {
        const q = new TH.Quaternion().setFromAxisAngle(n.axis, deg * Math.PI / 180);
        n.node.quaternion.copy(n.rest).premultiply(q);
        n.node.updateMatrixWorld(true);
        tr.root.updateMatrixWorld(true);
      };
      const canvasAngle = () => {
        const cW = n.node.getWorldPosition(new TH.Vector3());
        const tW = n.node.localToWorld(tipL.clone());
        const cS = proj(cW), tS = proj(tW);
        return { angle: +((Math.atan2(tS[1]-cS[1], tS[0]-cS[0]) * 180 / Math.PI + 360) % 360).toFixed(2),
          cS: cS.map(v=>+v.toFixed(1)), tS: tS.map(v=>+v.toFixed(1)) };
      };
      setRot(0); const a0 = canvasAngle();
      setRot(30); const a30 = canvasAngle();
      setRot(-30); const am30 = canvasAngle();
      res[nm] = { a0, a30, am30 };
    }
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
