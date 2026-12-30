const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(600);
  await p.keyboard.down('w');
  const g = await p.evaluate(() => { const r = document.getElementById('wheel').getBoundingClientRect();
    return { cx: r.left + r.width/2, cy: r.top + r.height/2, R: r.width/2 }; });
  const pt = (deg) => ({ x: g.cx + g.R*0.78*Math.cos(deg*Math.PI/180), y: g.cy + g.R*0.78*Math.sin(deg*Math.PI/180) });
  let q = pt(-90); await p.mouse.move(q.x, q.y); await p.mouse.down();
  for (let d = -80; d <= 180; d += 10) { q = pt(d); await p.mouse.move(q.x, q.y); await sleep(20); }
  await p.mouse.up();
  const out = { maxX: 0, contact: 0, kmh: 0, hits: 0 };
  for (let i = 0; i < 60; i++) {
    const s = await p.evaluate(() => ({ x: Math.abs(window.__STATS.x), c: window.__STATS.railContact, hits: window.__STATS.barrierHits, kmh: window.__STATS.speed*3.6 }));
    out.maxX = Math.max(out.maxX, s.x); if (s.c) out.contact++; out.kmh = +s.kmh.toFixed(1); out.hits = s.hits;
    await sleep(150);
  }
  await p.keyboard.up('w');
  const fin = await p.evaluate(() => ({ calls: window.__STATS.calls, tris: window.__STATS.tris, yaw: window.__STATS.yaw }));
  console.log(JSON.stringify({ maxX: +out.maxX.toFixed(2), contactFrames: out.contact, kmh: out.kmh, lastHits: out.hits, fin, errs: errs.slice(0,3) }));
  await p.screenshot({ path: '/tmp/photo/rail.png' });
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
