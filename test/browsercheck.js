const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(1200);
  const before = await p.evaluate(() => ({ mass: window.__truck.mass, gear: window.__truck.gear, dl: !!window.__truck.dl,
    dbg: window.__STATS.dbg, label: (window.__STATS||{}).gear }));
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })));
  await sleep(9000);
  const after = await p.evaluate(() => ({ kmh: +(window.__truck.speed*3.6).toFixed(1), rpm: Math.round(window.__truck.rpm),
    gear: window.__truck.gear, dbg: window.__STATS.dbg, stats: { speed: window.__STATS.speed, gear: window.__STATS.gear },
    display: (window.__truck.cab && window.__truck.cab.centreDisplay) ? 'present' : 'missing' }));
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' })));
  console.log(JSON.stringify({ before, after }, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
