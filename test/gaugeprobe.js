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
    const TH = window.__THREE, scene = window.__scene;
    scene.updateMatrixWorld(true);
    const res = { meshes: [] };
    scene.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mn = o.material.name || '';
      if (!/Gauge|Needle/i.test(mn) && !/Gauge|Needle/i.test(o.name || '')) return;
      const g = o.geometry;
      const pos = g.attributes.position, uv = g.attributes.uv;
      const bb = new TH.Box3().setFromBufferAttribute(pos);
      // cluster vertices by u<0.5 / u>=0.5 and report centroid+radius in local space
      const groups = { left: [], right: [] };
      if (uv) for (let i = 0; i < pos.count; i++) {
        const u = uv.getX(i);
        const v = new TH.Vector3().fromBufferAttribute(pos, i);
        (u < 0.5 ? groups.left : groups.right).push(v);
      }
      const stat = (arr) => {
        if (!arr.length) return null;
        const c = new TH.Vector3(); arr.forEach(v => c.add(v)); c.multiplyScalar(1/arr.length);
        let r = 0; arr.forEach(v => { r = Math.max(r, v.distanceTo(c)); });
        return { n: arr.length, centroid: c.toArray().map(v=>+v.toFixed(4)), rmax: +r.toFixed(4) };
      };
      res.meshes.push({ name: o.name || '?', mat: mn, visible: o.visible,
        verts: pos.count, tris: g.index ? g.index.count/3 : pos.count/3,
        localBBox: { min: bb.min.toArray().map(v=>+v.toFixed(4)), max: bb.max.toArray().map(v=>+v.toFixed(4)) },
        worldPos: o.getWorldPosition(new TH.Vector3()).toArray().map(v=>+v.toFixed(4)),
        worldScale: o.getWorldScale(new TH.Vector3()).toArray().map(v=>+v.toFixed(4)),
        uvRange: uv ? [Math.min(...Array.from({length:pos.count},(_,i)=>uv.getX(i))).toFixed(3), Math.max(...Array.from({length:pos.count},(_,i)=>uv.getX(i))).toFixed(3)] : null,
        left: stat(groups.left), right: stat(groups.right),
        matProps: { map: !!(o.material.map), emissive: o.material.emissive ? o.material.emissive.getHexString() : null,
          emissiveIntensity: o.material.emissiveIntensity, emissiveMap: !!o.material.emissiveMap,
          alphaTest: o.material.alphaTest, transparent: o.material.transparent, side: o.material.side,
          mapSize: o.material.map && o.material.map.image ? [o.material.map.image.width, o.material.map.image.height] : null } });
    });
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
