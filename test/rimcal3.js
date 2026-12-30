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
    const cab = window.__CAB_ROOT, cam = window.__camera, TH = window.__THREE;
    cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const swNode = cab.getObjectByName('SteeringWheel');
    const rims = swNode.children.filter(c => /^Object_(6|18)$/.test(c.name));
    const out = { rimNodes: rims.map(c=>c.name), camType: cam.type, fov: cam.fov, aspect: +cam.aspect.toFixed(3),
                  camWorld: proj(new TH.Vector3().setFromMatrixPosition(cam.matrixWorld)).map(v=>+v.toFixed(1)),
                  camPos: new TH.Vector3().setFromMatrixPosition(cam.matrixWorld).toArray().map(v=>+v.toFixed(3)), rows: [] };
    const base = rims.map(c => c.position.clone());
    const measure = (d) => {
      const up = new TH.Vector3(0, d, 0);
      rims.forEach((c, i) => {
        const inv = new TH.Matrix4().copy(c.parent.matrixWorld).invert();
        const world = base[i].clone().applyMatrix4(c.parent.matrixWorld).add(up);
        c.position.copy(world.applyMatrix4(inv));
      });
      cab.updateMatrixWorld(true);
      cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9, wy0=1e9, wy1=-1e9, n=0, nv=0;
      rims.forEach((rn) => rn.traverse((m2) => {
        if (!m2.isMesh || !m2.geometry) return; n++;
        const pos = m2.geometry.attributes.position; if (!pos) return;
        const v = new TH.Vector3();
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(m2.matrixWorld); nv++;
          if (v.y<wy0) wy0=v.y; if (v.y>wy1) wy1=v.y;
          const s = proj(v);
          if (s[0]<x0)x0=s[0]; if (s[0]>x1)x1=s[0]; if (s[1]<y0)y0=s[1]; if (s[1]>y1)y1=s[1]; } }));
      const hub = new TH.Vector3().setFromMatrixPosition(swNode.matrixWorld);
      const eye = new TH.Vector3().setFromMatrixPosition(cam.matrixWorld);
      return { d, meshes: n, verts: nv, crownPx:+y0.toFixed(1), crownPct:+(100*y0/720).toFixed(2), bottomPx:+y1.toFixed(1),
        centrePct:+(100*((y0+y1)/2)/720).toFixed(2), diamPx:+(y1-y0).toFixed(1), diamPct:+(100*(y1-y0)/720).toFixed(2),
        leftPct:+(100*x0/1600).toFixed(2), rightPct:+(100*x1/1600).toFixed(2),
        rimWorldY:[+wy0.toFixed(3),+wy1.toFixed(3)], hubDist:+eye.distanceTo(hub).toFixed(3),
        hubProj: proj(hub).map(v=>Math.round(v)) };
    };
    for (const d of [0, 0.05, 0.10]) out.rows.push(measure(d));
    measure(0);
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
