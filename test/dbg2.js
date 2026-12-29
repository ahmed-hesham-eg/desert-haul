const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  page.on('pageerror', e => console.log('ERR', e.message));
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go');
  await new Promise(r => setTimeout(r, 300));
  await page.keyboard.down('ArrowUp');
  for (let i = 0; i < 4; i++) {
    await new Promise(r => setTimeout(r, 900));
    const s = await page.evaluate(() => window.__STATS);
    console.log(i, 'v=' + s.speed.toFixed(3), JSON.stringify(s.dbg));
  }
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
