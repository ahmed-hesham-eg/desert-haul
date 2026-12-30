const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const q = process.argv[2] || '';
const shots = JSON.parse(process.argv[3]);
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = []; page.on('pageerror', e => logs.push('ERR ' + e.message));
  await page.goto('file:///workspace/truck-phase0/index.html' + q, { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(700);
  // interior fill lights
  const lights = JSON.parse(process.argv[4] || '[]');
  await page.evaluate((ls) => {
    const THREE = window.__THREE, sc = window.__scene;
    for (const l of ls) {
      const L = new THREE.PointLight(0xfff0dd, l.i, l.d, 2);
      L.position.set(l.x, l.y, l.z);
      sc.add(L);
    }
  }, lights);
  await sleep(400);
  for (const s of shots) {
    await page.evaluate((c) => window.__setCam(c[0], c[1], c[2], c[3], c[4], c[5]), s.cam);
    await sleep(700);
    await page.screenshot({ path: s.out });
  }
  console.log(JSON.stringify({ logs: logs.slice(0, 4) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
