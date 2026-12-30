const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--disable-dev-shm-usage', '--allow-file-access-from-files', '--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1568, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const logs = [];
  p.on('console', (m) => logs.push(m.text().slice(0, 200)));
  p.on('pageerror', (e) => logs.push('ERR ' + e.message));
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(2000);
  await p.screenshot({ path: '/tmp/photo/rig-chase.png' });
  await p.keyboard.down('ArrowUp'); await sleep(4000); await p.keyboard.up('ArrowUp');
  await p.screenshot({ path: '/tmp/photo/rig-chase2.png' });
  const st = await p.evaluate(() => ({ speed: +(window.__STATS.speed || 0).toFixed(1), calls: window.__STATS.calls, tris: window.__STATS.tris }));
  console.log(JSON.stringify({ st, logs: logs.filter((l) => /SOURCED|SCANIA|trailer|WHEEL/i.test(l)) }, null, 1));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
