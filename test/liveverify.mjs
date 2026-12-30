// Verify the LIVE origin, not the branch: cold load to ready, texFailed, then the Tilt guard.
//   node test/liveverify.mjs [url]
import puppeteer from 'puppeteer-core';
const URL0 = process.argv[2] || 'https://ahmed-hesham-eg.github.io/desert-haul/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await b.createBrowserContext();
const p = await ctx.newPage();
await p.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
const errs = [];
p.on('pageerror', (e) => errs.push(e.message));
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
const t0 = Date.now();
await p.goto(`${URL0}?cb=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 90000 });
const coldMs = Date.now() - t0;
const boot = await p.evaluate(() => ({ stage: window.__BOOT.stage, texFailed: window.__BOOT.texFailed === undefined ? 'FIELD MISSING' : window.__BOOT.texFailed, hasKey: 'texFailed' in window.__BOOT }));
const go = await p.evaluate(() => { const r = document.getElementById('go').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.click(go.x, go.y);
await p.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });
const before = await p.evaluate(() => window.__STATS.ctrlMode);
await p.evaluate(() => { document.getElementById('settingsBtn').click(); });
await new Promise((r) => setTimeout(r, 300));
await p.evaluate(() => { const el = document.querySelector('#ctrlMode button[data-mode="tilt"]'); if (el) el.click(); });
await new Promise((r) => setTimeout(r, 400));
const after = await p.evaluate(() => ({ mode: window.__STATS.ctrlMode, stored: localStorage.getItem('dh.ctrl'),
  marked: [...document.querySelectorAll('#ctrlMode button')].filter((x) => x.classList.contains('on')).map((x) => x.dataset.mode),
  note: (document.getElementById('tiltNote') || {}).textContent || null }));
await p.goto(`${URL0}?cb=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 90000 });
const reloaded = await p.evaluate(() => ({ mode: window.__STATS.ctrlMode, stored: localStorage.getItem('dh.ctrl') }));
const rect = await p.evaluate(() => { const r = document.getElementById('wheel').getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, R: r.width / 2 }; });
await p.mouse.move(rect.cx, rect.cy - rect.R * 0.8); await p.mouse.down();
for (let i = 1; i <= 20; i++) { const a = -90 + i * 6; await p.mouse.move(rect.cx + Math.cos(a * Math.PI / 180) * rect.R * 0.8, rect.cy + Math.sin(a * Math.PI / 180) * rect.R * 0.8); await new Promise((r) => setTimeout(r, 25)); }
const steered = await p.evaluate(() => window.__STATS.wheelDeg);
await p.mouse.up();
console.log(JSON.stringify({ url: URL0, coldMs, boot, tilt: { before, after, reloaded, wheelDegAfterDrag: steered }, errs: errs.slice(0, 3) }, null, 1));
await b.close();
