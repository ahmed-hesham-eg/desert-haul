const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 800, height: 360, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(2000);
  const r = await p.evaluate(() => {
    const root = window.__TRUCK_ROOT; const out = { children: [], meshes: [] };
    root.children.forEach((c) => out.children.push({ name: c.name, type: c.type, visible: c.visible, kids: c.children.length }));
    const seen = new Set();
    root.traverse((o) => {
      if (!o.isMesh) return;
      let vis = true, n = o; while (n) { if (!n.visible) { vis = false; break; } n = n.parent; }
      const m = o.material; const nm = (m && m.name) || '';
      const map = m && m.map ? (m.map.name || m.map.uuid.slice(0, 6)) : '';
      const key = (o.name || '') + '|' + nm + '|' + map;
      if (seen.has(key)) return; seen.add(key);
      out.meshes.push({ name: (o.name || '').slice(0, 26), visible: vis, mat: nm.slice(0, 22), map: String(map).slice(0, 22),
                        tris: o.geometry && o.geometry.index ? o.geometry.index.count / 3 : (o.geometry ? o.geometry.attributes.position.count / 3 : 0) });
    });
    out.meshes = out.meshes.slice(0, 40);
    return out;
  });
  console.log(JSON.stringify(r));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
