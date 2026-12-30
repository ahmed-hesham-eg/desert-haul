// Live: idle rpm on the strip, the end screen behind an opaque panel, and the cockpit wheel turned.
import puppeteer from 'puppeteer-core';
const URL0 = 'https://ahmed-hesham-eg.github.io/desert-haul/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await b.createBrowserContext();
const p = await ctx.newPage();
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const boot = async () => {
  await p.goto(URL0 + '?cb=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 60000 });
  await p.waitForFunction('window.__READY === true', { timeout: 60000 });
  const go = await p.evaluate(() => { const r = document.getElementById('go').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.click(go.x, go.y);
  await p.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });
};
await boot();
// 1. idle rpm over 3 s
const rpms = [];
for (let i = 0; i < 12; i++) { rpms.push(await p.evaluate(() => (document.getElementById('dhStripRpm') || {}).textContent)); await new Promise((r) => setTimeout(r, 250)); }
// 2. end screen
await p.evaluate(() => { const t = window.__truck; t.pos.z = 1999.4; t.odometer = Math.round(window.__simSeconds() * 18); });
await p.waitForFunction('window.__ROUTE_DONE === true', { timeout: 20000 });
await new Promise((r) => setTimeout(r, 700));
const end = await p.evaluate(() => ({ panel: document.getElementById('doneStats').textContent, bg: getComputedStyle(document.getElementById('done')).backgroundColor }));
await p.screenshot({ path: '/downloads/final-end.png' });
console.log(JSON.stringify({ idle: { samples: rpms, unique: [...new Set(rpms)] }, end }, null, 1));
await b.close();
