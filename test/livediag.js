const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = [], fails = [];
  page.on('pageerror', e => logs.push('ERR ' + e.message));
  page.on('console', m => logs.push(m.type() + ': ' + m.text().slice(0, 200)));
  page.on('requestfailed', r => fails.push(r.url().slice(-60) + ' ' + (r.failure() && r.failure().errorText)));
  page.on('response', r => { if (r.status() >= 400) fails.push(r.status() + ' ' + r.url().slice(-60)); });
  await page.goto('https://ahmed-hesham-eg.github.io/desert-haul/', { waitUntil: 'load', timeout: 60000 }).catch(e => logs.push('GOTO ' + e.message));
  for (let i = 0; i < 12; i++) { await sleep(5000); const r = await page.evaluate(() => !!window.__READY); if (r) { logs.push('READY after ~' + ((i+1)*5) + 's'); break; } }
  console.log(JSON.stringify({ ready: await page.evaluate(() => !!window.__READY), logs: logs.slice(0, 12), fails: fails.slice(0, 10) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
