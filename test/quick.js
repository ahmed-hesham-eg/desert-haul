const puppeteer = require('puppeteer-core');
const OUT = process.env.OUT || '/tmp/shots';
(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--disable-setuid-sandbox','--use-gl=angle','--use-angle=swiftshader',
           '--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files',
           '--hide-scrollbars','--window-size=880,400'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const logs = [];
  page.on('console', m => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
  page.on('requestfailed', r => logs.push('[reqfail] ' + r.url().split('/').pop() + ' ' + (r.failure()||{}).errorText));
  const t0 = Date.now();
  await page.goto(process.env.URL || 'file:///workspace/truck-phase0/index.html', { waitUntil: 'domcontentloaded', timeout: 30000 });
  let ready = false;
  try { await page.waitForFunction('window.__READY === true', { timeout: 45000 }); ready = true; } catch(e) { logs.push('[timeout] not ready'); }
  const loadMs = Date.now() - t0;
  const loadingText = await page.evaluate(() => document.getElementById('pct').textContent + ' | err: ' + document.getElementById('err').textContent);
  await new Promise(r => setTimeout(r, 600));
  await page.screenshot({ path: OUT + '/01-start.png' });
  await page.click('#go').catch(e => logs.push('[click] ' + e.message));
  await new Promise(r => setTimeout(r, 1500));
  await page.screenshot({ path: OUT + '/02-idle.png' });
  await page.keyboard.down('ArrowUp');
  await new Promise(r => setTimeout(r, 6000));
  await page.screenshot({ path: OUT + '/03-driving.png' });
  const s1 = await page.evaluate(() => window.__STATS);
  await page.keyboard.down('ArrowLeft');
  await new Promise(r => setTimeout(r, 2000));
  await page.screenshot({ path: OUT + '/04-turn.png' });
  await page.keyboard.up('ArrowLeft'); await page.keyboard.up('ArrowUp');
  const s2 = await page.evaluate(() => window.__STATS);
  console.log(JSON.stringify({ ready, loadMs, loadingText, s1, s2, logs }, null, 1));
  await browser.close();
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
