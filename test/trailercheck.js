const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const errs = []; p.on('pageerror', e => errs.push('ERR ' + e.message));
  p.on('console', m => { const t = m.text(); if (/trailer|fail|error|glb/i.test(t)) errs.push(t.slice(0, 160)); });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(3000);
  await p.screenshot({ path: '/tmp/photo/trailer-chase.png' });
  const r = await p.evaluate(() => {
    const scene = window.__scene, TH = window.__THREE, out = { hits: [], truck: null, stats: { calls: window.__STATS.calls, tris: window.__STATS.tris } };
    const box = (o) => { const bb = new TH.Box3().setFromObject(o); return { min: bb.min.toArray().map(v => +v.toFixed(2)), max: bb.max.toArray().map(v => +v.toFixed(2)) }; };
    scene.traverse((o) => {
      if (!o.name) return;
      if (/trailer/i.test(o.name)) out.hits.push({ name: o.name, type: o.type, visible: o.visible, children: o.children.length, box: box(o) });
      if (!out.truck && /^(truck|cabPivot|model)$/i.test(o.name)) out.truck = { name: o.name, box: box(o) };
    });
    out.hits = out.hits.slice(0, 6);
    out.sceneChildren = scene.children.map(c => c.name || c.type).slice(0, 12);
    return out;
  });
  console.log(JSON.stringify({ ...r, errs: errs.slice(0, 8) }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
