const puppeteer = require('puppeteer-core');
const fs = require('fs');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://localhost:8080/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go');
  await sleep(1500);
  const fps = await p.evaluate(() => new Promise(res => { let n = 0; const t0 = performance.now();
    const f = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(f); else res(n); }; requestAnimationFrame(f); }));
  const json = await p.evaluate(async () => {
    window.__M = []; const t0 = performance.now();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    await new Promise(r => { const loop = () => { const s = window.__STATS || {}; const d = s.dbg || {};
      window.__M.push([+((performance.now() - t0) / 1000).toFixed(2), +(s.speed * 3.6).toFixed(2), d.rpm || 0, s.gear, d.acc || 0, d.shiftT || 0]);
      if (performance.now() - t0 < 140000) requestAnimationFrame(loop); else r(); }; requestAnimationFrame(loop); });
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' }));
    return JSON.stringify(window.__M);
  });
  fs.writeFileSync('/tmp/trace.json', json);
  console.log('FPS ' + fps + ' ROWS ' + JSON.parse(json).length);
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
