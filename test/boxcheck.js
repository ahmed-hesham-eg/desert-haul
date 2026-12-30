const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const FILE = 'file:///workspace/truck-phase0/index.html';

const boxes = () => ({
  mission: (() => { const e = document.querySelector('#dhMission'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })(),
  steer: (() => { const e = document.querySelector('#ctl'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })(),
  cam: (() => { const e = document.querySelector('#dhCam'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })(),
  panel: (() => { const e = document.querySelector('#panel'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })(),
  stamp: (() => { const e = document.querySelector('#stampTag'); if (!e) return null; const r = e.getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; })(),
  vw: innerWidth, vh: innerHeight
});

(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--disable-dev-shm-usage', '--allow-file-access-from-files', '--hide-scrollbars'] });
  const out = {};
  for (const [w, h, tag] of [[1568, 720, 'big'], [844, 390, 'phone']]) {
    const p = await b.newPage();
    await p.setViewport({ width: w, height: h, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
    await p.goto(FILE, { waitUntil: 'load', timeout: 120000 });
    await p.waitForFunction('window.__READY === true', { timeout: 120000 });
    await p.click('#go'); await sleep(2000);
    out[tag] = await p.evaluate(boxes);
    if (tag === 'big') {
      // max lock: hold the left arrow until the wheel is at the stop
      await p.keyboard.down('a'); await sleep(2500); await p.keyboard.up('a');
      await sleep(400);
      out.lock = await p.evaluate(() => ({ wheelDeg: window.__STATS.wheelDeg, roadDeg: window.__STATS.roadDeg }));
      await p.screenshot({ path: '/tmp/photo/lock.png' });
    }
    await p.close();
  }
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
