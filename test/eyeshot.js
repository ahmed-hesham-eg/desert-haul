const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 2 });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto('http://127.0.0.1:8765/tools-eye.html', { waitUntil: 'load', timeout: 90000 });
  try { await p.waitForFunction('window.__DONE === true || window.__ERR', { timeout: 90000 }); } catch (e) {}
  const info = await p.evaluate(() => ({ bb: window.__BB, stripped: window.__STRIPPED, err: window.__ERR || null }));
  await sleep(300);
  await p.screenshot({ path: '/tmp/photo/scania-eyepoint.png' });
  console.log(JSON.stringify({ info, errs: errs.slice(0,3) }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
