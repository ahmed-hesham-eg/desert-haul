const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(700);
  await page.keyboard.down('ArrowUp'); await sleep(2600); await page.keyboard.up('ArrowUp');
  await sleep(600);
  await page.evaluate(() => {
    window.__log = [];
    const tick = () => {
      const s = window.__STATS, t = window.__truck;
      const hinge = t ? ((t.yaw - t.trailerYaw + Math.PI*3) % (Math.PI*2)) - Math.PI : 0;
      window.__log.push({ inSteer: +(s.steer || 0).toFixed(4), wheel: +(t.steer || 0).toFixed(4),
        yaw: +(t.yaw || 0).toFixed(5), hinge: +(hinge*57.3).toFixed(3), spd: +t.speed.toFixed(2),
        keys: (s.keys || []).join('') });
      if (window.__log.length < 190) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await sleep(3200);
  const log = await page.evaluate(() => window.__log);
  const first = log[0], lastRow = log[log.length - 1];
  const maxIn = Math.max(...log.map(r => Math.abs(r.inSteer)));
  const maxWheel = Math.max(...log.map(r => Math.abs(r.wheel)));
  const yawDrift = Math.abs(lastRow.yaw - first.yaw);
  const maxHinge = Math.max(...log.map(r => Math.abs(r.hinge)));
  console.log(JSON.stringify({ frames: log.length, first, last: lastRow, maxIn, maxWheel,
    yawDriftDeg: +(yawDrift*57.3).toFixed(3), maxHingeDeg: +maxHinge.toFixed(3),
    sample: log.filter((_, i) => i % 40 === 0), errs: errs.slice(0,2) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
