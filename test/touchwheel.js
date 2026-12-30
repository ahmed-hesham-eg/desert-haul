const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(900);
  const info = await page.evaluate(() => {
    const w = document.getElementById('wheel');
    const r = w.getBoundingClientRect();
    const cx = r.x + r.width / 2, cy = r.y + r.height / 2;
    const el = document.elementFromPoint(cx, cy);
    window.__ev = { down: 0, move: 0, up: 0 };
    for (const t of ['pointerdown', 'pointermove', 'pointerup']) {
      w.addEventListener(t, () => { window.__ev[t.replace('pointer', '')]++; }, true);
    }
    return { rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      centre: { cx: Math.round(cx), cy: Math.round(cy) },
      elementAtCentre: el ? (el.id || el.className || el.tagName) : 'none',
      chain: (() => { let p = el, out = []; while (p && out.length < 5) { out.push(p.id || p.className || p.tagName); p = p.parentElement; } return out; })(),
      steerBefore: window.__STATS.steer, rimTransform: document.getElementById('wheelInner').style.transform };
  });
  const cx = info.centre.cx, cy = info.centre.cy;
  await page.touchscreen.touchStart(cx, cy);
  for (let i = 1; i <= 10; i++) { await page.touchscreen.touchMove(cx + i * 8, cy); await sleep(35); }
  const mid = await page.evaluate(() => ({ steer: window.__STATS.steer, rim: document.getElementById('wheelInner').style.transform, ev: window.__ev }));
  await page.touchscreen.touchEnd();
  await sleep(1200);
  const after = await page.evaluate(() => ({ steer: window.__STATS.steer, rim: document.getElementById('wheelInner').style.transform, ev: window.__ev }));
  console.log(JSON.stringify({ info, mid, after, errs: errs.slice(0, 2) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
