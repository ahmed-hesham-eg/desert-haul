const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(1000);
  for (let i = 0; i < 5; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.click('#dhCam'); await sleep(1200); }
  const rest = await p.evaluate(() => ({ pitch: +window.__truck.pitch.toFixed(4), kmh: +(window.__truck.speed*3.6).toFixed(1) }));
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })));
  let st = null;
  for (let i = 0; i < 90; i++) {
    st = await p.evaluate(() => ({ kmh: +(window.__truck.speed*3.6).toFixed(1), pitch: +window.__truck.pitch.toFixed(4),
      rig: window.__truck.eyeRig ? +window.__truck.eyeRig.rotation.x.toFixed(4) : null, rpm: Math.round(window.__truck.rpm) }));
    if (st.kmh >= 20) break;
    await sleep(1000);
  }
  await p.screenshot({ path: '/tmp/photo/pitch-20.png' });
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' })));
  console.log(JSON.stringify({ rest, at20: st }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
