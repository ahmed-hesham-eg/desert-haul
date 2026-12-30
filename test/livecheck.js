const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('https://ahmed-hesham-eg.github.io/desert-haul/?cb=' + Date.now(), { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  const stamp = await p.evaluate(() => (document.getElementById('stampTag')||{}).textContent || '(none)');
  const sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); const keys = await caches.keys();
    return { reg: !!r, scope: r ? r.scope : null, active: r && r.active ? r.active.state : null, caches: keys }; });
  const hudBefore = await p.evaluate(() => { const s = getComputedStyle(document.getElementById('gL')); const t = getComputedStyle(document.getElementById('gR'));
    return { gL: s.display + '/' + s.opacity + '/' + s.visibility, gR: t.display + '/' + t.opacity + '/' + t.visibility }; });
  await p.click('#go'); await sleep(1200);
  let mode = '';
  for (let i = 0; i < 10; i++) { mode = await p.evaluate(() => (window.__STATS||{}).camMode); if (mode === 'cockpit') break; await p.click('#dhCam'); await sleep(1000); }
  const hudAfter = await p.evaluate(() => { const s = getComputedStyle(document.getElementById('gL')); const t = getComputedStyle(document.getElementById('gR'));
    return { gL: s.display + '/' + s.opacity + '/' + s.visibility, gR: t.display + '/' + t.opacity + '/' + t.visibility,
      camMode: (window.__STATS||{}).camMode, gearShown: (document.querySelector('#gearsel button[data-dir="1"]')||{}).textContent,
      centre: (window.__truck && window.__truck.cab && window.__truck.cab.centreDisplay) ? 'present' : 'none' }; });
  await p.screenshot({ path: '/tmp/photo/live-cockpit.png' });
  console.log(JSON.stringify({ stamp, sw, hudBefore, mode, hudAfter }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
