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
    const sc = window.__scene;
    let meshes = 0, multi = 0, groups = 0, invisible = 0, multiList = [];
    sc.traverse((o) => {
      if (!o.isMesh) return;
      meshes++;
      const m = o.material;
      if (Array.isArray(m)) { multi++; groups += m.length; multiList.push({ name: o.name || o.geometry.type, mats: m.length, grp: (o.geometry.groups || []).length }); }
      let p = o, hidden = false; while (p) { if (!p.visible) hidden = true; p = p.parent; }
      if (hidden) invisible++;
    });
    return { meshes, multi, groups, invisible, totalMulti: multiList.length, multiSample: multiList.slice(0, 6) };
  });
  console.log(JSON.stringify(out));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
