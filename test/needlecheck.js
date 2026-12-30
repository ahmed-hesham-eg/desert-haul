const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  const logs = [];
  p.on('console', (m) => { const t = m.text(); if (/NEEDLES|CLUSTER/.test(t)) logs.push(t); });
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  for (let i = 0; i < 5; i++) {
    const m = await p.evaluate(() => (window.__STATS||{}).camMode);
    if (m === 'cockpit') break;
    await p.click('#dhCam'); await sleep(1600);
  }
  const probe = () => p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, tr = window.__truck, scene = window.__scene;
    scene.updateMatrixWorld(true); cam.updateMatrixWorld(true);
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    let gauge = null;
    scene.traverse(o => { if (!gauge && o.isMesh && o.material && o.material.name !== undefined && o.name === 'Gauge_Faces') gauge = o; });
    const kmh = tr.speed * 3.6, rpm = tr.rpm;
    const out = { kmh: +kmh.toFixed(1), rpm: Math.round(rpm), gear: tr.gear, needles: {} };
    const A0 = Math.PI * 0.75;
    for (const n of (tr.cab.needles || [])) {
      const nm = n.node.name;
      const val = Math.max(0, Math.min(n.max, n.isSpeed ? kmh : rpm));
      const tip = n.node.localToWorld(new TH.Vector3(-0.1169, 1, -0.1687));
      const tipS = proj(tip);
      // expected mark: dial centre on screen + radius along the mark angle
      // dial centres in quad local space (measured from the sheet): spd -0.5758, rpm +0.5773, y 0.013
      const cLocal = new TH.Vector3(n.isSpeed ? 0.5773 : -0.5758, 0.013, 0.0028);
      const cW = gauge.localToWorld(cLocal.clone());
      const cS = proj(cW);
      const rimW = gauge.localToWorld(cLocal.clone().add(new TH.Vector3(0.3187, 0, 0)));  // half a dial along +x
      const rimS = proj(rimW);
      const R = Math.hypot(rimS[0]-cS[0], rimS[1]-cS[1]);
      const a = A0 + (val / n.max) * Math.PI * 1.5;
      const expS = [cS[0] + Math.cos(a) * R, cS[1] + Math.sin(a) * R];
      out.needles[nm] = { value: +val.toFixed(1), max: n.max,
        dialCentre: cS.map(v=>+v.toFixed(1)), R: +R.toFixed(1),
        tip: tipS.map(v=>+v.toFixed(1)), expectedMark: expS.map(v=>+v.toFixed(1)),
        errPx: +Math.hypot(tipS[0]-expS[0], tipS[1]-expS[1]).toFixed(1) };
    }
    return out;
  });
  const states = {};
  states.rest = await probe();
  await p.screenshot({ path: '/tmp/photo/nd-1rest.png' });
  const gas = await p.$('#gas'); const bb = await gas.boundingBox();
  await p.mouse.move(bb.x+bb.width/2, bb.y+bb.height/2); await p.mouse.down();
  await sleep(14000); states.mid = await probe();
  await p.screenshot({ path: '/tmp/photo/nd-2mid.png' });
  await sleep(14000); states.high = await probe();
  await p.screenshot({ path: '/tmp/photo/nd-3high.png' });
  await p.mouse.up();
  console.log(JSON.stringify({ logs, states }, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
