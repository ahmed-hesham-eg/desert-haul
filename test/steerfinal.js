const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 800, height: 360, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(900);
  const out = await p.evaluate(() => {
    const el = document.querySelector('#wheel'); const r = el.getBoundingClientRect();
    const cx = r.left + r.width/2, cy = r.top + r.height/2, rw = r.width/2, R = rw*0.75;
    const fire = (t,x,y,id) => el.dispatchEvent(new PointerEvent(t, { pointerId:id, clientX:x, clientY:y, bubbles:true, cancelable:true, pointerType:'touch', isPrimary:true }));
    const inp = window.__input; const th0 = -Math.PI/2;
    const settle = (n) => { for (let i = 0; i < (n||600); i++) inp.update(1/60, 0); };
    const deg = (v) => +(v*180/Math.PI).toFixed(2);
    const out = { rim: { w: r.width, rw: +rw.toFixed(1), R: +R.toFixed(1), degPerPx: +(180/Math.PI/R).toFixed(3) }, cases: [] };
    // A. small-input sweep, one case per step size, wheel reset to 0 before each
    for (const stepPx of [1, 2, 3, 4, 8, 16]) {
      settle();
      window.__steerLog = [];
      fire('pointerdown', cx + R*Math.cos(th0), cy + R*Math.sin(th0), 60 + stepPx);
      const dth = stepPx / R;
      for (let i = 1; i <= 10; i++) { const a = th0 + dth*i; fire('pointermove', cx + R*Math.cos(a), cy + R*Math.sin(a), 60 + stepPx); }
      fire('pointerup', cx, cy, 60 + stepPx);
      const L = window.__steerLog.slice();
      out.cases.push({ stepPx, startWheel: 0,
        firstEventTarget: L.length ? L[0].target : null,
        thirdEventTarget: L.length > 2 ? L[2].target : null,
        lastTarget: L.length ? L[L.length-1].target : null,
        targetAfter1px: L.length ? L[0].target : null });
    }
    // B. jitter: a resting thumb wobbling +-1.5 px for 40 events
    settle(); window.__steerLog = [];
    fire('pointerdown', cx + R*Math.cos(th0), cy + R*Math.sin(th0), 900);
    for (let i = 1; i <= 40; i++) { const off = (i % 2 ? 1.5 : -1.5); const a = th0 + off/R;
      fire('pointermove', cx + R*Math.cos(a), cy + R*Math.sin(a), 900); }
    fire('pointerup', cx, cy, 900);
    const J = window.__steerLog.slice();
    out.jitter = { events: J.length, targets: J.map(x => x.target), maxAbsTarget: Math.max(...J.map(x => Math.abs(x.target))) };
    // C. full lock ramp at 60 Hz
    settle(); window.__steerLog = [];
    fire('pointerdown', cx + R*Math.cos(th0), cy + R*Math.sin(th0), 901);
    for (let i = 1; i <= 24; i++) fire('pointermove', cx + R*Math.cos(th0 + 0.5*i), cy + R*Math.sin(th0 + 0.5*i), 901);
    const ramp = [];
    for (let i = 0; i < 80; i++) { inp.update(1/60, 0); ramp.push(deg(inp.steerAngle)); }
    fire('pointerup', cx, cy, 901);
    out.ramp = { head: ramp.slice(0, 12), reachFrame: ramp.findIndex(v => Math.abs(v) >= 449.9), reachMs: +(ramp.findIndex(v => Math.abs(v) >= 449.9)/60*1000).toFixed(0) };
    // D. springback after release, from full lock
    const back = [];
    for (let i = 0; i < 240; i++) { inp.update(1/60, 0); back.push(deg(inp.steerAngle)); }
    const below = (t) => back.findIndex(v => Math.abs(v) < t);
    out.springback = { head: back.slice(0, 12), framesTo100: below(100), framesTo10: below(10), framesTo1: below(1),
                       msTo10: +(below(10)/60*1000).toFixed(0), degPerFrameFirst: +(back[0] - 450).toFixed(1) };
    return out;
  });
  console.log(JSON.stringify(out));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
