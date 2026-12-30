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
  await page.click('#go'); await sleep(600);
  await page.keyboard.down('ArrowUp'); await sleep(2500); await page.keyboard.up('ArrowUp'); await sleep(400);
  const stuck = await page.evaluate(() => {
    const el = document.getElementById('dhLeft');
    const r = el.getBoundingClientRect();
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 7, bubbles: true, clientX: r.x + 5, clientY: r.y + 5 }));
    const pressed = !!(window.__chevron && window.__chevron.l);
    document.body.dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, bubbles: true }));
    return { pressedWhileDown: pressed, flagAfterStrayUp: window.__chevron ? window.__chevron.l : 'none' };
  });
  const log = await page.evaluate(() => new Promise((res) => {
    const rows = [];
    const t0 = performance.now();
    const iv = setInterval(() => {
      const s = window.__STATS, t = window.__truck;
      const hinge = ((t.yaw - t.trailerYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
      rows.push({ ms: Math.round(performance.now() - t0), inSteer: +s.steer.toFixed(4), wheel: +t.steer.toFixed(4),
        yaw: +t.yaw.toFixed(5), hingeDeg: +(hinge * 57.3).toFixed(3), spd: +t.speed.toFixed(2), keys: [...s.keys].join('') });
      if (performance.now() - t0 > 3000) { clearInterval(iv); res(rows); }
    }, 100);
  }));
  const first = log[0], last = log[log.length - 1];
  console.log(JSON.stringify({ stuck, frames: log.length,
    maxInSteer: Math.max(...log.map(r => Math.abs(r.inSteer))),
    maxWheelAngle: Math.max(...log.map(r => Math.abs(r.wheel))),
    yawDriftDeg: +((last.yaw - first.yaw) * 57.3).toFixed(4),
    maxHingeDeg: Math.max(...log.map(r => Math.abs(r.hingeDeg))),
    first, last, sample: log.filter((_, i) => i % 8 === 0), errs: errs.slice(0, 2) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
