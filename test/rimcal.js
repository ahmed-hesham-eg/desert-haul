const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const W = 1600, H = 720;
const CASES = JSON.parse(process.argv[2]); // [{tag,up}]

async function run(b, c) {
  const p = await b.newPage();
  await p.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument((cc) => {
    window.__RIM_UP = cc.up;
    window.__CAB_EYE = { x: 0.486, y: 2.358, z: 6.045, tx: 0.486, ty: 2.358 - 20*Math.sin(4.5*Math.PI/180), tz: 6.045 + 20*Math.cos(4.5*Math.PI/180) };
    window.__CAB_FOV = 31;
  }, c);
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  await p.click('#dhCam'); await sleep(900); await p.click('#dhCam'); await sleep(2200);
  const r = await p.evaluate(() => {
    const cab = window.__CAB_ROOT, cam = window.__camera, out = {}; cam.updateMatrixWorld(); cam.updateProjectionMatrix(); if (cam.matrixWorldInverse) cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*innerWidth, (0.5-q.y*0.5)*innerHeight ]; };
    const box = (nm) => {
      const o = cab && cab.getObjectByName(nm); if (!o) return null;
      let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
      o.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return; m2.geometry.computeBoundingBox(); const bb = m2.geometry.boundingBox;
        for (const x of [bb.min.x,bb.max.x]) for (const y of [bb.min.y,bb.max.y]) for (const z of [bb.min.z,bb.max.z]) {
          const s = proj(new window.__THREE.Vector3(x,y,z).applyMatrix4(m2.matrixWorld));
          if (s[0]<x0)x0=s[0]; if (s[0]>x1)x1=s[0]; if (s[1]<y0)y0=s[1]; if (s[1]>y1)y1=s[1]; } });
      return { x:[+x0.toFixed(1),+x1.toFixed(1)], y:[+y0.toFixed(1),+y1.toFixed(1)],
               crownPct: +(100*y0/innerHeight).toFixed(2), centrePct: +(100*((y0+y1)/2)/innerHeight).toFixed(2),
               diamPct: +(100*(y1-y0)/innerHeight).toFixed(2), widthPct: +(100*(x1-x0)/innerWidth).toFixed(2) };
    };
    for (const nm of ['Object_6','Object_18']) out[nm] = box(nm);
    const both = [out.Object_6, out.Object_18].filter(Boolean);
    if (both.length) {
      const cy = Math.min(...both.map(b=>b.y[0])), by = Math.max(...both.map(b=>b.y[1]));
      const cx = Math.min(...both.map(b=>b.x[0])), bx = Math.max(...both.map(b=>b.x[1]));
      out.RIM = { crownPx:+cy.toFixed(1), crownPct:+(100*cy/innerHeight).toFixed(2),
                  centrePct:+(100*((cy+by)/2)/innerHeight).toFixed(2), diamPx:+(by-cy).toFixed(1),
                  diamPct:+(100*(by-cy)/innerHeight).toFixed(2), leftPct:+(100*cx/innerWidth).toFixed(2), rightPct:+(100*bx/innerWidth).toFixed(2) };
    }
    // dash needles, for the "nothing else moved" check
    const np = (nm) => { const o = cab && cab.getObjectByName(nm); if (!o) return null;
      const m = o.matrixWorld; const s = proj(new window.__THREE.Vector3(m.elements[12],m.elements[13],m.elements[14]));
      return [Math.round(100*s[0]/innerWidth), Math.round(100*s[1]/innerHeight)]; };
    out.spd = np('Needle_Speedo'); out.tach = np('Needle_Tacho');
    return out;
  });
  await p.screenshot({ path: '/tmp/photo/cal-' + c.tag + '.png' });
  await p.close();
  return r;
}

(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const out = {};
  for (const c of CASES) out[c.tag] = { up: c.up, ...(await run(b, c)) };
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
