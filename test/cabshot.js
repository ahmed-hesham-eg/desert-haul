const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const q = process.argv[2] || '';
const out = process.argv[3] || '/tmp/photo/cab.png';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = []; page.on('pageerror', e => logs.push('ERR ' + e.message));
  page.on('console', m => { const t = m.text(); logs.push(t.slice(0,300)); });
  await page.goto('file:///workspace/truck-phase0/index.html' + q, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await sleep(600);
  // the HUD's camera button cycles chase -> orbit -> cockpit
  await page.click('#dhCam'); await sleep(500);
  await page.click('#dhCam'); await sleep(900);
  await page.screenshot({ path: out });
  console.log(JSON.stringify({ logs, stats: await page.evaluate(() => ({ calls: window.__STATS.calls, tris: window.__STATS.tris, err: window.__STATS.errors })) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
