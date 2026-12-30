const puppeteer = require('puppeteer-core');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = []; page.on('pageerror', e => logs.push('ERR ' + e.message));
  page.on('requestfailed', r => logs.push('FAIL ' + r.url()));
  const t0 = Date.now();
  await page.goto('https://ahmed-hesham-eg.github.io/desert-haul/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  const loadMs = Date.now() - t0;
  const res = await page.evaluate(() => performance.getEntriesByType('resource').map(r => ({ n: r.name.split('/').pop(), t: r.transferSize, d: Math.round(r.duration) })));
  const total = res.reduce((a, b) => a + (b.t || 0), 0);
  await page.screenshot({ path: '/tmp/live/start.png' });
  await page.click('#go');
  await new Promise(r => setTimeout(r, 600));
  await page.screenshot({ path: '/tmp/live/drive0.png' });
  await page.keyboard.down('ArrowUp');
  await new Promise(r => setTimeout(r, 12000));
  await page.keyboard.down('ArrowRight');
  await new Promise(r => setTimeout(r, 3000));
  await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowUp');
  await page.screenshot({ path: '/tmp/live/drive1.png' });
  const st = await page.evaluate(() => window.__STATS);
  console.log(JSON.stringify({ loadMs, totalKB: Math.round(total / 1024), res: res.sort((a, b) => b.t - a.t), st, logs }, null, 1));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
