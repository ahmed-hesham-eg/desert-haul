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
  await p.click('#dhCam'); await sleep(1800);
  const out = await p.evaluate(() => {
    const TH = window.__THREE, cam = window.__camera, scene = window.__scene, tr = window.__truck;
    const res = { mode: (window.__STATS||{}).camMode, fov: cam.fov, vp: [innerWidth, innerHeight] };
    const cab = tr && tr.cab;
    res.cabGlb = !!(cab && cab.glb);
    if (!cab) return res;
    scene.updateMatrixWorld(true);
    const holder = cab.group;
    const w = (o) => { const v = new TH.Vector3(); o.getWorldPosition(v); return v; };
    const proj = (v) => { const q = v.clone().project(cam); return [ +((q.x*0.5+0.5)*innerWidth).toFixed(1), +((0.5-q.y*0.5)*innerHeight).toFixed(1) ]; };
    res.rpmNeedle = { local: cab.rpmNeedle.position.toArray().map(v=>+v.toFixed(4)), screen: proj(w(cab.rpmNeedle)) };
    res.spdNeedle = { local: cab.spdNeedle.position.toArray().map(v=>+v.toFixed(4)), screen: proj(w(cab.spdNeedle)) };
    const rc = new TH.Raycaster();
    const hitAt = (px) => {
      rc.setFromCamera(new TH.Vector2(px[0]/innerWidth*2-1, -(px[1]/innerHeight*2-1)), cam);
      const hs = rc.intersectObject(holder, true).filter(h => h.object.isMesh && h.object.visible);
      const h = hs[0];
      if (!h) return null;
      return { name: h.object.name || '?', mat: (h.object.material && h.object.material.name) || '?',
        hasMap: !!(h.object.material && h.object.material.map),
        mapSize: h.object.material && h.object.material.map && h.object.material.map.image ? [h.object.material.map.image.width, h.object.material.map.image.height] : null,
        uv: h.uv ? [+h.uv.x.toFixed(4), +h.uv.y.toFixed(4)] : null,
        point: h.point.toArray().map(v=>+v.toFixed(4)), dist: +h.distance.toFixed(4),
        normal: h.face ? h.face.normal.toArray().map(v=>+v.toFixed(3)) : null };
    };
    res.hitRpm = hitAt(res.rpmNeedle.screen);
    res.hitSpd = hitAt(res.spdNeedle.screen);
    const d = res.hitSpd ? res.hitSpd.dist : (res.hitRpm && res.hitRpm.dist);
    if (d) res.worldPerPx = +(2*d*Math.tan(cam.fov*Math.PI/360)/innerHeight).toFixed(6);
    const c = w(cab.spdNeedle).clone();
    const near = [];
    holder.traverse((o) => {
      if (!o.isMesh) return;
      const bb = new TH.Box3().setFromObject(o);
      if (!bb.containsPoint(c)) return;
      near.push({ name: o.name || '?', mat: (o.material&&o.material.name)||'?',
        map: !!(o.material&&o.material.map), size: bb.getSize(new TH.Vector3()).toArray().map(v=>+v.toFixed(3)) });
    });
    res.meshesContainingClusterPoint = near;
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
