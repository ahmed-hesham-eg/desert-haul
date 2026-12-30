const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const q = process.argv[2] || '';
const out = process.argv[3] || '/tmp/photo/scv.png';
const cam = (process.argv[4] || '6,3.6,13,0,2.2,7.5').split(',').map(Number);
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = []; page.on('pageerror', e => logs.push('ERR ' + e.message));
  await page.goto('file:///workspace/truck-phase0/index.html' + q, { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(700);
  await page.evaluate((c) => window.__setCam(c[0], c[1], c[2], c[3], c[4], c[5]), cam);
  await sleep(900);
  await page.screenshot({ path: out });
  console.log(JSON.stringify({ logs: logs.slice(0, 4) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
