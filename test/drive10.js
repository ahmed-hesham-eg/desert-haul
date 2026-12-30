const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(800);
  await page.keyboard.down('ArrowUp');
  await sleep(2000); await page.screenshot({ path: '/tmp/photo/d1.png' });
  await page.keyboard.down('ArrowLeft'); await sleep(1400); await page.keyboard.up('ArrowLeft');
  await sleep(1600); await page.screenshot({ path: '/tmp/photo/d2.png' });
  await sleep(4000); await page.screenshot({ path: '/tmp/photo/d3.png' });
  const st = await page.evaluate(() => {
    const t = window.__truck;
    const art = Math.abs(((t.yaw - t.trailerYaw + Math.PI*3) % (Math.PI*2)) - Math.PI);
    return { speed: +t.speed.toFixed(1), yaw: +t.yaw.toFixed(2), trailerYaw: +t.trailerYaw.toFixed(2),
      articulationDeg: +(art*57.3).toFixed(1), x: +t.pos.x.toFixed(1), z: +t.pos.z.toFixed(1),
      calls: window.__STATS.calls, tris: window.__STATS.tris, gear: t.gear, rpm: Math.round(t.rpm) };
  });
  await page.keyboard.up('ArrowUp');
  console.log(JSON.stringify({ st, errs: errs.slice(0,3) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
