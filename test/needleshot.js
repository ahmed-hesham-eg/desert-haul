const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(800);
  await p.click('#dhCam'); await sleep(900);
  await p.click('#dhCam'); await sleep(1200);
  await p.screenshot({ path: '/tmp/photo/needle0.png', clip: { x: 470, y: 250, width: 400, height: 130 } });
  const st = await p.evaluate(() => ({ has: !!(window.__NEEDLES && window.__NEEDLES.s), rz: window.__NEEDLES ? +window.__NEEDLES.s.rotation.z.toFixed(3) : null }));
  console.log(JSON.stringify(st));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
