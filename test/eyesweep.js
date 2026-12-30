const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const cams = [[7.84,33.5,19.5,-16],[7.84,36.0,21.0,-18],[7.84,38.5,22.5,-21]];
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2 });
  await p.goto('http://127.0.0.1:8765/tools-eye.html', { waitUntil: 'load', timeout: 60000 });
  await p.waitForFunction('window.__READY === true', { timeout: 60000 });
  for (let i = 0; i < cams.length; i++) {
    await p.evaluate((c) => window.__shoot(c[0], c[1], c[2], c[3]), cams[i]);
    await sleep(250);
    await p.screenshot({ path: '/tmp/photo/eye' + i + '.png' });
  }
  console.log('OK');
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
