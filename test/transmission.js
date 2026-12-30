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
    const sc = window.__scene, r = window.__renderer, cam = window.__camera;
    const found = [];
    sc.traverse((o) => {
      if (!o.isMesh) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (m && m.transmission !== undefined && m.transmission > 0) found.push({ name: o.name || o.geometry.type, t: m.transmission, mat: m.name || m.type });
    });
    const restore = [];
    sc.traverse((o) => { if (!o.isMesh) return; const m = Array.isArray(o.material) ? o.material[0] : o.material; if (m && m.transmission > 0) { restore.push([m, m.transmission]); m.transmission = 0; m.needsUpdate = true; } });
    r.info.autoReset = true; r.info.reset(); r.render(sc, cam);
    const after = { tris: r.info.render.triangles, calls: r.info.render.calls };
    for (const [m, v] of restore) { m.transmission = v; m.needsUpdate = true; }
    return { found: found.slice(0, 6), count: found.length, after };
  });
  console.log(JSON.stringify(out));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
