const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--disable-dev-shm-usage', '--allow-file-access-from-files', '--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1568, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const logs = [];
  p.on('pageerror', (e) => logs.push('ERR ' + e.message));
  p.on('console', (m) => { const t = m.text(); if (/wheel|SCANIA/i.test(t)) logs.push(t.slice(0, 120)); });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1500);
  const sample = () => p.evaluate(() => {
    const bm = window.__SCANIA_BODY; const out = { wheels: {}, bodyY: null };
    const wp = (o) => { const m = o.matrixWorld.elements; return [+m[12].toFixed(3), +m[13].toFixed(3), +m[14].toFixed(3)]; };
    if (!bm) return { err: 'no __SCANIA_BODY' };
    for (const n of ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']) {
      const o = bm.getObjectByName(n);
      if (!o) { out.wheels[n] = 'MISSING'; continue; }
      out.wheels[n] = { rot: [+o.rotation.x.toFixed(3), +o.rotation.y.toFixed(3), +o.rotation.z.toFixed(3)], wp: wp(o) };
    }
    if (bm.parent) out.bodyY = wp(bm);
    return out;
  });
  const a = await sample();
  await p.keyboard.down('ArrowUp'); await sleep(3500); await p.keyboard.up('ArrowUp'); await sleep(300);
  const c = await sample();
  const st = await p.evaluate(() => ({ speed: window.__STATS.speed, calls: window.__STATS.calls, tris: window.__STATS.tris, cam: window.__STATS.camMode }));
  await p.screenshot({ path: '/tmp/photo/wheels-run.png' });
  // full lock
  await p.keyboard.down('ArrowLeft'); await sleep(2500);
  const lock = await p.evaluate(() => ({ wheelDeg: window.__STATS.wheelDeg, roadDeg: window.__STATS.roadDeg }));
  await p.screenshot({ path: '/tmp/photo/lock2.png' });
  await p.keyboard.up('ArrowLeft');
  console.log(JSON.stringify({ before: a, after: c, st, lock, logs: logs.slice(0, 5) }, null, 1));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
