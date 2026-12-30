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
    const sweep = (o, filter) => { let x0=1e9,x1=-1e9,y0=1e9,y1=-1e9,n=0;
      o.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return; if (filter && !filter(m2)) return;
        const pos = m2.geometry.attributes.position; if (!pos) return; n++;
        const v = new TH.Vector3();
        for (let i=0;i<pos.count;i++){ v.fromBufferAttribute(pos,i).applyMatrix4(m2.matrixWorld); const s=proj(v);
          if(s[0]<x0)x0=s[0]; if(s[0]>x1)x1=s[0]; if(s[1]<y0)y0=s[1]; if(s[1]>y1)y1=s[1]; } });
      return { x0:+x0.toFixed(1), x1:+x1.toFixed(1), y0:+y0.toFixed(1), y1:+y1.toFixed(1), meshes:n }; };
    const out = {};
    const swNode = cab.getObjectByName('SteeringWheel');
    const rims = swNode.children.filter(c => /^Object_(6|18)$/.test(c.name));
    const rim = { x0:1e9,x1:-1e9,y0:1e9,y1:-1e9 };
    rims.forEach((rn) => { const s = sweep(rn); rim.x0=Math.min(rim.x0,s.x0); rim.x1=Math.max(rim.x1,s.x1); rim.y0=Math.min(rim.y0,s.y0); rim.y1=Math.max(rim.y1,s.y1); });
    out.rim = { crownPx:+rim.y0.toFixed(1), crownPct:+(100*rim.y0/720).toFixed(2),
                leftPct:+(100*rim.x0/1600).toFixed(2), rightPct:+(100*rim.x1/1600).toFixed(2),
                widthPx:+(rim.x1-rim.x0).toFixed(1), widthPct:+(100*(rim.x1-rim.x0)/1600).toFixed(2) };
    const dash = cab.getObjectByName('Object_17');
    if (dash) { const d = sweep(dash); out.dash = { topPx:+d.y0.toFixed(1), topPct:+(100*d.y0/720).toFixed(2), meshes:d.meshes }; }
    const np = (nm) => { const o = cab.getObjectByName(nm); if (!o) return null; const m = o.matrixWorld;
      const s = proj(new TH.Vector3(m.elements[12],m.elements[13],m.elements[14])); return [Math.round(100*s[0]/1600), Math.round(100*s[1]/720)]; };
    out.spd = np('Needle_Speedo'); out.tach = np('Needle_Tacho');
    out.hudDial = window.__STATS && { spd: window.__STATS.speed, rpm: window.__STATS.rpm };
    const R = (el) => { if (!el) return null; const r = el.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
    out.dom = { top: R(document.querySelector('.dh-top')), rnd: R(document.querySelector('.dh-rnd')),
      rndN: document.querySelectorAll('.dh-rnd').length, gears: R(document.querySelector('.dh-gears')),
      gL: R(document.getElementById('gL')), gR: R(document.getElementById('gR')),
      card: R(document.querySelector('#dhMission')), icons: R(document.querySelector('.dh-icons')), map: R(document.querySelector('#dhMap')), wheelCtl: R(document.querySelector('#wheel')), gas: R(document.querySelector('#gas')), vw: innerWidth, vh: innerHeight,
      cockpitClass: document.body.className,
      numFont: (() => { const n = document.querySelector('.g-num'); if (!n) return null; const c = getComputedStyle(n);
        return { family: c.fontFamily.slice(0,28), weight: c.fontWeight, size: c.fontSize, transform: c.transform }; })() };
    return out;
  });
  console.log(JSON.stringify(r));
  await p.screenshot({ path: '/tmp/photo/final139.png' });
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
