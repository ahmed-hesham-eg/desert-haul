const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(1200);
  const out = await page.evaluate(() => {
    const sc = window.__scene, truck = window.__truck;
    const tris = (o) => { const g = o.geometry; if (!g) return 0; return g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0); };
    const bucket = (root, label) => {
      let t = 0, c = 0;
      root.traverse((o) => {
        if (!o.isMesh) return;
        let p = o, hidden = false;
        while (p) { if (!p.visible) hidden = true; p = p.parent; }
        if (hidden) return;
        t += tris(o); c++;
      });
      return { label, tris: Math.round(t), calls: c };
    };
    const rows = [bucket(truck.root, 'truck+trailer')];
    const world = [];
    sc.children.forEach((ch) => { if (ch === truck.root) return; world.push(bucket(ch, ch.name || ch.type)); });
    const wt = world.reduce((a, b) => ({ tris: a.tris + b.tris, calls: a.calls + b.calls }), { tris: 0, calls: 0 });
    rows.push({ label: 'world+sky total', tris: wt.tris, calls: wt.calls });
    rows.push({ label: 'top world groups', detail: world.filter(w => w.tris > 0).sort((a, b) => b.tris - a.tris).slice(0, 6) });
    return { rows, stats: { calls: window.__STATS.calls, tris: window.__STATS.tris, scale: window.__STATS.renderScale } };
  });
  console.log(JSON.stringify(out));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
