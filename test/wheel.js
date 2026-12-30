// Wheel rig check: does the 3D wheel turn flat in its own plane, and does the
// on-screen control show the same angle? Prints the numbers as it goes so a
// slow software-GL run still reports.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = process.env.OUT || '/tmp/photo/wheel';
const log = (...a) => { console.log(...a); };

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--disable-dev-shm-usage', '--allow-file-access-from-files', '--hide-scrollbars', '--window-size=560,250'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 560, height: 250, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const logs = [];
  page.on('console', (m) => { if (/WHEEL|Error|error/i.test(m.text())) logs.push(m.text()); });
  page.on('pageerror', (e) => logs.push('ERR ' + e.message));

  await page.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  log('ready', JSON.stringify(logs));
  await page.click('#go'); await sleep(400);
  await page.click('#settingsBtn'); await sleep(200);
  await page.click('#panel [data-cam="cockpit"]'); await sleep(300);
  await page.click('#settingsBtn'); await sleep(300);

  const read = () => page.evaluate(() => {
    const spin = window.__scene.getObjectByName('wheelSpin');
    const el = document.getElementById('wheelInner');
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    return {
      spin: spin ? +spin.rotation.z.toFixed(4) : null,
      onScreen: +Math.atan2(m.b, m.a).toFixed(4),
      steer: +window.__STATS.steer.toFixed(4),
      yaw: window.__STATS.yaw,
    };
  });

  const cdp = await page.target().createCDPSession();
  const box = await page.evaluate(() => {
    const b = document.querySelector('#wheel').getBoundingClientRect();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  });

  const CLIP = { x: 180, y: 120, width: 380, height: 130 };
  async function shot(tag) {
    await page.screenshot({ path: `${OUT}/${tag}.png`, clip: CLIP });
  }

  async function dragTo(dx, tag, snap) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y, id: 1 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: box.x + dx, y: box.y, id: 1 }] });
    await sleep(300);
    const r = await read();
    if (snap) await shot(tag);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(250);
    log(tag, JSON.stringify(r));
    return r;
  }

  const out = {};
  out.rest = await read();
  await shot('00-rest');
  log('rest', JSON.stringify(out.rest));

  out.q90 = await dragTo(120, '01-q90', true);
  out.q180 = await dragTo(240, '02-q180', true);
  out.m90 = await dragTo(-120, '03-m90', true);

  await page.keyboard.down('ArrowRight'); await sleep(800);
  out.keyRight = await read();
  await page.keyboard.up('ArrowRight'); await sleep(600);
  out.keyReleased = await read();
  log('keyRight', JSON.stringify(out.keyRight));
  log('keyReleased', JSON.stringify(out.keyReleased));
  await shot('04-key');

  const stats = await page.evaluate(() => ({ calls: window.__STATS.calls, tris: window.__STATS.tris, err: window.__STATS.errors }));
  log('SUMMARY', JSON.stringify({ out, stats, logs }));
  await browser.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
