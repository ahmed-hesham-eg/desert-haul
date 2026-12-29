const puppeteer = require('puppeteer-core');

const W = Number(process.env.W || 880);
const H = Number(process.env.H || 400);
const OUT = process.env.OUT || '/tmp/shots';
const URL = process.env.URL || 'http://127.0.0.1:8080/';
const MOBILE = process.env.DESKTOP ? false : true;

(async () => {
  const fs = require('fs');
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome',
    headless: 'new',
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--use-gl=angle',
      '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage', '--window-size=' + W + ',' + H,
      '--allow-file-access-from-files', '--no-proxy-server', "--proxy-bypass-list=*", '--disable-web-security'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 2, isMobile: MOBILE, hasTouch: MOBILE });

  const logs = [];
  page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
  page.on('pageerror', (e) => logs.push('[pageerror] ' + e.message));
  page.on('requestfailed', (r) => logs.push('[requestfailed] ' + r.url() + ' ' + (r.failure() || {}).errorText));

  const t0 = Date.now();
  await page.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
  let ready = false;
  try {
    await page.waitForFunction('window.__READY === true', { timeout: 90000 });
    ready = true;
  } catch (e) { logs.push('[timeout] __READY never became true'); }
  const loadMs = Date.now() - t0;

  await new Promise((r) => setTimeout(r, 1200));
  await page.screenshot({ path: OUT + '/01-start.png' });

  const sizeInfo = await page.evaluate(() => ({
    dpr: window.devicePixelRatio,
    inner: [window.innerWidth, window.innerHeight],
  }));

  // transfer size of the whole page
  const perf = await page.evaluate(() => {
    const e = performance.getEntriesByType('resource').map((r) => ({
      name: r.name.split('/').pop(), bytes: r.transferSize, dec: r.decodedBodySize, dur: Math.round(r.duration),
    }));
    return e;
  });

  // tap to drive
  await page.click('#go').catch(() => {});
  await new Promise((r) => setTimeout(r, 800));
  await page.screenshot({ path: OUT + '/02-idle.png' });

  // drive with keyboard
  await page.keyboard.down('ArrowUp');
  await new Promise((r) => setTimeout(r, 5000));
  await page.screenshot({ path: OUT + '/03-driving.png' });
  const stats1 = await page.evaluate(() => window.__STATS);
  await page.keyboard.down('ArrowLeft');
  await new Promise((r) => setTimeout(r, 1500));
  await page.screenshot({ path: OUT + '/04-turning.png' });
  await page.keyboard.up('ArrowLeft');
  await page.keyboard.up('ArrowUp');
  await new Promise((r) => setTimeout(r, 3000));
  await page.screenshot({ path: OUT + '/05-coast.png' });
  const stats2 = await page.evaluate(() => window.__STATS);

  // touch test on the gas pad
  const box = await page.evaluate(() => {
    const g = document.querySelector('#gas').getBoundingClientRect();
    return { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  });
  const cdp = await page.target().createCDPSession();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y, id: 1 }] });
  await new Promise((r) => setTimeout(r, 2500));
  const touchStats = await page.evaluate(() => window.__STATS);
  await page.screenshot({ path: OUT + '/06-touch.png' });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  // brake test
  const bb = await page.evaluate(() => {
    const g = document.querySelector('#brake').getBoundingClientRect();
    return { x: g.x + g.width / 2, y: g.y + g.height / 2 };
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: bb.x, y: bb.y, id: 2 }] });
  await new Promise((r) => setTimeout(r, 3000));
  const brakeStats = await page.evaluate(() => window.__STATS);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });

  const totalBytes = perf.reduce((a, b) => a + (b.bytes || 0), 0);
  console.log(JSON.stringify({
    ready, loadMs, sizeInfo, totalBytes,
    resources: perf.sort((a, b) => (b.bytes || 0) - (a.bytes || 0)),
    stats1, stats2, touchStats, brakeStats,
    logs,
  }, null, 1));
  await browser.close();
})().catch((e) => { console.error('TEST FAILED', e); process.exit(1); });
