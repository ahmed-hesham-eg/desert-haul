const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 800, height: 360, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1000);
  const out = await p.evaluate(() => {
    const el = document.querySelector('#wheel'); const r = el.getBoundingClientRect();
    const cx = r.left + r.width/2, cy = r.top + r.height/2, R = r.width/2*0.75;
    const fire = (t,x,y,id) => el.dispatchEvent(new PointerEvent(t, { pointerId:id, clientX:x, clientY:y, bubbles:true, cancelable:true, pointerType:'touch', isPrimary:true }));
    const inp = window.__input;
    // flick: one big move to full lock in a single event, then step the sim at 60 Hz
    const th0 = -Math.PI/2;
    const settle = () => { for (let i = 0; i < 400; i++) inp.update(1/60, 0); };
    settle();
    fire('pointerdown', cx + R*Math.cos(th0), cy + R*Math.sin(th0), 42);
    for (let i = 1; i <= 24; i++) fire('pointermove', cx + R*Math.cos(th0 + 0.5*i), cy + R*Math.sin(th0 + 0.5*i), 42);  // 12 rad of arc = 688 deg
    const curve = [];
    for (let i = 0; i < 90; i++) { inp.update(1/60, 0); curve.push(+(inp.steerAngle*180/Math.PI).toFixed(1)); }
    fire('pointerup', cx, cy, 42);
    const reach = curve.findIndex(v => Math.abs(v) >= 449.9);
    // small-input table: 10 events of N px, reading the target each event
    const small = [];
    for (const stepPx of [1,2,4,8,16]) {
      window.__steerLog = [];
      fire('pointerdown', cx + R*Math.cos(th0), cy + R*Math.sin(th0), 77);
      const dth = stepPx / R;
      for (let i = 1; i <= 10; i++) { const a = th0 + dth*i; fire('pointermove', cx + R*Math.cos(a), cy + R*Math.sin(a), 77); }
      fire('pointerup', cx, cy, 77);
      const L = window.__steerLog.slice();
      small.push({ stepPx, firstTarget: L.length ? L[0].target : null, lastTarget: L.length ? L[L.length-1].target : null,
                   perEventTarget: L.slice(0,3).map(x => x.target), totalTarget: L.length ? +(L[L.length-1].target - 0).toFixed(1) : null });
      for (let i = 0; i < 500; i++) inp.update(1/60, 0);   // settle back toward centre between cases
    }
    return { curveHead: curve.slice(0, 14), reachFrame: reach, reachMs: reach >= 0 ? +(reach/60*1000).toFixed(0) : null,
             maxAt60: curve[Math.min(6, curve.length-1)], small };
  });
  console.log(JSON.stringify(out));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
