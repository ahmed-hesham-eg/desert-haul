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
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const refresh = () => { cab.updateMatrixWorld(true); cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert(); };
    refresh();
    const vbox = (o) => { let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9;
      o.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return; const pos = m2.geometry.attributes.position; if (!pos) return;
        const v = new TH.Vector3();
        for (let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(m2.matrixWorld); const s=proj(v);
          if(s[0]<x0)x0=s[0]; if(s[0]>x1)x1=s[0]; if(s[1]<y0)y0=s[1]; if(s[1]>y1)y1=s[1]; } });
      return {x0:+x0.toFixed(1),x1:+x1.toFixed(1),y0:+y0.toFixed(1),y1:+y1.toFixed(1)}; };
    const out = { dials: {} };
    for (const nm of ['Gauge_Faces','Object_17']) { const o = cab.getObjectByName(nm); if (o) out.dials[nm] = vbox(o); }
    const swNode = cab.getObjectByName('SteeringWheel');
    const rims = swNode.children.filter(c => /^Object_(6|18)$/.test(c.name));
    const base = rims.map(c => c.position.clone());
    const setD = (d) => { const up = new TH.Vector3(0,d,0);
      rims.forEach((c,i) => { const inv = new TH.Matrix4().copy(c.parent.matrixWorld).invert();
        const w = base[i].clone().applyMatrix4(c.parent.matrixWorld).add(up); c.position.copy(w.applyMatrix4(inv)); });
      refresh(); };
    // gather rim vertices once in a local array, re-projected per d
    const g0 = out.dials.Gauge_Faces;
    out.sweep = [];
    for (let d = 1.46; d >= 0.2; d -= 0.04) {
      setD(d);
      let x0=1e9,x1=-1e9,y0=1e9,overDial=1e9,inside=0;
      rims.forEach((rn) => rn.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return;
        const pos = m2.geometry.attributes.position; if (!pos) return; const v = new TH.Vector3();
        for (let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(m2.matrixWorld); const s=proj(v);
          if(s[0]<x0)x0=s[0]; if(s[0]>x1)x1=s[0]; if(s[1]<y0)y0=s[1];
          if (g0 && s[0] >= g0.x0 && s[0] <= g0.x1) { if (s[1] < overDial) overDial = s[1];
            if (s[1] >= g0.y0 && s[1] <= g0.y1) inside++; } } }));
      out.sweep.push({ d:+d.toFixed(2), crownPx:+y0.toFixed(1), crownPct:+(100*y0/720).toFixed(2),
        rimTopOverDialPx: overDial===1e9?null:+overDial.toFixed(1),
        clearancePx: g0 ? +(overDial - g0.y1).toFixed(1) : null,
        vertsInsideDial: inside, widthPx:+(x1-x0).toFixed(1), leftPct:+(100*x0/1600).toFixed(2), rightPct:+(100*x1/1600).toFixed(2) });
    }
    setD(1.46);
    // DOM hunt for the gear stack + mission card
    const R = (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)]; };
    out.domHunt = [];
    document.querySelectorAll('body *').forEach((el) => {
      const t = (el.textContent||'').trim();
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return;
      if (/^(D|N|R|D N R|D\s*N\s*R)$/.test(t) || /gear|mission|card/i.test(el.id + ' ' + el.className)) {
        if (out.domHunt.length < 24) out.domHunt.push({ tag: el.tagName, id: el.id, cls: String(el.className).slice(0,40), text: t.slice(0,14), rect: R(el) });
      }
    });
    return out;
  });
  console.log(JSON.stringify(r));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
