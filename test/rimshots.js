const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const OFFS = JSON.parse(process.argv[2]);
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument(() => {
    window.__CAB_EYE = { x: 0.486, y: 2.358, z: 6.045, tx: 0.486, ty: 2.358 - 20*Math.sin(4.5*Math.PI/180), tz: 6.045 + 20*Math.cos(4.5*Math.PI/180) };
    window.__CAB_FOV = 31;
  });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  await p.click('#dhCam'); await sleep(900); await p.click('#dhCam'); await sleep(2200);
  await p.evaluate(() => {
    const cab = window.__CAB_ROOT, TH = window.__THREE;
    const swNode = cab.getObjectByName('SteeringWheel');
    const rims = swNode.children.filter(c => /^Object_(6|18)$/.test(c.name));
    const base = rims.map(c => c.position.clone());
    window.__setOff = (eff) => {
      const d = (eff - 1.31) * 0.0774; const up = new TH.Vector3(0, d, 0);  // source units -> world metres
      rims.forEach((c,i) => { const inv = new TH.Matrix4().copy(c.parent.matrixWorld).invert();
        const w = base[i].clone().applyMatrix4(c.parent.matrixWorld).add(up); c.position.copy(w.applyMatrix4(inv)); });
      cab.updateMatrixWorld(true);
    };
    window.__crown = () => {
      const cam = window.__camera; cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
      let y0 = 1e9, x0 = 1e9, x1 = -1e9;
      rims.forEach((rn) => rn.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return;
        const pos = m2.geometry.attributes.position; const v = new TH.Vector3();
        for (let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(m2.matrixWorld);
          const vz = v.clone().applyMatrix4(cam.matrixWorldInverse).z; if (vz > -0.05) continue;
          const s = proj(v); if (s[1]<y0) y0=s[1]; if (s[0]<x0) x0=s[0]; if (s[0]>x1) x1=s[0]; } }));
      return { crownPx:+y0.toFixed(1), crownPct:+(100*y0/720).toFixed(2), leftPct:+(100*x0/1600).toFixed(2), rightPct:+(100*x1/1600).toFixed(2) };
    };
  });
  const out = [];
  for (const eff of OFFS) {
    await p.evaluate((e) => window.__setOff(e), eff);
    await sleep(400);
    const c = await p.evaluate(() => window.__crown());
    await p.screenshot({ path: '/tmp/photo/off-' + String(eff).replace('.', 'p') + '.png' });
    out.push({ eff, ...c });
  }
  console.log(JSON.stringify(out));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
