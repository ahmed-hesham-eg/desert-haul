const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 848, height: 477, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(2500);
  const read = () => p.evaluate(() => ({ kmh: Math.round((window.__STATS.speed||0)*3.6), rpm: Math.round(window.__STATS.rpm||0),
    spdT: document.querySelector('#needleSpd').style.transform, rpmT: document.querySelector('#needleRpm').style.transform,
    spdText: (document.querySelector('#spd')||{}).textContent, rpmText: (document.querySelector('#rpmval')||{}).textContent }));
  const a = await read();
  await p.screenshot({ path: '/tmp/photo/n848-idle.png' });
  await p.keyboard.down('ArrowUp');
  for (let i = 0; i < 12; i++) { await sleep(2500); const s = await read(); if (s.rpm > 1750 || s.kmh > 55) break; }
  const c = await read();
  await p.screenshot({ path: '/tmp/photo/n848-rev.png' });
  await p.keyboard.up('ArrowUp');
  console.log(JSON.stringify({ idle: a, high: c }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
