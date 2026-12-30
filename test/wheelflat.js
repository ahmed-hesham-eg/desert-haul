// Flat-turn proof, numeric: the rim of a wheel is rotationally symmetric, so
// its projected silhouette on screen must not move at all as the wheel turns.
// If the wheel precesses (turns about the column instead of its own plane) the
// silhouette sweeps. This measures that for the current rig and for the old
// behaviour, so the difference is a number, not an opinion.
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
  page.on('console', (m) => { if (/WHEEL|error/i.test(m.text())) logs.push(m.text()); });
  page.on('pageerror', (e) => logs.push('ERR ' + e.message));

  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(400);
  await page.click('#settingsBtn'); await sleep(200);
  await page.click('#panel [data-cam="cockpit"]'); await sleep(300);
  await page.click('#settingsBtn'); await sleep(300);

  const out = await page.evaluate(() => {
    const THREE = window.__THREE;
    const scene = window.__scene;
    const cam = window.__camera;
    const spin = scene.getObjectByName('wheelSpin');
    const mount = scene.getObjectByName('wheelMount');
    let wheel = null;
    spin.traverse((o) => { if (!wheel && o.isMesh) wheel = o; });
    if (!wheel) return { error: 'no wheel mesh under wheelSpin' };

    // freeze the camera square-on to the wheel so the silhouette is unambiguous
    const hub = new THREE.Vector3();
    mount.getWorldPosition(hub);
    const n = new THREE.Vector3(0, 0, 1).applyQuaternion(mount.getWorldQuaternion(new THREE.Quaternion()));
    window.__FREEZE = true;
    cam.position.copy(hub).addScaledVector(n, -1.15);
    cam.up.set(0, 1, 0);
    cam.lookAt(hub);
    cam.fov = 45; cam.updateProjectionMatrix();

    const pos = wheel.geometry.attributes.position;
    const v = new THREE.Vector3();

    function measure() {
      scene.updateMatrixWorld(true);
      cam.updateMatrixWorld(true);
      let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, cx = 0, cy = 0, n2 = 0;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(wheel.matrixWorld).project(cam);
        const x = (v.x * 0.5 + 0.5) * 560, y = (-v.y * 0.5 + 0.5) * 250;
        if (x < minx) minx = x; if (x > maxx) maxx = x;
        if (y < miny) miny = y; if (y > maxy) maxy = y;
        cx += x; cy += y; n2++;
      }
      return { minx, maxx, miny, maxy, w: maxx - minx, h: maxy - miny, cx: cx / n2, cy: cy / n2 };
    }

    const angles = [0, 45, 90, 135, 180, 225, 270, 315];
    const rig = angles.map((deg) => {
      spin.rotation.z = (deg * Math.PI) / 180;
      const m = measure();
      return { deg, ...m };
    });

    // the old behaviour: rotate the wheel node about its own Y axis
    spin.rotation.z = 0;
    const wheelNode = wheel.parent && wheel.parent.name === 'wheelSpin' ? wheel : wheel;
    const old = angles.map((deg) => {
      wheelNode.rotation.order = 'YXZ';
      wheelNode.rotation.set(0, (deg * Math.PI) / 180, 0);
      const m = measure();
      return { deg, ...m };
    });
    wheelNode.rotation.set(0, 0, 0);

    const spread = (rows, k) => Math.max(...rows.map((r) => r[k])) - Math.min(...rows.map((r) => r[k]));
    return {
      hub: hub.toArray().map((x) => +x.toFixed(3)),
      rig: { w: +spread(rig, 'w').toFixed(3), h: +spread(rig, 'h').toFixed(3), cx: +spread(rig, 'cx').toFixed(3), cy: +spread(rig, 'cy').toFixed(3) },
      old: { w: +spread(old, 'w').toFixed(3), h: +spread(old, 'h').toFixed(3), cx: +spread(old, 'cx').toFixed(3), cy: +spread(old, 'cy').toFixed(3) },
      rigRows: rig.map((r) => ({ deg: r.deg, w: +r.w.toFixed(2), h: +r.h.toFixed(2), cx: +r.cx.toFixed(2), cy: +r.cy.toFixed(2) })),
      oldRows: old.map((r) => ({ deg: r.deg, w: +r.w.toFixed(2), h: +r.h.toFixed(2), cx: +r.cx.toFixed(2), cy: +r.cy.toFixed(2) })),
    };
  });
  log('FLAT', JSON.stringify(out, null, 1));

  // two frames of the close-up, 0 and 180
  for (const deg of [0, 90, 180]) {
    await page.evaluate((d) => {
      const s = window.__scene.getObjectByName('wheelSpin');
      s.rotation.z = (d * Math.PI) / 180;
    }, deg);
    await sleep(250);
    await page.screenshot({ path: `${OUT}/flat-${deg}.png` });
  }
  log('logs', JSON.stringify(logs));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
