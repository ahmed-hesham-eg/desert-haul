const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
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
  const r = await p.evaluate(() => {
    const cab = window.__CAB_ROOT, TH = window.__THREE;
    const cam = window.__camera;
    const refresh = () => { cab.updateMatrixWorld(true); cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); };
    refresh();
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const gf = cab.getObjectByName('Gauge_Faces');
    let gx0=1e9,gx1=-1e9,gy0=1e9,gy1=-1e9;
    gf.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return; const pos = m2.geometry.attributes.position; const v = new TH.Vector3();
      for (let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(m2.matrixWorld); const s=proj(v);
        if(s[0]<gx0)gx0=s[0]; if(s[0]>gx1)gx1=s[0]; if(s[1]<gy0)gy0=s[1]; if(s[1]>gy1)gy1=s[1]; } });
    const swNode = cab.getObjectByName('SteeringWheel');
    const rims = swNode.children.filter(c => /^Object_(6|18)$/.test(c.name));
    const base = rims.map(c => c.position.clone());
    const setD = (eff) => { const up = new TH.Vector3(0, eff - 1.46, 0);
      rims.forEach((c,i) => { const inv = new TH.Matrix4().copy(c.parent.matrixWorld).invert();
        const w = base[i].clone().applyMatrix4(c.parent.matrixWorld).add(up); c.position.copy(w.applyMatrix4(inv)); });
      refresh(); };
    const out = { gaugeFaces: [ +gx0.toFixed(1), +gy0.toFixed(1), +gx1.toFixed(1), +gy1.toFixed(1) ], rows: [] };
    for (let eff = 1.46; eff >= 0.9; eff -= 0.02) {
      setD(eff);
      let crown = 1e9, overDial = 1e9, hubY = 1e9, x0 = 1e9, x1 = -1e9;
      rims.forEach((rn) => rn.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return;
        const pos = m2.geometry.attributes.position; const v = new TH.Vector3();
        for (let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(m2.matrixWorld);
          const vz = v.clone().applyMatrix4(cam.matrixWorldInverse).z; if (vz > -0.05) continue;
          const s = proj(v);
          if (s[1] < crown) crown = s[1];
          if (s[0] < x0) x0 = s[0]; if (s[0] > x1) x1 = s[0];
          if (s[0] >= gx0 - 6 && s[0] <= gx1 + 6 && s[1] < overDial) overDial = s[1]; } }));
      out.rows.push({ eff:+eff.toFixed(2), crownPx:+crown.toFixed(1), crownPct:+(100*crown/720).toFixed(2),
        arcOverDialPx:+overDial.toFixed(1), clearancePx:+(overDial - gy1).toFixed(1),
        leftPct:+(100*x0/1600).toFixed(2), rightPct:+(100*x1/1600).toFixed(2) });
    }
    setD(1.46);
    return out;
  });
  console.log(JSON.stringify(r));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
