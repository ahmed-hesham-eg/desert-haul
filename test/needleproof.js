const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const T0 = Date.now();
const log = (m) => console.error(((Date.now()-T0)/1000).toFixed(1) + 's ' + m);
(async () => {
  log('start');
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  log('ready');
  await p.click('#go'); await sleep(1200);
  for (let i = 0; i < 5; i++) {
    const m = await p.evaluate(() => (window.__STATS||{}).camMode);
    if (m === 'cockpit') break;
    await p.click('#dhCam'); await sleep(1600);
  }
  const probe = () => p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, tr = window.__truck;
    window.__scene.updateMatrixWorld(true); cam.updateMatrixWorld(true);
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const tipL = new TH.Vector3(-0.1169, 1, -0.1687);
    const kmh = tr.speed * 3.6, rpm = tr.rpm, out = { kmh: +kmh.toFixed(1), rpm: Math.round(rpm), gear: tr.gear, nd: {} };
    for (const n of tr.cab.needles) {
      const cW = n.node.getWorldPosition(new TH.Vector3());
      const tW = n.node.localToWorld(tipL.clone());
      const cS = proj(cW), tS = proj(tW);
      const ang = (Math.atan2(tS[1]-cS[1], tS[0]-cS[0]) * 180 / Math.PI + 360) % 360;
      const val = Math.max(0, Math.min(n.max, n.isSpeed ? kmh : rpm));
      const f = val / n.max;
      const want = (135 + 270 * f) % 360;
      // which drawn label does that angle sit on?
      const step = n.isSpeed ? 20 : 5, unit = n.isSpeed ? 1 : 100;
      let best = null, bd = 1e9;
      for (let v = n.isSpeed ? 20 : 5; v <= (n.isSpeed ? 120 : 25); v += step) {
        const a = (135 + 270 * (v / (n.isSpeed ? 120 : 25))) % 360;
        let d = Math.abs(((ang - a + 540) % 360) - 180);
        if (d < bd) { bd = d; best = v * unit; }
      }
      out.nd[n.node.name] = { value: +val.toFixed(1), max: n.max, needleAngle: +ang.toFixed(1),
        expectedAngle: +want.toFixed(1), errDeg: +Math.abs(((ang - want + 540) % 360) - 180).toFixed(1),
        nearestLabel: best, offLabelDeg: +bd.toFixed(1) };
    }
    return out;
  });
  const res = {};
  const ramp = async (kmh) => {
    const cur = await p.evaluate(() => window.__truck.speed * 3.6);
    const steps = Math.max(1, Math.ceil(Math.abs(kmh - cur) / 10));
    for (let i = 1; i <= steps; i++) {
      const v = cur + (kmh - cur) * i / steps;
      await p.evaluate((x) => { window.__truck.speed = x / 3.6; }, v);
      await sleep(90);
    }
    await sleep(400);
  };
  log('cockpit');
  res.rest = await probe(); log('rest probed'); await p.screenshot({ path: '/tmp/photo/lbl-0.png' });
  await ramp(20); log('ramped 20'); res.at20 = await probe(); log('probed 20'); await p.screenshot({ path: '/tmp/photo/lbl-20.png' });
  await ramp(60); log('ramped 60'); res.at60 = await probe(); log('probed 60'); await p.screenshot({ path: '/tmp/photo/lbl-60.png' });
  await ramp(120); log('ramped 120'); res.at120 = await probe(); log('probed 120'); await p.screenshot({ path: '/tmp/photo/lbl-120.png' });
  console.log(JSON.stringify(res, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
