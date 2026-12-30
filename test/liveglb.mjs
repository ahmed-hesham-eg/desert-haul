// On the live origin: how many requests does scania-v8.glb make, and how many bytes does each
// one actually transfer? (Pages serves with real cache headers, so this is the honest number.)
import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const ctx = await b.createBrowserContext();
const p = await ctx.newPage();
const reqs = [];
p.on('request', (r) => reqs.push(r.url().split('/').pop()));
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1 });
await p.goto(`https://ahmed-hesham-eg.github.io/desert-haul/?cb=${Date.now()}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 90000 });
const res = await p.evaluate(() => performance.getEntriesByType('resource')
  .filter((r) => /\.glb/.test(r.name))
  .map((r) => ({ f: r.name.split('/').pop(), transfer: r.transferSize, encoded: r.encodedBodySize, decoded: r.decodedBodySize, start: Math.round(r.startTime) })));
const total = await p.evaluate(() => performance.getEntriesByType('resource').reduce((a, r) => a + (r.transferSize || 0), 0));
console.log(JSON.stringify({ requests: reqs.filter((u) => u.includes('.glb')), entries: res, pageTransferTotal: total }, null, 1));
await b.close();
