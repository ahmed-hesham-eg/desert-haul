const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(2500);
  const info = await p.evaluate(() => {
    const t = window.__truck, TH = window.__THREE, scene = window.__scene;
    const out = { pos: t ? { x: +t.pos.x.toFixed(2), z: +t.pos.z.toFixed(2), yaw: +t.yaw.toFixed(3) } : null, wheels: [] };
    scene.traverse((o) => { if (o.isMesh && /wheel|tyre|tire|rim/i.test(o.name)) {
      const v = new TH.Vector3().setFromMatrixPosition(o.matrixWorld);
      out.wheels.push({ name: o.name.slice(0, 26), p: [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)] }); } });
    out.wheels = out.wheels.slice(0, 14);
    const R = (s) => { const el = document.querySelector(s); if (!el) return null; const r = el.getBoundingClientRect();
      return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; };
    out.dom = { mission: R('#dhMission'), wheel: R('#wheel'), wheelInner: R('#wheelInner'), gas: R('#gas'), brake: R('#brake') };
    return out;
  });
  const { x, z } = info.pos;
  const views = [
    ['ext-front34', [x - 19, 9.0, z + 25], [x, 3.0, z - 1]],
    ['ext-rear34', [x + 17, 9.5, z - 27], [x, 3.0, z + 1]],
    ['ext-side', [x - 31, 7.0, z - 3], [x, 3.0, z - 3]],
  ];
  for (const [name, c, l] of views) {
    await p.evaluate((a) => window.__setCam(a[0], a[1], a[2], a[3], a[4], a[5]), [...c, ...l]);
    await sleep(500);
    await p.screenshot({ path: '/tmp/photo/' + name + '.png' });
  }
  // max lock: hold left until full lock
  await p.evaluate(() => window.__release());
  await p.keyboard.down('ArrowLeft');
  await sleep(1800);
  const lock = await p.evaluate(() => ({ steer: window.__STATS && window.__STATS.steer, wheelInner: document.querySelector('#wheelInner') ? document.querySelector('#wheelInner').style.transform : null }));
  const front = info.wheels.filter(w => /front|tyre|wheel/i.test(w.name)).sort((a, b) => b.p[2] - a.p[2])[0] || info.wheels[0];
  await p.evaluate((a) => window.__setCam(a[0], a[1], a[2], a[3], a[4], a[5]),
    [front.p[0] - 2.6, front.p[1] + 1.0, front.p[2] + 2.6, front.p[0], front.p[1], front.p[2]]);
  await sleep(500);
  await p.screenshot({ path: '/tmp/photo/ext-lock.png' });
  await p.keyboard.up('ArrowLeft');
  console.log(JSON.stringify({ info, lock, front }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
