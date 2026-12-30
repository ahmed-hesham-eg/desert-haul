const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1280, height: 640, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const logs = []; p.on('pageerror', e => logs.push('ERR ' + e.message));
  p.on('console', m => { const t = m.text(); if (/trailer|SCANIA|asset/i.test(t)) logs.push(t.slice(0, 200)); });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(2500);
  const st = await p.evaluate(() => {
    const root = window.__TRUCK_ROOT; const out = [];
    const three = window.__THREE;
    if (!root) return { err: 'no __TRUCK_ROOT' };
    root.traverse((o) => {
      const nm = o.name || '';
      if (!nm) return;
      let meshes = 0, tris = 0, vis = 0;
      o.traverse((c) => { if (c.isMesh) { meshes++; if (c.visible) vis++; tris += (c.geometry.index ? c.geometry.index.count : c.geometry.attributes.position.count) / 3; } });
      if (!/trailer|body|door|fittings|wheel/i.test(nm)) return;
      const m = o.matrixWorld.elements;
      out.push({ n: nm, vis: o.visible, meshes, visMeshes: vis, tris: Math.round(tris),
        wp: [ +m[12].toFixed(2), +m[13].toFixed(2), +m[14].toFixed(2) ] });
    });
    return { out, rootPos: (() => { const m = root.matrixWorld.elements; return [ +m[12].toFixed(2), +m[13].toFixed(2), +m[14].toFixed(2) ]; })(),
      trailerPivot: window.__TRUCK && window.__TRUCK.trailerPivot ? (() => { const m = window.__TRUCK.trailerPivot.matrixWorld.elements; return [ +m[12].toFixed(2), +m[13].toFixed(2), +m[14].toFixed(2) ]; })() : null };
  });
  console.log(JSON.stringify({ st, logs: logs.slice(0, 6) }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
