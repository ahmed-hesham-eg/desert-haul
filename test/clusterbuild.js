const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  const logs = [];
  p.on('console', (m) => { const t = m.text(); if (/CLUSTER|cab glb failed|Gauge/.test(t)) logs.push(t); });
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  for (let i = 0; i < 5; i++) {
    const m = await p.evaluate(() => (window.__STATS||{}).camMode);
    if (m === 'cockpit') break;
    await p.click('#dhCam'); await sleep(1600);
  }
  // hold the throttle so the display carries live numbers, then read the state
  const gas = await p.$('#gas');
  const bb = await gas.boundingBox();
  await p.mouse.move(bb.x + bb.width/2, bb.y + bb.height/2);
  await p.mouse.down();
  await sleep(5200);
  await p.mouse.up();
  await sleep(400);
  const st = await p.evaluate(() => {
    const tr = window.__truck;
    return { mode: (window.__STATS||{}).camMode, kmh: +(tr.speed*3.6).toFixed(1), rpm: Math.round(tr.rpm),
      gear: tr.gear, hasDisplay: !!(tr.cab && tr.cab.centreDisplay), gaugeDia: tr.cab && tr.cab.gaugeDia };
  });
  console.log(JSON.stringify({ st, logs }));
  await p.screenshot({ path: '/tmp/photo/cluster-after.png' });
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
