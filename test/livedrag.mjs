// The wheel must still steer after a reload with Tilt refused. Live origin, input live.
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
const boot = async (tag) => {
  await p.goto(`${URL0}?cb=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  const go = await p.evaluate(() => { const r = document.getElementById('go').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.click(go.x, go.y);
  await p.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });
  return p.evaluate(() => ({ started: window.__STATS.started, mode: window.__STATS.ctrlMode, stored: localStorage.getItem('dh.ctrl') }));
};
const drag = async () => {
  const r = await p.evaluate(() => { const e = document.getElementById('wheel').getBoundingClientRect(); return { cx: e.left + e.width / 2, cy: e.top + e.height / 2, R: e.width / 2 }; });
  const before = await p.evaluate(() => window.__STATS.wheelDeg);
  await p.mouse.move(r.cx, r.cy - r.R * 0.8); await p.mouse.down();
  for (let i = 1; i <= 20; i++) { const a = -90 + i * 6; await p.mouse.move(r.cx + Math.cos(a * Math.PI / 180) * r.R * 0.8, r.cy + Math.sin(a * Math.PI / 180) * r.R * 0.8); await new Promise((x) => setTimeout(x, 25)); }
  const after = await p.evaluate(() => ({ wheelDeg: window.__STATS.wheelDeg, roadDeg: window.__STATS.roadDeg }));
  await p.mouse.up();
  return { before, after };
};
const first = await boot('first');
const drag1 = await drag();
const second = await boot('reload');
const drag2 = await drag();
console.log(JSON.stringify({ url: URL0, first, drag1, reloaded: second, drag2, errs: errs.slice(0, 3) }, null, 1));
await b.close();
