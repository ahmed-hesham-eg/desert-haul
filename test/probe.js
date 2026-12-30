const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await sleep(600);
  await page.click('#settingsBtn'); await sleep(250);
  await page.click('#panel [data-cam="cockpit"]'); await sleep(900);
  await page.click('#settingsBtn'); await sleep(400);
  const out = await page.evaluate(() => {
    const THREE = window.__THREE, cam = window.__camera, sc = window.__scene;
    const rc = new THREE.Raycaster();
    const res = [];
    for (const [nx, ny] of [[0, 0.92], [0, 0.85], [0, 0.75], [0.25, 0.9], [-0.2, 0.9], [0, 0.55]]) {
      rc.setFromCamera(new THREE.Vector2(nx, ny), cam);
      const hits = rc.intersectObject(sc, true).filter(h => h.object.isMesh && h.object.visible);
      const h = hits[0];
      res.push({ ndc: [nx, ny], name: h ? (h.object.name || (h.object.parent && h.object.parent.name) || '?') : 'none',
        col: h && h.object.material.color ? '#' + h.object.material.color.getHexString() : '??',
        dist: h ? +h.distance.toFixed(2) : -1, pt: h ? [+h.point.x.toFixed(2), +h.point.y.toFixed(2), +h.point.z.toFixed(2)] : null });
    }
    sc.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.computeBoundingSphere();
      const c = o.geometry.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
      const p = c.clone().project(cam);
      if (p.z < 1 && Math.abs(p.x) < 0.45 && p.y > 0.55) {
        res.push({ name: o.name || (o.parent && o.parent.name) || '?', x: +p.x.toFixed(2), y: +p.y.toFixed(2),
          z: +p.z.toFixed(3), col: '#' + (o.material.color ? o.material.color.getHexString() : '??'),
          geo: o.geometry.type, r: +(o.geometry.boundingSphere.radius).toFixed(2),
          dist: +cam.position.distanceTo(c).toFixed(2) });
      }
    });
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
