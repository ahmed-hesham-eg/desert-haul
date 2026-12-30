const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(1200);
  const out = await page.evaluate(() => {
    const r = window.__renderer, sc = window.__scene, cam = window.__camera;
    const res = {};
    r.info.autoReset = true;
    r.shadowMap.needsUpdate = false;
    r.info.reset();
    r.render(sc, cam);
    res.noShadowUpdate = { tris: r.info.render.triangles, calls: r.info.render.calls };
    r.shadowMap.needsUpdate = true;
    r.info.reset();
    r.render(sc, cam);
    res.withShadowUpdate = { tris: r.info.render.triangles, calls: r.info.render.calls };
    res.statsSays = { tris: window.__STATS.tris, calls: window.__STATS.calls };
    return res;
  });
  console.log(JSON.stringify(out));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
