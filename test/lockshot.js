const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(2000);
  const w = await p.evaluate(() => {
    const TH = window.__THREE, scene = window.__scene, list = [];
    scene.traverse((o) => { if (!o.isMesh || !/wheel|tyre|tire/i.test(o.name) || /trailer/i.test(o.name)) return;
      const v = new TH.Vector3().setFromMatrixPosition(o.matrixWorld);
      list.push({ name: o.name.slice(0, 30), p: [+v.x.toFixed(2), +v.y.toFixed(2), +v.z.toFixed(2)] }); });
    return { n: list.length, list: list.slice(0, 20) };
  });
  await p.evaluate(() => { const el = document.querySelector('#brake');
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, bubbles: true })); });
  await sleep(2600);
  await p.evaluate(() => { const el = document.querySelector('#brake');
    el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, bubbles: true })); });
  await p.keyboard.down('ArrowLeft');
  await sleep(4200);
  const lock = await p.evaluate(() => ({ steer: +(window.__STATS.steer || 0).toFixed(3), inner: document.querySelector('#wheelInner').style.transform }));
  const front = await p.evaluate(() => { const t = window.__truck;
    return { name: 'truck.pos+axle', p: [+(t.pos.x + 1.04).toFixed(2), 0.55, +(t.pos.z + 8.75).toFixed(2)],
             speed: +(t.speed || 0).toFixed(2), pos: [+t.pos.x.toFixed(2), +t.pos.z.toFixed(2)] }; });
  const cx = front.p[0] + 2.6, cy = front.p[1] + 1.0, cz = front.p[2] + 2.2;
  await p.evaluate((a) => window.__setCam(a[0], a[1], a[2], a[3], a[4], a[5]), [cx, cy, cz, front.p[0], front.p[1], front.p[2]]);
  await sleep(500);
  await p.screenshot({ path: '/tmp/photo/ext-lock.png' });
  await p.keyboard.up('ArrowLeft');
  await sleep(2000);
  const straight = await p.evaluate(() => +(window.__STATS.steer || 0).toFixed(3));
  await p.screenshot({ path: '/tmp/photo/ext-straight.png' });
  console.log(JSON.stringify({ wheels: w.n, front, lock, straight }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
