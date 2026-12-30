const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 800, height: 360, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  const out = await p.evaluate(async () => {
    const el = document.querySelector('#wheel');
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, R = r.width / 2 * 0.75;
    const res = { rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], R: +R.toFixed(1), cases: [] };
    const fire = (type, x, y, id) => el.dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true }));
    const runCase = async (stepPx, nSteps, id) => {
      window.__steerLog = [];
      const th0 = -Math.PI / 2;                       // start at the top of the rim
      fire('pointerdown', cx + R * Math.cos(th0), cy + R * Math.sin(th0), id);
      const dth = stepPx / R;
      for (let i = 1; i <= nSteps; i++) {
        const a = th0 + dth * i;
        fire('pointermove', cx + R * Math.cos(a), cy + R * Math.sin(a), id);
        await new Promise(r2 => setTimeout(r2, 16));
      }
      fire('pointerup', cx + R * Math.cos(th0 + dth * nSteps), cy + R * Math.sin(th0 + dth * nSteps), id);
      await new Promise(r2 => setTimeout(r2, 60));
      const log = window.__steerLog.slice();
      const wheel = log.map(x => x.wheel);
      let maxStep = 0;
      for (let i = 1; i < wheel.length; i++) maxStep = Math.max(maxStep, Math.abs(wheel[i] - wheel[i - 1]));
      return { stepPx, events: log.length, firstWheelDeg: wheel.length ? wheel[0] : null,
               lastWheelDeg: wheel.length ? wheel[wheel.length - 1] : null,
               totalDeg: wheel.length ? +(wheel[wheel.length - 1] - 0).toFixed(2) : 0,
               maxEventDeg: +maxStep.toFixed(2), sample: log.slice(0, 4) };
    };
    let id = 100;
    for (const [stepPx, n] of [[1, 10], [2, 10], [4, 10], [8, 8], [16, 6], [40, 5]]) res.cases.push(await runCase(stepPx, n, id++));
    // rate: fast sweep to full lock, sample the wheel every 16 ms for 1.2 s
    window.__steerLog = [];
    const th0 = -Math.PI / 2;
    fire('pointerdown', cx + R * Math.cos(th0), cy + R * Math.sin(th0), 500);
    const t0 = performance.now(); const samples = [];
    for (let i = 1; i <= 72; i++) {
      const a = th0 + (i * 0.14);
      fire('pointermove', cx + R * Math.cos(a), cy + R * Math.sin(a), 500);
      samples.push([Math.round(performance.now() - t0), +(parseFloat(document.querySelector('#wheelInner').style.transform.replace(/[^0-9.-]/g, '')) * 180 / Math.PI).toFixed(1)]);
      await new Promise(r2 => setTimeout(r2, 16));
    }
    fire('pointerup', cx, cy, 500);
    res.rate = { samples: samples.filter((s, i) => i % 6 === 0), finalDeg: samples[samples.length - 1][1] };
    return res;
  });
  console.log(JSON.stringify(out));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
