const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const URL = 'https://ahmed-hesham-eg.github.io/desert-haul/?cb=' + Date.now();
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--disable-dev-shm-usage', '--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = [];
  p.on('pageerror', (e) => logs.push('ERR ' + e.message));
  p.on('console', (m) => { const t = m.text(); if (/error|fail|blocked/i.test(t)) logs.push(t.slice(0, 160)); });
  await p.goto(URL, { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(2500);
  const boxes = await p.evaluate(() => {
    const out = {};
    const box = (sel) => { const e = document.querySelector(sel); if (!e) return null;
      const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
      return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height),
        display: cs.display, visibility: cs.visibility, opacity: cs.opacity, z: cs.zIndex, pointer: cs.pointerEvents }; };
    for (const s of ['#dhCam', '#dhSet', '#dhSnd', '#settingsBtn', '#panel', '#mute']) out[s] = box(s);
    out.build = (document.getElementById('ver') || {}).textContent || null;
    out.camMode = window.__STATS && window.__STATS.camMode;
    out.innerW = innerWidth; out.innerH = innerHeight;
    return out;
  });
  await p.screenshot({ path: '/tmp/photo/live-844.png' });
  // tap the camera button and see if the mode changes
  const before = await p.evaluate(() => window.__STATS.camMode);
  await p.evaluate(() => { const e = document.querySelector('#dhCam'); if (e) { const r = e.getBoundingClientRect(); e.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 })); } });
  await sleep(1200);
  const after = await p.evaluate(() => window.__STATS.camMode);
  await p.screenshot({ path: '/tmp/photo/live-844-cockpit.png' });
  // open settings
  await p.evaluate(() => { const e = document.querySelector('#dhSet'); if (e) e.click(); });
  await sleep(900);
  const panel = await p.evaluate(() => { const e = document.querySelector('#panel'); if (!e) return null;
    const r = e.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), on: e.classList.contains('on') }; });
  await p.screenshot({ path: '/tmp/photo/live-844-panel.png' });
  console.log(JSON.stringify({ boxes, camBefore: before, camAfter: after, panel, logs: logs.slice(0, 5) }, null, 1));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
