const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--window-size=880,400'] });
  const page = await browser.newPage();
  await page.setViewport({ width: 880, height: 400, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  const lines = []; page.on('console', m => { const t = m.text(); if (t.startsWith('[dbg]')) lines.push(t); });
  const errs = []; page.on('pageerror', e => errs.push(e.message));
  await page.goto('file:///workspace/truck-phase0/index.html?debug=1', { waitUntil: 'load', timeout: 90000 });
  await page.waitForFunction('window.__READY === true', { timeout: 90000 });
  await page.click('#go'); await sleep(600);
  await page.keyboard.down('ArrowUp'); await sleep(6000);
  await page.keyboard.down('ArrowRight'); await sleep(2500); await page.keyboard.up('ArrowRight');
  await page.keyboard.up('ArrowUp'); await sleep(1500);
  const bad = lines.filter(l => /NaN|Infinity|undefined/.test(l));
  // parse and check for absurd jumps between consecutive lines
  const nums = lines.map(l => (l.match(/-?\d+(\.\d+)?/g) || []).map(Number));
  let maxJump = { spd: 0, rpm: 0, wheel: 0, hinge: 0 };
  for (let i = 1; i < nums.length; i++) {
    const a = nums[i-1], b = nums[i];
    if (a.length >= 7 && b.length >= 7) {
      maxJump.spd = Math.max(maxJump.spd, Math.abs(b[0]-a[0]));
      maxJump.rpm = Math.max(maxJump.rpm, Math.abs(b[1]-a[1]));
      maxJump.wheel = Math.max(maxJump.wheel, Math.abs(b[4]-a[4]));
      maxJump.hinge = Math.max(maxJump.hinge, Math.abs(b[6]-a[6]));
    }
  }
  console.log(JSON.stringify({ count: lines.length, bad: bad.slice(0,3), maxJump, first: lines.slice(0,3), last: lines.slice(-3), errs: errs.slice(0,2) }, null, 1));
  await browser.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
