const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(1500);
  const out = await page.evaluate(() => {
    const sc = window.__scene, truck = window.__truck;
    const isTruck = (o) => { let p = o; while (p) { if (p === truck.root) return true; p = p.parent; } return false; };
    const visible = (o) => { let p = o; while (p) { if (!p.visible) return false; p = p.parent; } return true; };
    const rows = [];
    sc.traverse((o) => {
      if (!o.isMesh || !visible(o)) return;
      const g = o.geometry; if (!g) return;
      const base = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
      const inst = o.isInstancedMesh ? o.count : 1;
      let grp = o, chain = [];
      while (grp && grp !== sc) { chain.push(grp.name || grp.type); grp = grp.parent; }
      rows.push({ name: o.name || g.type, parent: chain.slice(1, 4).join(' < ') || 'scene',
        base: Math.round(base), inst, tris: Math.round(base * inst), truck: isTruck(o), instanced: !!o.isInstancedMesh });
    });
    rows.sort((a, b) => b.tris - a.tris);
    const total = rows.reduce((a, b) => a + b.tris, 0);
    const truckT = rows.filter(r => r.truck).reduce((a, b) => a + b.tris, 0);
    const instT = rows.filter(r => r.instanced).reduce((a, b) => a + b.tris, 0);
    return { total, truckT, instT, count: rows.length, top: rows.slice(0, 16),
      instanced: rows.filter(r => r.instanced).map(r => ({ name: r.name, parent: r.parent, base: r.base, inst: r.inst, tris: r.tris })).slice(0, 12) };
  });
  console.log(JSON.stringify(out));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
