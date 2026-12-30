const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(6000);
  const ft = await p.evaluate(() => ({ ft: window.__STATS.ft, text: (document.getElementById('ftime')||{}).textContent, ver: (document.getElementById('ver')||{}).textContent }));
  await p.click('#dhSet'); await sleep(600);
  const r = await p.evaluate(() => { const b = document.getElementById('panel').getBoundingClientRect(); return { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height) }; });
  await p.screenshot({ path: '/tmp/photo/panel2.png', clip: { x: Math.max(0, r.x - 8), y: Math.max(0, r.y - 8), width: r.w + 16, height: r.h + 16 } });
  console.log(JSON.stringify({ ft, errs: errs.slice(0, 3) }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
