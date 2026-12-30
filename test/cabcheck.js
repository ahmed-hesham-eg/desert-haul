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
  const probe = () => p.evaluate(() => {
    const s = window.__scene, out = { mode: (window.__STATS||{}).camMode, semi: [], scania: null };
    for (const nm of ['body', 'door_L', 'door_R', 'fittings']) {
      const nd = s.getObjectByName(nm);
      out.semi.push({ nm, inGraph: !!nd && !!nd.parent, visible: nd ? nd.visible : null });
    }
    const sb = window.__truck && window.__truck.scaniaBody;
    if (sb) { let v = true, q = sb; while (q) { if (!q.visible) { v = false; break; } q = q.parent; } out.scania = { visible: sb.visible, rendered: v }; }
    return out;
  });
  const shot = async (tag) => { await p.screenshot({ path: '/tmp/photo/cab-' + tag + '.png' }); return probe(); };
  const states = {};
  states.chase1 = await shot('1chase');
  await p.click('#dhCam'); await sleep(1500); states.cockpit1 = await shot('2cockpit');
  await p.click('#dhCam'); await sleep(1500); states.chase2 = await shot('3chase');
  await p.evaluate(() => { const b2 = document.querySelector('#panel [data-cam="orbit"]'); if (b2) b2.click(); });
  await sleep(2000); states.orbit = await shot('4orbit');
  await p.click('#dhCam'); await sleep(1800); states.cockpit2 = await shot('5cockpit');
  await p.click('#dhCam'); await sleep(1800);
  // deliverable: right-front three-quarter at 50 percent of frame width, AFTER the cycle
  const frame = await p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, scene = window.__scene;
    scene.updateMatrixWorld(true);
    const rig = new TH.Box3().setFromObject(window.__TRUCK_ROOT);
    const C = rig.getCenter(new TH.Vector3());
    const dir = new TH.Vector3(-0.34, 0.22, 0.91).normalize();
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
    const widthAt = (k) => { cam.position.copy(C.clone().add(dir.clone().multiplyScalar(k))); cam.up.set(0,1,0);
      cam.lookAt(C.x, C.y + 0.5, C.z); cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
      let x0=1e9,x1=-1e9; for (const x of [rig.min.x,rig.max.x]) for (const y of [rig.min.y,rig.max.y]) for (const z of [rig.min.z,rig.max.z]) {
        const s2 = proj(new TH.Vector3(x,y,z)); if (s2[0]<x0)x0=s2[0]; if (s2[0]>x1)x1=s2[0]; } return x1-x0; };
    let lo = 6, hi = 90; for (let i=0;i<22;i++){ const mid=(lo+hi)/2; if (widthAt(mid) > 800) lo = mid; else hi = mid; }
    const w = widthAt(hi); window.__FREEZE = true;
    return { rigW: +w.toFixed(1), share: +(w/1600).toFixed(3) };
  });
  await sleep(700);
  await p.screenshot({ path: '/tmp/photo/cab-6deliverable.png' });
  states.deliverable = frame;
  console.log(JSON.stringify(states));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
