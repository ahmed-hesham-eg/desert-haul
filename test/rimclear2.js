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
  const r = await p.evaluate(async () => {
    const cab = window.__CAB_ROOT, cam = window.__camera, TH = window.__THREE, ren = window.__renderer;
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const refresh = () => { cab.updateMatrixWorld(true); cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); };
    refresh();
    const gf = cab.getObjectByName('Gauge_Faces');
    let gx0=1e9,gx1=-1e9,gy0=1e9,gy1=-1e9;
    gf.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return; const pos = m2.geometry.attributes.position; const v = new TH.Vector3();
      for (let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(m2.matrixWorld); const s=proj(v);
        if(s[0]<gx0)gx0=s[0]; if(s[0]>gx1)gx1=s[0]; if(s[1]<gy0)gy0=s[1]; if(s[1]>gy1)gy1=s[1]; } });
    const swNode = cab.getObjectByName('SteeringWheel');
    const rims = swNode.children.filter(c => /^Object_(6|18)$/.test(c.name));
    const base = rims.map(c => c.position.clone());
    const setD = (d) => { const up = new TH.Vector3(0,d,0);
      rims.forEach((c,i) => { const inv = new TH.Matrix4().copy(c.parent.matrixWorld).invert();
        const w = base[i].clone().applyMatrix4(c.parent.matrixWorld).add(up); c.position.copy(w.applyMatrix4(inv)); });
      refresh(); };
    const cv = document.createElement('canvas'); cv.width = 1600; cv.height = 720;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const darkIn = (x0,y0,x1,y1) => { ren.render(window.__scene, cam);
      ctx.drawImage(ren.domElement, 0, 0, 1600, 720);
      const x = Math.max(0,Math.round(x0)), y = Math.max(0,Math.round(y0));
      const w = Math.min(1600-x, Math.round(x1-x0)), h = Math.min(720-y, Math.round(y1-y0));
      const px = ctx.getImageData(x,y,w,h).data; let dark = 0, tot = w*h;
      for (let i=0;i<px.length;i+=4){ const L = 0.299*px[i]+0.587*px[i+1]+0.114*px[i+2]; if (L < 60) dark++; }
      return { dark, tot, pct: +(100*dark/tot).toFixed(2) }; };
    const out = { gaugeFaces: [ +gx0.toFixed(1), +gy0.toFixed(1), +gx1.toFixed(1), +gy1.toFixed(1) ], rows: [] };
    // reference: wheel low and clear
    setD(-1.46 + 0.10);
    out.rows.push({ d: 0.10, note: 'reference, wheel lowest', ...darkIn(gx0,gy0,gx1,gy1) });
    for (const d of [1.46, 1.30, 1.20, 1.10, 1.00, 0.90, 0.80, 0.70, 0.60, 0.50, 0.40, 0.30, 0.20, 0.10]) {
      setD(d - 1.46);
      const m = darkIn(gx0,gy0,gx1,gy1);
      out.rows.push({ d, ...m });
    }
    setD(0);
    return out;
  });
  console.log(JSON.stringify(r));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
