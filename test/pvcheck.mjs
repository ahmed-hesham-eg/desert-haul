import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox','--disable-dev-shm-usage','--enable-unsafe-swiftshader','--use-gl=angle','--use-angle=swiftshader'] });
const ctx = await b.createBrowserContext();
const p = await ctx.newPage();
await p.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const t0 = Date.now();
const errs = []; p.on('pageerror', e => errs.push(e.message));
const failed = []; p.on('requestfailed', r => failed.push(r.url().slice(-40) + ' ' + r.failure()?.errorText));
await p.goto('https://ahmed-hesham-eg.github.io/desert-haul-preview/', { waitUntil: 'domcontentloaded', timeout: 60000 });
let stage = null;
for (let i = 0; i < 160; i++) { stage = await p.evaluate(() => (window.__BOOT && window.__BOOT.stage) || null).catch(()=>null); if (stage === 'ready' || stage === 'failed' || stage === 'stalled') break; await new Promise(r => setTimeout(r, 250)); }
const readyMs = Date.now() - t0;
const info = await p.evaluate(() => ({ stamp: (document.getElementById('ver')||{}).textContent || '', calls: (window.__STATS||{}).calls, tris: (window.__STATS||{}).tris }));
await p.screenshot({ path: '/tmp/shots/preview.png' });
console.log(JSON.stringify({ url: 'https://ahmed-hesham-eg.github.io/desert-haul-preview/', stage, readyMs, ...info, errs: errs.slice(0,3), failed: failed.slice(0,3) }));
await b.close();
