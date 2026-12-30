const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const out = process.argv[2] || '/tmp/photo/cab-live.png';
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument(() => {
    window.__CAB_URL = './assets/scania-final.glb';
    window.__CAB_FULL = true;
    window.__CAB_FIT = { scale: 0.062, x: 0, y: 0.36, z: 5.1, ry: 0 };
    window.__CAB_EYE = { x: 0.486, y: 2.437, z: 6.309, tx: 0.486, ty: -3.07, tz: 25.5 };

  });
  const logs = []; p.on('pageerror', e => logs.push('ERR ' + e.message));
  p.on('console', m => { const t = m.text(); if (/CAB|transmission/i.test(t)) logs.push(t.slice(0, 140)); });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1500);
  await p.click('#dhCam'); await sleep(1200);
  await p.click('#dhCam'); await sleep(1500);
  await p.screenshot({ path: out });
  const st = await p.evaluate(() => {
    const rows = [];
    if (window.__CAB_ROOT) window.__CAB_ROOT.traverse((o) => {
      if (!o.isMesh) return;
      let n = o, name = ''; while (n && !name) { name = n.name || ''; n = n.parent; }
      rows.push({ name, vis: o.visible, tris: Math.round((o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3) });
    });
    return { cam: window.__STATS.camMode, calls: window.__STATS.calls, tris: window.__STATS.tris, rows };
  });
  console.log(JSON.stringify({ st, logs: logs.slice(0, 6) }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
