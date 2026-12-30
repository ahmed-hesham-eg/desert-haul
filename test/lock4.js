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
  await p.evaluate(() => { const el = document.querySelector('#brake');
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, bubbles: true })); });
  await sleep(2400);
  await p.evaluate(() => { const el = document.querySelector('#brake');
    el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, bubbles: true })); });
  await p.keyboard.down('ArrowLeft');
  await sleep(4200);
  const shot = await p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, scene = window.__scene;
    let wheel = null, root = window.__TRUCK_ROOT;
    scene.traverse((o) => { if (o.isMesh && /^wheel_FL/i.test(o.name) && !wheel) wheel = o; });
    scene.updateMatrixWorld(true);
    const wc = new TH.Box3().setFromObject(wheel).getCenter(new TH.Vector3());
    const rig = root ? new TH.Box3().setFromObject(root) : null;
    window.__FREEZE = true;
    cam.position.set(wc.x + 2.9, wc.y + 1.35, wc.z + 2.6);
    cam.up.set(0, 1, 0); cam.lookAt(wc);
    cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    const q = wc.clone().project(cam);
    return { wheelWorld: wc.toArray().map(v => +v.toFixed(2)),
             rigBox: rig ? { min: rig.min.toArray().map(v=>+v.toFixed(1)), max: rig.max.toArray().map(v=>+v.toFixed(1)) } : null,
             camWorld: cam.position.toArray().map(v => +v.toFixed(2)),
             wheelOnScreen: [Math.round((q.x*0.5+0.5)*1600), Math.round((0.5-q.y*0.5)*720)],
             steer: +(window.__STATS.steer||0).toFixed(3) };
  });
  await sleep(600);
  await p.screenshot({ path: '/tmp/photo/ext-lock.png' });
  await p.keyboard.up('ArrowLeft');
  await sleep(2200);
  const st = await p.evaluate(() => +(window.__STATS.steer||0).toFixed(3));
  await p.screenshot({ path: '/tmp/photo/ext-straight.png' });
  console.log(JSON.stringify({ ...shot, straight: st }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
