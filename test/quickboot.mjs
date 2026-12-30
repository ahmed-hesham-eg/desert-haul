import puppeteer from 'puppeteer-core';
const URL0 = process.argv[2] || 'https://ahmed-hesham-eg.github.io/desert-haul/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const p = await b.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 120)); });
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1 });
const t0 = Date.now();
await p.goto(URL0 + '?cb=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 45000 });
let state = null;
for (let i = 0; i < 40; i++) {
  state = await p.evaluate(() => ({ ready: window.__READY === true, stage: window.__BOOT && window.__BOOT.stage, err: window.__BOOT && window.__BOOT.err, pct: (document.getElementById('pct') || {}).textContent }));
  if (state.ready || state.stage === 'failed' || state.stage === 'stalled') break;
  await new Promise((r) => setTimeout(r, 500));
}
console.log(JSON.stringify({ ms: Date.now() - t0, state, errs: errs.slice(0, 4) }, null, 1));
await b.close();
