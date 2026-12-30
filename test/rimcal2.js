const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const W = 1600, H = 720;
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument(() => {
    window.__CAB_EYE = { x: 0.486, y: 2.358, z: 6.045, tx: 0.486, ty: 2.358 - 20*Math.sin(4.5*Math.PI/180), tz: 6.045 + 20*Math.cos(4.5*Math.PI/180) };
    window.__CAB_FOV = 31;
  });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  await p.click('#dhCam'); await sleep(900); await p.click('#dhCam'); await sleep(2200);
  const r = await p.evaluate((DELTAS) => {
    const cab = window.__CAB_ROOT, cam = window.__camera, TH = window.__THREE;
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*innerWidth, (0.5-q.y*0.5)*innerHeight ]; };
    const box = (o) => { let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
      o.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return; m2.geometry.computeBoundingBox(); const bb = m2.geometry.boundingBox;
        for (const x of [bb.min.x,bb.max.x]) for (const y of [bb.min.y,bb.max.y]) for (const z of [bb.min.z,bb.max.z]) {
          const s = proj(new TH.Vector3(x,y,z).applyMatrix4(m2.matrixWorld));
          if (s[0]<x0)x0=s[0]; if (s[0]>x1)x1=s[0]; if (s[1]<y0)y0=s[1]; if (s[1]>y1)y1=s[1]; } });
      return {x:[x0,x1],y:[y0,y1]}; };
    const swNode = cab.getObjectByName('SteeringWheel');
    const rims = swNode ? swNode.children.filter(c => /Object_(6|18)$/.test(c.name)) : [];
    const rim = { children: rims, parentWorld: rims.length ? rims[0].parent.matrixWorld.clone() : null };
    const dash = cab.getObjectByName('Object_17');
    const base = rims.map(c => c.position.clone());
    const out = { rimNodes: rims.map(c=>c.name), rows: [] };
    const shift = (d) => {
      const up = new TH.Vector3(0, d, 0);
      rims.forEach((c, i) => {
        const inv = new TH.Matrix4().copy(c.parent.matrixWorld).invert();
        const world = base[i].clone().applyMatrix4(c.parent.matrixWorld).add(up);
        c.position.copy(world.applyMatrix4(inv));
      });
      cab.updateMatrixWorld(true);
      cam.updateMatrixWorld(); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    };
    for (const d of DELTAS) {
      shift(d);
      const rb = box({ traverse: (f) => rims.forEach(f) });
      const db = dash ? box(dash) : null;
      out.rows.push({ d, crownPx: +rb.y[0].toFixed(1), crownPct: +(100*rb.y[0]/innerHeight).toFixed(2),
        centrePct: +(100*((rb.y[0]+rb.y[1])/2)/innerHeight).toFixed(2), diamPx: +(rb.y[1]-rb.y[0]).toFixed(1),
        diamPct: +(100*(rb.y[1]-rb.y[0])/innerHeight).toFixed(2),
        leftPct: +(100*rb.x[0]/innerWidth).toFixed(2), rightPct: +(100*rb.x[1]/innerWidth).toFixed(2),
        dashTopPct: db ? +(100*db.y[0]/innerHeight).toFixed(2) : null });
    }
    shift(0);
    out.wheelUpModelUnits = 1.87;
    out.cabPivotScale = +cab.parent.scale.x.toFixed(6);
    return out;
  }, [0, 0.02, 0.05, 0.10, 0.15, -0.05]);
  console.log(JSON.stringify(r, null, 1));
  await p.screenshot({ path: '/tmp/photo/cal2.png' });
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
