const puppeteer = require('puppeteer-core');
const fs = require('fs');
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  const b64 = await page.evaluate(() => window.__renderSound(12));
  const buf = Buffer.from(b64, 'base64');
  fs.writeFileSync('/tmp/photo/engine.wav', buf);
  console.log(JSON.stringify({ bytes: buf.length, errs: errs.slice(0, 3) }));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
