const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  for (let i = 0; i < 5; i++) {
    const m = await p.evaluate(() => (window.__STATS||{}).camMode);
    if (m === 'cockpit') break;
    await p.click('#dhCam'); await sleep(1600);
  }
  const out = await p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, scene = window.__scene, tr = window.__truck;
    const cab = tr.cab, holder = cab.group;
    scene.updateMatrixWorld(true);
    cam.updateMatrixWorld(true);
    const res = { mode: (window.__STATS||{}).camMode, fov: +cam.fov.toFixed(2),
      camWorld: cam.getWorldPosition(new TH.Vector3()).toArray().map(v=>+v.toFixed(4)),
      holderIsModel: holder === window.__TRUCK_ROOT };
    const rc = new TH.Raycaster();
    const hitAt = (x, y) => {
      rc.setFromCamera(new TH.Vector2(x/1600*2-1, -(y/720*2-1)), cam);
      const hs = rc.intersectObject(holder, true).filter(h => h.object.isMesh && h.object.visible && h.uv);
      const h = hs[0];
      if (!h) return null;
      const nW = (h.face && h.face.normal) ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : null;
      return { name: h.object.name, mat: (h.object.material&&h.object.material.name)||'?',
        uv: [+h.uv.x.toFixed(4), +h.uv.y.toFixed(4)],
        pointW: h.point.toArray().map(v=>+v.toFixed(4)),
        pointL: holder.worldToLocal(h.point.clone()).toArray().map(v=>+v.toFixed(4)),
        normalW: nW ? nW.toArray().map(v=>+v.toFixed(3)) : null, dist: +h.distance.toFixed(4) };
    };
    res.speedo = hitAt(551, 358);
    res.tacho  = hitAt(731, 358);
    // how many px per local unit at that depth, along local x
    if (res.speedo) {
      const L = res.speedo.pointL;
      const proj = (v) => { const q = v.clone().project(cam); return [ (q.x*0.5+0.5)*1600, (0.5-q.y*0.5)*720 ]; };
      const a = proj(holder.localToWorld(new TH.Vector3(L[0],L[1],L[2])));
      const b2 = proj(holder.localToWorld(new TH.Vector3(L[0]+0.1,L[1],L[2])));
      const b3 = proj(holder.localToWorld(new TH.Vector3(L[0],L[1]+0.1,L[2])));
      res.pxPerLocalX = +(Math.hypot(b2[0]-a[0], b2[1]-a[1])/0.1).toFixed(1);
      res.pxPerLocalY = +(Math.hypot(b3[0]-a[0], b3[1]-a[1])/0.1).toFixed(1);
      res.speedoScreen = a.map(v=>+v.toFixed(1));
    }
    // existing 3D needles: where are they really?
    const wp = (o) => { const v = new TH.Vector3(); o.getWorldPosition(v); return v; };
    const proj2 = (v) => { const q = v.clone().project(cam); return [ +((q.x*0.5+0.5)*1600).toFixed(1), +((0.5-q.y*0.5)*720).toFixed(1) ]; };
    res.needleWorld = { rpm: wp(cab.rpmNeedle).toArray().map(v=>+v.toFixed(3)), spd: wp(cab.spdNeedle).toArray().map(v=>+v.toFixed(3)) };
    res.needleScreen = { rpm: proj2(wp(cab.rpmNeedle)), spd: proj2(wp(cab.spdNeedle)) };
    res.holderWorldScale = holder.getWorldScale(new TH.Vector3()).toArray().map(v=>+v.toFixed(4));
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
