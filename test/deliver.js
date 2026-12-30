const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1000);
  for (let i = 0; i < 5; i++) {
    const m = await p.evaluate(() => (window.__STATS||{}).camMode);
    if (m === 'cockpit') break;
    await p.click('#dhCam'); await sleep(1500);
  }
  const gas = await p.$('#gas'); const bb = await gas.boundingBox();
  await p.mouse.move(bb.x+bb.width/2, bb.y+bb.height/2); await p.mouse.down();
  await sleep(13000);
  const st = await p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, tr = window.__truck;
    window.__scene.updateMatrixWorld(true); cam.updateMatrixWorld(true);
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const tipL = new TH.Vector3(-0.1169, 1, -0.1687);
    const kmh = tr.speed*3.6, rpm = tr.rpm;
    const out = { mode: (window.__STATS||{}).camMode, kmh: +kmh.toFixed(1), rpm: Math.round(rpm), gear: tr.gear, dir: tr.inputDir,
      needles: {}, hud: {} };
    for (const n of tr.cab.needles) {
      const cS = proj(n.node.getWorldPosition(new TH.Vector3()));
      const tS = proj(n.node.localToWorld(tipL.clone()));
      let a = (Math.atan2(tS[1]-cS[1], tS[0]-cS[0])*180/Math.PI + 360) % 360;
      a = (a + 180) % 360;                       // the long arm points opposite the mesh's +y tip
      const val = Math.max(0, Math.min(n.max, n.isSpeed ? kmh : rpm));
      const want = (135 + 270*(val/n.max)) % 360;
      out.needles[n.node.name] = { value: +val.toFixed(0), angle: +a.toFixed(1), expected: +want.toFixed(1) };
    }
    for (const id of ['gL','gR','dhMission']) {
      const e = document.getElementById(id);
      const r = e ? e.getBoundingClientRect() : null;
      out.hud[id] = r ? { w: +r.width.toFixed(1), h: +r.height.toFixed(1), vis: getComputedStyle(e).visibility, disp: getComputedStyle(e).display } : 'missing';
    }
    const stampEl = document.querySelector('.dh-stamp') || document.getElementById('stamp') || document.querySelector('[class*=stamp]');
    out.stamp = stampEl ? stampEl.textContent.trim() : 'not found';
    out.spdText = (document.getElementById('spd')||{}).textContent;
    out.rpmText = (document.getElementById('rpmval')||{}).textContent;
    return out;
  });
  await p.screenshot({ path: '/tmp/photo/deliverable-cockpit.png' });
  await p.mouse.up();
  console.log(JSON.stringify(st, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
