const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const out = process.argv[2] || '/tmp/photo/scania-eye.png';
const cam = (process.argv[3] || '0,2.35,1.1,0,2.1,14').split(',').map(Number);
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluateOnNewDocument(() => { window.__TRUCK_URL = './assets/scania.glb'; });
  const logs = []; page.on('pageerror', e => logs.push('ERR ' + e.message));
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction('window.__READY === true', { timeout: 120000 });
  await page.click('#go'); await sleep(1200);
  const bb = await page.evaluate(() => window.__truckBBox ? window.__truckBBox() : null);
  await page.evaluate((c) => window.__setCam(c[0], c[1], c[2], c[3], c[4], c[5]), cam);
  await sleep(1200);
  await page.screenshot({ path: out });
  console.log(JSON.stringify({ bb, logs: logs.slice(0, 4) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
