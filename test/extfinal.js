const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1500);
  // the real trigger: cycle the camera the way a player does, ending in chase
  await p.click('#dhCam'); await sleep(1200);
  await p.click('#dhCam'); await sleep(1500);
  const st = await p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, scene = window.__scene;
    scene.updateMatrixWorld(true);
    const vis = [];
    for (const nm of ['body', 'door_L', 'door_R', 'fittings']) {
      const nd = scene.getObjectByName(nm);
      if (nd) vis.push({ nm, visible: nd.visible });
    }
    const cabBody = (window.__truck && window.__truck.cabBody || []).length;
    const wheels = [];
    for (const nm of ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR']) {
      const nd = scene.getObjectByName(nm);
      if (!nd) { wheels.push({ nm, found: false }); continue; }
      let vis = true, q = nd; while (q) { if (!q.visible) { vis = false; break; } q = q.parent; }
      const v = new TH.Vector3().setFromMatrixPosition(nd.matrixWorld);
      wheels.push({ nm, visible: vis, world: v.toArray().map(x => +x.toFixed(2)) });
    }
    const rig = new TH.Box3().setFromObject(window.__TRUCK_ROOT);
    const C = rig.getCenter(new TH.Vector3());
    const dir = new TH.Vector3(-0.26, 0.20, 0.94).normalize();
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const widthAt = (k) => { cam.position.copy(C.clone().add(dir.clone().multiplyScalar(k))); cam.up.set(0,1,0);
      cam.lookAt(C.x, C.y + 0.6, C.z); cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      let x0=1e9,x1=-1e9; for (const x of [rig.min.x,rig.max.x]) for (const y of [rig.min.y,rig.max.y]) for (const z of [rig.min.z,rig.max.z]) {
        const s2 = proj(new TH.Vector3(x,y,z)); if (s2[0]<x0)x0=s2[0]; if (s2[0]>x1)x1=s2[0]; } return x1-x0; };
    let lo = 6, hi = 90; for (let i=0;i<22;i++){ const mid=(lo+hi)/2; if (widthAt(mid) > 800) lo = mid; else hi = mid; }
    const w = widthAt(hi);
    window.__FREEZE = true;
    return { wheels, oldBody: vis, cabBodyLen: cabBody, rigW: +w.toFixed(1), share: +(w/1600).toFixed(3), camPos: cam.position.toArray().map(v=>+v.toFixed(2)) };
  });
  await sleep(700);
  await p.screenshot({ path: '/tmp/photo/ext-final.png' });
  console.log(JSON.stringify(st));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
