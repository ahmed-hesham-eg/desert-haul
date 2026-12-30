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
  for (let i = 0; i < 4; i++) {
    const m = await p.evaluate(() => (window.__STATS||{}).camMode);
    if (m === 'cockpit') break;
    await p.click('#dhCam'); await sleep(1600);
  }
  const out = await p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, scene = window.__scene, tr = window.__truck;
    const res = { mode: (window.__STATS||{}).camMode, fov: +cam.fov.toFixed(2) };
    const cab = tr.cab, holder = cab.group;
    scene.updateMatrixWorld(true);
    res.holderScale = holder.getWorldScale(new TH.Vector3()).toArray().map(v=>+v.toFixed(4));
    const w = (o) => { const v = new TH.Vector3(); o.getWorldPosition(v); return v; };
    const proj = (v) => { const q = v.clone().project(cam); return [ +((q.x*0.5+0.5)*innerWidth).toFixed(1), +((0.5-q.y*0.5)*innerHeight).toFixed(1) ]; };
    const rp = proj(w(cab.rpmNeedle)), sp = proj(w(cab.spdNeedle));
    res.needlesScreen = { rpm: rp, spd: sp };
    const rc = new TH.Raycaster();
    const hitAt = (px) => {
      rc.setFromCamera(new TH.Vector2(px[0]/innerWidth*2-1, -(px[1]/innerHeight*2-1)), cam);
      const hs = rc.intersectObject(holder, true).filter(h => h.object.isMesh && h.object.visible && h.object.material && h.object.material.name === 'Interior_Atlas');
      const h = hs[0];
      if (!h) return null;
      const nW = h.face.normal.clone().transformDirection(h.object.matrixWorld);
      const nL = nW.clone().applyQuaternion(holder.getWorldQuaternion(new TH.Quaternion()).invert());
      return { name: h.object.name, uv: [+h.uv.x.toFixed(4), +h.uv.y.toFixed(4)],
        pointW: h.point.toArray().map(v=>+v.toFixed(4)),
        pointL: holder.worldToLocal(h.point.clone()).toArray().map(v=>+v.toFixed(4)),
        normalW: nW.toArray().map(v=>+v.toFixed(3)), normalL: nL.toArray().map(v=>+v.toFixed(3)),
        dist: +h.distance.toFixed(4) };
    };
    res.hitRpm = hitAt(rp); res.hitSpd = hitAt(sp);
    const d = res.hitSpd ? res.hitSpd.dist : 1;
    const wpp = 2*d*Math.tan(cam.fov*Math.PI/360)/innerHeight;   // world units per screen px
    res.worldPerPx = +wpp.toFixed(6);
    // local x -> screen px scale, measured by projecting a local offset at each dial
    const localToPx = (localCentre, dx) => {
      const a = holder.localToWorld(new TH.Vector3(localCentre[0], localCentre[1], localCentre[2]));
      const b2 = holder.localToWorld(new TH.Vector3(localCentre[0]+dx, localCentre[1], localCentre[2]));
      const pa = proj(a), pb = proj(b2);
      return Math.hypot(pb[0]-pa[0], pb[1]-pa[1]) / dx;   // px per local unit
    };
    res.pxPerLocal_rpm = +localToPx([0.395,0.795,0.448], 0.02).toFixed(1);
    res.pxPerLocal_spd = +localToPx([0.585,0.795,0.448], 0.02).toFixed(1);
    res.localRadiusFor = (px, pxPerLocal) => +( (px/2) / pxPerLocal ).toFixed(5);
    res.rpmRadiusLocal = +( (97/2) / res.pxPerLocal_rpm ).toFixed(5);
    res.spdRadiusLocal = +( (104/2) / res.pxPerLocal_spd ).toFixed(5);
    res.spacingLocal = 0.585 - 0.395;
    res.spacingPx = +(proj(w(cab.spdNeedle))[0] - proj(w(cab.rpmNeedle))[0]).toFixed(1);
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await p.screenshot({ path: '/tmp/photo/probe-cockpit.png' });
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
