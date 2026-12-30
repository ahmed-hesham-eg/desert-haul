const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(900);
  const before = await page.evaluate(() => {
    const el = document.getElementById('dhCam');
    if (!el) return { exists: false };
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const mid = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { exists: true, rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      display: cs.display, visibility: cs.visibility, opacity: cs.opacity, pointerEvents: cs.pointerEvents,
      onTop: mid ? (mid.id || mid.className || mid.tagName) : 'none', cam: window.__STATS.camMode };
  });
  await page.click('#dhCam'); await sleep(900);
  const after1 = await page.evaluate(() => window.__STATS.camMode);
  await page.click('#dhCam'); await sleep(900);
  const after2 = await page.evaluate(() => window.__STATS.camMode);
  console.log(JSON.stringify({ before, after1, after2 }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
