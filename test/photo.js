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
  await page.click('#go'); await sleep(500);
  const shots = [
    ['front34', 14, 3.4, 16, 0, 2.2, 4],
    ['side', 18, 2.6, 0, 0, 2.4, 0],
    ['rear34', -13, 3.2, -12, 0, 2.4, -4],
    ['cockpitfront', 6, 2.6, 14, 0, 2.4, 5],
  ];
  for (const [name, px, py, pz, lx, ly, lz] of shots) {
    await page.evaluate((a) => window.__setCam(...a), [px, py, pz, lx, ly, lz]);
    await sleep(700);
    await page.screenshot({ path: '/tmp/photo/' + name + '.png' });
  }
  console.log(JSON.stringify({ logs, stats: await page.evaluate(() => window.__STATS) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
