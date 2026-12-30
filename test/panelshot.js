const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(1200);
  await page.click('#dhSet'); await sleep(700);
  const r = await page.evaluate(() => {
    const p = document.getElementById('panel'); const b = p.getBoundingClientRect();
    return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height),
             ver: (document.getElementById('ver')||{}).textContent, fs: getComputedStyle(document.getElementById('ver')).fontSize };
  });
  console.log(JSON.stringify(r));
  await page.screenshot({ path: '/tmp/photo/panel.png', clip: { x: Math.max(0, r.x - 10), y: Math.max(0, r.y - 10), width: Math.min(844 - r.x + 10, r.w + 20), height: r.h + 20 } });
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
