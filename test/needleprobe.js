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
  const out = await p.evaluate(() => {
    const TH = window.__THREE, scene = window.__scene, tr = window.__truck;
    scene.updateMatrixWorld(true);
    const res = { needles: {} };
    let gauge = null;
    scene.traverse(o => { if (!gauge && o.isMesh && o.material && o.material.name === 'Gauge_Faces') gauge = o; });
    if (gauge) {
      const pa = gauge.geometry.attributes.position;
      const V = i => new TH.Vector3().fromBufferAttribute(pa, i);
      const bbox = new TH.Box3().setFromBufferAttribute(pa);
      // normal in the gauge's own local space, from three of the four corners
      const a = V(0), b2 = V(1), c = V(2);
      const n = new TH.Vector3().crossVectors(b2.clone().sub(a), c.clone().sub(a)).normalize();
      res.gauge = { name: gauge.name, parent: gauge.parent && (gauge.parent.name || gauge.parent.type),
        pos: gauge.position.toArray().map(v=>+v.toFixed(4)), quat: gauge.quaternion.toArray().map(v=>+v.toFixed(4)),
        scale: gauge.scale.toArray().map(v=>+v.toFixed(4)),
        bbox: { min: bbox.min.toArray().map(v=>+v.toFixed(4)), max: bbox.max.toArray().map(v=>+v.toFixed(4)) },
        normalLocal: n.toArray().map(v=>+v.toFixed(4)) };
      // dial centres in the quad's local space, from the sheet geometry: the two discs sit at
      // texture u 0.2113 and 0.7879, v 0.5186 (centres 270.5 / 1008.5 of 1280, y 265.5 of 512)
      const U0 = 270.5/1280, U1 = 1008.5/1280, VV = 1 - 265.5/512;
      const uv = gauge.geometry.attributes.uv;
      // build the quad's frame from its own uv extremes
      let i00=0,i10=0,i01=0;
      for (let i=1;i<uv.count;i++){
        if (uv.getX(i)+uv.getY(i) < uv.getX(i00)+uv.getY(i00)) i00=i;
        if (uv.getX(i)-uv.getY(i) > uv.getX(i10)-uv.getY(i10)) i10=i;
        if (uv.getY(i)-uv.getX(i) > uv.getY(i01)-uv.getX(i01)) i01=i;
      }
      const P = i => new TH.Vector3().fromBufferAttribute(pa, i);
      const du = P(i10).clone().sub(P(i00));
      const dv = P(i01).clone().sub(P(i00));
      const at = (u,v) => P(i00).clone().add(du.clone().multiplyScalar(u)).add(dv.clone().multiplyScalar(v));
      res.gauge.dialCentresLocal = { rpm: at(U0, VV).toArray().map(v=>+v.toFixed(4)), spd: at(U1, VV).toArray().map(v=>+v.toFixed(4)) };
      res.gauge.frame = { du: du.toArray().map(v=>+v.toFixed(4)), dv: dv.toArray().map(v=>+v.toFixed(4)) };
    }
    for (const nm of ['Needle_Speedo', 'Needle_Tacho']) {
      let m = null;
      scene.traverse(o => { if (!m && o.isMesh && (o.name === nm || (o.parent && o.parent.name === nm))) m = o; });
      if (!m) { res.needles[nm] = null; continue; }
      const g = m.geometry, pa = g.attributes.position;
      const bb = new TH.Box3().setFromBufferAttribute(pa);
      // the tip: the vertex farthest from the mesh origin
      let tip = null, dmax = -1;
      for (let i = 0; i < pa.count; i++) {
        const v = new TH.Vector3().fromBufferAttribute(pa, i);
        const d = v.length();
        if (d > dmax) { dmax = d; tip = v; }
      }
      res.needles[nm] = { mesh: m.name, parent: m.parent && (m.parent.name || m.parent.type),
        pos: m.position.toArray().map(v=>+v.toFixed(4)), quat: m.quaternion.toArray().map(v=>+v.toFixed(4)),
        scale: m.scale.toArray().map(v=>+v.toFixed(4)),
        bbox: { min: bb.min.toArray().map(v=>+v.toFixed(4)), max: bb.max.toArray().map(v=>+v.toFixed(4)) },
        tipLocal: tip.toArray().map(v=>+v.toFixed(4)), tipLen: +dmax.toFixed(4),
        worldPos: m.getWorldPosition(new TH.Vector3()).toArray().map(v=>+v.toFixed(4)) };
    }
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
