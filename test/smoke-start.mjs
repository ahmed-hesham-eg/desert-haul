// smoke-start.mjs - the start button must start the game on a COLD load, and the assertion must
// not be fooled by a CSS transition.
//
// Two lessons are baked into this file:
//  1. The tap must be QUEUED, not lost. A programmatic click on #go right after first paint must
//     end with #start display none and the HUD visible, or the build fails.
//  2. NEVER read a computed value during a transition. getComputedStyle returns the ANIMATED
//     value, and in a browser with no compositor the transition never advances, so the read is
//     of an animation that never started. #hud carries `transition: opacity .6s`, so this forces
//     `transition: none` before it reads opacity. That false negative cost us an hour.
import puppeteer from '/workspace/tp-fresh/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
const URL = process.argv[2] || 'http://localhost:8139/index.html';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'] });
const p = await b.newPage(); await p.setViewport({ width: 1598, height: 719, deviceScaleFactor: 1 });
const errs = []; p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
await p.goto(URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
await p.waitForFunction('window.__READY === true', { timeout: 90000 });
const go = await p.evaluate(() => { const r = document.getElementById('go').getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
await p.mouse.click(go.x, go.y);
await new Promise((r) => setTimeout(r, 1200));
const R = await p.evaluate(() => {
  const h = document.getElementById('hud'), s = document.getElementById('start');
  h.style.transition = 'none';                       // read the DESTINATION, not the animation
  const out = { startDisp: getComputedStyle(s).display, hudOpacity: getComputedStyle(h).opacity,
                hudClass: h.className, startErr: window.__BOOT.startErr || null };
  h.style.transition = '';
  return out;
});
await b.close();
const pass = R.startDisp === 'none' && R.hudOpacity === '1';
console.log('SMOKE start: #start display ' + R.startDisp + ', #hud opacity ' + R.hudOpacity
  + ' (class "' + R.hudClass + '")' + (R.startErr ? ', startErr ' + R.startErr : ''));
if (errs.length) console.log('SMOKE page errors: ' + errs.slice(0, 3).join(' | '));
if (!pass) { console.log('BUILD FAIL: a programmatic click on #go did not start the game'); process.exit(1); }
console.log('SMOKE start PASS');
