const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars','--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  const out = {};
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await p.goto('https://ahmed-hesham-eg.github.io/desert-haul/?cb=' + Date.now(), { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  out.stampOnPage = await p.evaluate(() => (document.getElementById('stampTag')||{}).textContent || '(none)');
  out.sw = await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); const k = await caches.keys();
    return { registered: !!r, active: r && r.active ? r.active.state : null, caches: k }; });
  await p.click('#go'); await sleep(1500);
  await p.evaluate(() => document.getElementById('dhSet').click()); await sleep(700);
  out.panel844 = await p.evaluate(() => { const panel = document.getElementById('panel'), pr = panel.getBoundingClientRect();
    const rows = {}; for (const lab of ['Camera','Steering']) { const row = [...panel.querySelectorAll('.prow')].find(r => (r.querySelector('span')||{}).textContent === lab);
      rows[lab] = [...row.querySelectorAll('button')].map(x => { const q = x.getBoundingClientRect(); return { t: x.textContent, h: Math.round(q.height), inside: q.right <= pr.right + 0.5 && q.left >= pr.left - 0.5 }; }); }
    const el = [...panel.querySelectorAll('.credit')].find(e => /zairiq/.test(e.textContent)); const q = el.getBoundingClientRect();
    return { panel: { w: Math.round(pr.width), h: Math.round(pr.height) }, rows, credit: { w: Math.round(q.width), h: Math.round(q.height), font: getComputedStyle(el).fontSize } }; });
  await p.screenshot({ path: '/tmp/photo/live2-panel-844.png' });
  await p.evaluate(() => document.getElementById('dhSet').click()); await sleep(400);
  // 390 px wide: measure the credit and the panel rows
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(1800);
  await p.evaluate(() => { const pn = document.getElementById('panel'); if (!pn.classList.contains('on')) document.getElementById('dhSet').click(); });
  await sleep(700);
  out.panel390 = await p.evaluate(() => { const panel = document.getElementById('panel'), pr = panel.getBoundingClientRect();
    const rows = {}; for (const lab of ['Camera','Steering']) { const row = [...panel.querySelectorAll('.prow')].find(r => (r.querySelector('span')||{}).textContent === lab);
      rows[lab] = [...row.querySelectorAll('button')].map(x => { const q = x.getBoundingClientRect(); return { t: x.textContent, h: Math.round(q.height), inside: q.right <= pr.right + 0.5 }; }); }
    const el = [...panel.querySelectorAll('.credit')].find(e => /zairiq/.test(e.textContent)); const q = el.getBoundingClientRect();
    return { panel: { w: Math.round(pr.width), h: Math.round(pr.height), left: Math.round(pr.left), right: Math.round(pr.right) }, rows,
      credit: { w: Math.round(q.width), h: Math.round(q.height) }, rotateOverlay: getComputedStyle(document.getElementById('rotate')).display }; });
  await p.screenshot({ path: '/tmp/photo/live2-panel-390.png' });
  // cockpit on the live build at 1600x720
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await sleep(1500);
  for (let i = 0; i < 10; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.evaluate(() => document.getElementById('dhCam').click()); await sleep(1100); }
  await p.evaluate(() => { const pn = document.getElementById('panel'); if (pn.classList.contains('on')) document.getElementById('dhSet').click(); });
  await sleep(600);
  out.camMode = await p.evaluate(() => (window.__STATS||{}).camMode);
  await p.screenshot({ path: '/tmp/photo/live2-cockpit.png' });
  out.audio = await p.evaluate(async () => {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(); const out = {};
    for (const n of ['engine','tyre','air']) { const buf = await fetch('./assets/' + n + '.ogg').then(r => r.arrayBuffer());
      try { const d = await ctx.decodeAudioData(buf); out[n] = { dur: +d.duration.toFixed(2), ch: d.numberOfChannels, sr: d.sampleRate }; } catch (e) { out[n] = 'FAIL ' + String(e).slice(0,60); } }
    const r = await fetch('./assets/idle.ogg'); out.idle = r.ok ? 'PRESENT' : 'absent ' + r.status;
    out.ctxState = ctx.state; return out; });
  out.errors = await p.evaluate(() => (window.__STATS || {}).errors || []);
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
