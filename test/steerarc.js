const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(800);
  const g = await page.evaluate(() => {
    const r = document.getElementById('wheel').getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, R: r.width / 2, w: Math.round(r.width) };
  });
  const pt = (deg, frac) => ({ x: g.cx + g.R * frac * Math.cos(deg * Math.PI / 180),
                               y: g.cy + g.R * frac * Math.sin(deg * Math.PI / 180) });
  async function sweep(name, fromDeg, toDeg, frac) {
    await page.evaluate(() => { window.__steerLog = []; });
    const steps = 12;
    let p = pt(fromDeg, frac); await page.mouse.move(p.x, p.y); await page.mouse.down();
    const seq = [];
    for (let i = 1; i <= steps; i++) {
      const d = fromDeg + (toDeg - fromDeg) * i / steps;
      p = pt(d, frac); await page.mouse.move(p.x, p.y); await sleep(16);
      const l = await page.evaluate(() => window.__steerLog[window.__steerLog.length - 1] || null);
      if (l) seq.push(l);
    }
    await page.mouse.up(); await sleep(120);
    const st = await page.evaluate(() => ({ wheel: window.__STATS.wheelDeg, road: window.__STATS.roadDeg }));
    return { name, arc: Math.abs(toDeg - fromDeg), first: seq[0], last: seq[seq.length - 1], after: st };
  }
  const out = [];
  out.push(await sweep('quarter right (up -> right)', -90, 0, 0.78));
  out.push(await sweep('quarter left  (up -> left)', -90, -180, 0.78));
  out.push(await sweep('across bottom (right -> left)', 0, 180, 0.78));
  out.push(await sweep('across the -180 seam (170 -> 190)', 170, 190, 0.78));
  // hub guard: touch at the centre, then move out
  await page.evaluate(() => { window.__steerLog = []; });
  const c = pt(0, 0.02); await page.mouse.move(c.x, c.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) { const q = pt(i * 20, 0.02); await page.mouse.move(q.x, q.y); await sleep(16); }
  await page.mouse.up(); await sleep(100);
  const hub = await page.evaluate(() => ({ wheel: window.__STATS.wheelDeg, road: window.__STATS.roadDeg, logLen: (window.__steerLog||[]).length }));
  out.push({ name: 'hub dead zone (touch at centre)', hub });
  console.log('ARC ' + JSON.stringify(out, null, 1));
  await page.screenshot({ path: '/tmp/photo/wheel-turn.png', clip: { x: 0, y: 190, width: 380, height: 200 } });
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
