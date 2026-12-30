const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const t0 = Date.now();
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = [];
  page.on('pageerror', e => logs.push('ERR ' + e.message));
  page.on('console', m => { if (m.type() === 'error') logs.push('CONSOLE ' + m.text()); });
  page.on('requestfailed', r => logs.push('REQFAIL ' + r.url().split('/').pop()));
  await page.goto('https://ahmed-hesham-eg.github.io/desert-haul/', { waitUntil: 'load', timeout: 100000 });
  await page.waitForFunction('window.__READY === true', { timeout: 100000 });
  const loadMs = Date.now() - t0;
  await page.click('#go'); await sleep(500);
  await page.screenshot({ path: '/tmp/live2/smoke.png' });
  const net = await page.evaluate(() => performance.getEntriesByType('resource').reduce((a, r) => a + (r.transferSize || 0), 0) + performance.getEntriesByType('navigation')[0].transferSize);
  const st = await page.evaluate(() => ({ cam: window.__STATS.camMode, calls: window.__STATS.calls, tris: window.__STATS.tris, err: window.__STATS.errors, hud: !!document.getElementById('hud'), gear: (document.querySelector('#gearsel button.on') || {}).textContent }));
  console.log(JSON.stringify({ loadMs, netKB: Math.round(net / 1024), ...st, logs }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
