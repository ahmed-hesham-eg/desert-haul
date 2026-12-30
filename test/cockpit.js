const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = []; page.on('pageerror', e => logs.push('ERR ' + e.message));
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await sleep(600);
  await page.click('#settingsBtn'); await sleep(250);
  await page.click('#panel [data-cam="cockpit"]'); await sleep(700);
  await page.click('#settingsBtn'); await sleep(500);
  await page.screenshot({ path: '/tmp/photo/cockpit.png' });
  // wheel turned, to check the rim and the dash from the driver's seat
  await page.evaluate(() => window.__STATS && 0);
  await page.keyboard.down('ArrowRight'); await sleep(1200); await page.keyboard.up('ArrowRight');
  await sleep(400);
  await page.screenshot({ path: '/tmp/photo/cockpit_turn.png' });
  console.log(JSON.stringify({ logs, stats: await page.evaluate(() => ({ cam: window.__STATS.camMode, calls: window.__STATS.calls, tris: window.__STATS.tris, err: window.__STATS.errors })) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
