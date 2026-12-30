const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1568, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(2500);
  await p.screenshot({ path: '/tmp/photo/ext-chase.png' });
  const a = await p.evaluate(() => ({ calls: window.__STATS.calls, tris: window.__STATS.tris, cam: window.__STATS.camMode }));
  await p.click('#dhCam'); await sleep(2000);
  await p.screenshot({ path: '/tmp/photo/ext-orbit.png' });
  const c = await p.evaluate(() => ({ calls: window.__STATS.calls, tris: window.__STATS.tris, cam: window.__STATS.camMode }));
  console.log(JSON.stringify({ chase: a, orbit: c }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
