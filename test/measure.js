const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const q = process.argv[2] || '';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file:///workspace/truck-phase0/index.html' + q, { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(1500);
  const chase = await page.evaluate(() => ({ calls: window.__STATS.calls, tris: window.__STATS.tris, scale: window.__STATS.renderScale }));
  await page.click('#settingsBtn'); await sleep(250);
  await page.click('#panel [data-cam="cockpit"]'); await sleep(1200);
  await page.click('#settingsBtn'); await sleep(600);
  const cockpit = await page.evaluate(() => ({ calls: window.__STATS.calls, tris: window.__STATS.tris, scale: window.__STATS.renderScale }));
  console.log(JSON.stringify({ chase, cockpit, errs: errs.slice(0,3) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
