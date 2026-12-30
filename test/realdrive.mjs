// One real completed run: distance, elapsed, average and top speed from the panel.
import puppeteer from 'puppeteer-core';
const URL0 = 'https://ahmed-hesham-eg.github.io/desert-haul/';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const p = await b.newPage();
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
await p.goto(URL0 + '?cb=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 60000 });
const go = await p.evaluate(() => { const r = document.getElementById('go').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.click(go.x, go.y);
await p.waitForFunction('window.__STATS && window.__STATS.started === true', { timeout: 20000 });
// the last 300 m of the route, driven: clean odometer, clean sim clock
await p.evaluate(() => { const t = window.__truck; t.pos.z = 1700; t.roadZ = 1700; t.distance = 1700; t.odometer = 0; t.speed = 25; if (t.dl) t.dl.v = 25; });
const gas = await p.evaluate(() => { const r = document.getElementById('gas').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.move(gas.x, gas.y); await p.mouse.down();
await p.waitForFunction('window.__ROUTE_DONE === true', { timeout: 90000 });
await p.mouse.up();
await new Promise((r) => setTimeout(r, 600));
const out = await p.evaluate(() => ({ panel: document.getElementById('doneStats').textContent, odometer: +(window.__truck.odometer || 0).toFixed(1), sim: +window.__simSeconds().toFixed(2) }));
await p.screenshot({ path: '/downloads/final-end.png' });
console.log(JSON.stringify(out, null, 1));
await b.close();
