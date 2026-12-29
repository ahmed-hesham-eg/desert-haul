const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const logs = []; page.on('console', m => logs.push(m.text())); page.on('pageerror', e => logs.push('ERR '+e.message));
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go');
  await new Promise(r => setTimeout(r, 500));
  console.log('after start', JSON.stringify(await page.evaluate(() => window.__STATS)));
  await page.keyboard.down('ArrowUp');
  await new Promise(r => setTimeout(r, 3000));
  console.log('after 3s up', JSON.stringify(await page.evaluate(() => window.__STATS)));
  await page.keyboard.up('ArrowUp');
  console.log('logs', logs.slice(0,5));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
