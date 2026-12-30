const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1800);
  await p.evaluate(() => { const el = document.querySelector('#brake');
    el.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 9, bubbles: true })); });
  await sleep(2200);
  await p.evaluate(() => { const el = document.querySelector('#brake');
    el.dispatchEvent(new PointerEvent('pointerup', { pointerId: 9, bubbles: true })); });
  await p.keyboard.down('ArrowLeft');
  await sleep(4200);
  const st = await p.evaluate(() => {
    const scene = window.__scene; let w = null, par = null;
    scene.traverse((o) => { if (!w && o.isMesh && /^wheel_FL/i.test(o.name)) { w = o; par = o.parent; } });
    return { steer: +(window.__STATS.steer||0).toFixed(3),
             meshRotY: w ? +(w.rotation.y*180/Math.PI).toFixed(2) : null,
             parentName: par ? par.name : null, parentRotY: par ? +(par.rotation.y*180/Math.PI).toFixed(2) : null,
             chain: (() => { const out = []; let n = w; for (let i=0;i<5&&n;i++){ out.push(n.name + '|' + (n.rotation.y*180/Math.PI).toFixed(1)); n = n.parent; } return out; })() };
  });
  const cams = [
    ['lockA', [4.5, 1.6, 8.0], [0.5, 0.6, 2.0]],
    ['lockB', [5.5, 1.2, 10.0], [0.6, 0.5, 3.5]],
    ['lockC', [3.0, 1.0, 6.0], [0.8, 0.5, 1.0]],
  ];
  const t = await p.evaluate(() => ({ x: window.__truck.pos.x, z: window.__truck.pos.z }));
  for (const [name, c, l] of cams) {
    await p.evaluate((a) => { window.__FREEZE = true; const cam = window.__camera;
      cam.position.set(a[0], a[1], a[2]); cam.up.set(0,1,0); cam.lookAt(a[3], a[4], a[5]); cam.updateMatrixWorld(true); },
      [t.x + c[0], c[1], t.z + c[2], t.x + l[0], l[1], t.z + l[2]]);
    await sleep(450);
    await p.screenshot({ path: '/tmp/photo/' + name + '.png' });
  }
  console.log(JSON.stringify(st));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
