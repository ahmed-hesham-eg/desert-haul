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
    const TH = window.__THREE, cam = window.__camera, t = window.__truck;
    const target = new TH.Vector3(t.pos.x + 1.04, 0.55, t.pos.z + 8.75);
    const eye = new TH.Vector3(t.pos.x + 4.2, 1.75, t.pos.z + 12.2);
    window.__FREEZE = true;
    const parent = cam.parent;
    let localEye = eye.clone();
    if (parent) { const inv = new TH.Matrix4().copy(parent.matrixWorld).invert(); localEye = eye.clone().applyMatrix4(inv); }
    cam.position.copy(localEye); cam.up.set(0,1,0); cam.lookAt(target);
    cam.updateMatrixWorld(true);
    return { parent: parent ? parent.type + '/' + (parent.name||'-') : null,
             parentPos: parent ? parent.matrixWorld.elements.slice(12,15).map(v=>+v.toFixed(2)) : null,
             camWorld: new TH.Vector3().setFromMatrixPosition(cam.matrixWorld).toArray().map(v=>+v.toFixed(2)),
             target: target.toArray().map(v=>+v.toFixed(2)), steer: +(window.__STATS.steer||0).toFixed(3) };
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
