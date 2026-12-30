// Square-on close-ups of the wheel at rest, 90 and 180 degrees, driven the way
// a player drives it (finger on the on-screen wheel, held).
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = process.env.OUT || '/tmp/photo/flat';
const log = (...a) => console.log(...a);

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage', '--allow-file-access-from-files', '--hide-scrollbars', '--window-size=560,250'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 560, height: 250, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const logs = [];
  page.on('pageerror', (e) => logs.push('ERR ' + e.message));
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(400);
  await page.click('#settingsBtn'); await sleep(200);
  await page.click('#panel [data-cam="cockpit"]'); await sleep(300);
  await page.click('#settingsBtn'); await sleep(300);

  // camera square-on to the wheel, close in
  await page.evaluate(() => {
    const THREE = window.__THREE, scene = window.__scene, cam = window.__camera;
    const mount = scene.getObjectByName('wheelMount');
    const hub = new THREE.Vector3(); mount.getWorldPosition(hub);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(mount.getWorldQuaternion(new THREE.Quaternion()));
    window.__FREEZE = true;
    cam.position.copy(hub).addScaledVector(n, -1.25);
    cam.up.set(0, 1, 0); cam.lookAt(hub); cam.fov = 40; cam.updateProjectionMatrix();
  });
  await sleep(300);

  const read = () => page.evaluate(() => {
    const s = window.__scene.getObjectByName('wheelSpin');
    return +s.rotation.z.toFixed(4);
  });

  const cdp = await page.target().createCDPSession();
  const box = await page.evaluate(() => {
    const b = document.querySelector('#wheel').getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });

  await page.screenshot({ path: `${OUT}/sq-000.png` });
  log('angle 0 ->', await read());

  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y, id: 1 }] });
  for (const [dx, tag] of [[120, 'sq-090'], [240, 'sq-180'], [-120, 'sq-m090']]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + dx, y: box.y, id: 1 }] });
    await sleep(350);
    log(tag, 'spin =', await read());
    await page.screenshot({ path: `${OUT}/${tag}.png` });
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(200);
  log('logs', JSON.stringify(logs));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
