const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1000);
  const gas = await p.$('#gas'); const bb = await gas.boundingBox();
  await p.mouse.move(bb.x+bb.width/2, bb.y+bb.height/2); await p.mouse.down();
  await sleep(9000);
  const st = await p.evaluate(() => ({
    mode: (window.__STATS||{}).camMode, rpm: Math.round(window.__truck.rpm), kmh: +(window.__truck.speed*3.6).toFixed(1),
    rpmText: (document.getElementById('rpmval')||{}).textContent, spdText: (document.getElementById('spd')||{}).textContent,
    rpmNeedle: (document.getElementById('needleRpm')||{}).style.transform, spdNeedle: (document.getElementById('needleSpd')||{}).style.transform,
    gL: (()=>{const e=document.getElementById('gL'); const r=e&&e.getBoundingClientRect(); return r?[+r.width.toFixed(0),+r.height.toFixed(0)]:null})()
  }));
  await p.screenshot({ path: '/tmp/photo/chase-merge.png' });
  await p.mouse.up();
  console.log(JSON.stringify(st));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
