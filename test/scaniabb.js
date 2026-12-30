const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const q = process.argv[2] || '';
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const logs = []; page.on('console', m => logs.push(m.text())); page.on('pageerror', e => logs.push('ERR ' + e.message));
  await page.goto('file:///workspace/truck-phase0/index.html' + q, { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await sleep(1200);
  const out = await page.evaluate(() => {
    const THREE = window.__THREE, sc = window.__scene;
    sc.updateMatrixWorld(true);
    let holder = null;
    sc.traverse(o => { if (o.name === 'cabInterior') holder = o; });
    if (!holder) return { err: 'no holder' };
    const hb = new THREE.Box3().setFromObject(holder);
    const rows = [];
    holder.traverse(o => {
      if (!o.isMesh) return;
      const b = new THREE.Box3().setFromObject(o);
      if (b.isEmpty()) return;
      const c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3());
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      const g = o.geometry;
      const tris = g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
      rows.push({ n: o.name || '?', c: [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2)],
        s: [+s.x.toFixed(2), +s.y.toFixed(2), +s.z.toFixed(2)], t: Math.round(tris),
        mat: m ? (m.name || '') : '', col: m && m.color ? '#' + m.color.getHexString() : '',
        op: m ? +(m.opacity === undefined ? 1 : m.opacity).toFixed(2) : 1, tr: m ? !!m.transparent : false,
        side: m ? m.side : -1 });
    });
    rows.sort((a, b) => a.c[2] - b.c[2] || a.c[1] - b.c[1]);
    return { holder: { min: hb.min.toArray().map(v => +v.toFixed(2)), max: hb.max.toArray().map(v => +v.toFixed(2)) }, rows };
  });
  console.log(JSON.stringify(out));
  console.log('LOGS ' + JSON.stringify(logs.filter(l => l.indexOf('CAB') === 0 || l.indexOf('ERR') === 0).slice(0, 6)));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
