// The deployed build, measured where the tester measured it. Full lock through the touch
// path, at 40 and 60 km/h, and the same run again with the guardrails removed from the truck
// so the steering model can be read on its own. Every sample carries railContact.
const puppeteer = require('puppeteer-core');
const fs = require('fs');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const URL = process.env.URL || 'https://ahmed-hesham-eg.github.io/desert-haul/';

async function run(b, kmhTarget, rails) {
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto(URL, { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go');
  await sleep(1500);
  const out = await p.evaluate(async (kmhTarget, rails) => {
    const t = window.__truck;
    if (!rails) t.setBarriers([]);
    const key = (ty, k) => window.dispatchEvent(new KeyboardEvent(ty, { key: k }));
    key('keydown', 'ArrowUp');
    const t0 = performance.now();
    while (t.speed * 3.6 < kmhTarget && performance.now() - t0 < 40000) await new Promise((r) => setTimeout(r, 50));
    key('keyup', 'ArrowUp');
    await new Promise((r) => setTimeout(r, 400));
    // full lock through the touch path, exactly as a thumb does it
    const el = document.getElementById('wheel'); const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2, rad = 0.8 * r.width / 2;
    const mk = (ty, x, y) => new PointerEvent(ty, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 93, pointerType: 'touch', isPrimary: true });
    el.dispatchEvent(mk('pointerdown', cx + rad, cy));
    const total = 450 * Math.PI / 180, n = 12;
    for (let k = 1; k <= n; k++) el.dispatchEvent(mk('pointermove', cx + Math.cos(total * k / n) * rad, cy + Math.sin(total * k / n) * rad));
    await new Promise((r) => setTimeout(r, 900));       // let the rate limit settle
    const atLock = { steerDeg: +(t.steer * 180 / Math.PI).toFixed(2), lockDeg: +(t.steerLock * 180 / Math.PI).toFixed(2),
      statsSteer: window.__STATS.steer, statsSteerAngle: window.__STATS.steerAngle, wheelDeg: window.__STATS.wheelDeg,
      kmh: +(t.speed * 3.6).toFixed(1) };
    const rows = []; let contactAt = null;
    const start = performance.now();
    let lastYaw = t.yaw, lastT = performance.now();
    while (performance.now() - start < 6000) {
      await new Promise((r) => setTimeout(r, 100));
      const now = performance.now();
      const wAct = (t.yaw - lastYaw) / ((now - lastT) / 1000);
      const wTh = t.speed * Math.tan(t.steer) / 5.45;
      if (t.barrierContact && contactAt === null) contactAt = Math.round(now - start);
      rows.push({ ms: Math.round(now - start), kmh: +(t.speed * 3.6).toFixed(1), steerDeg: +(t.steer * 180 / Math.PI).toFixed(2),
        wAct: +wAct.toFixed(4), wTh: +wTh.toFixed(4), ratio: Math.abs(wTh) > 1e-4 ? +(wAct / wTh).toFixed(3) : null,
        x: +t.pos.x.toFixed(2), rail: !!t.barrierContact, off: !!t.offroad });
      lastYaw = t.yaw; lastT = now;
      key(t.speed * 3.6 < kmhTarget - 2 ? 'keydown' : 'keyup', 'ArrowUp');
    }
    el.dispatchEvent(mk('pointerup', cx + rad, cy));
    key('keyup', 'ArrowUp');
    const pre = rows.filter((r) => !r.rail && !r.off && r.ratio !== null);
    const onRail = rows.filter((r) => r.rail && r.ratio !== null);
    const med = (a) => a.length ? +a.map((r) => r.ratio).sort((x, y) => x - y)[Math.floor(a.length / 2)].toFixed(3) : null;
    return { atLock, contactAtMs: contactAt, railEver: rows.some((r) => r.rail),
      ratioBeforeRail: med(pre), nBefore: pre.length, ratioOnRail: med(onRail), nRail: onRail.length,
      lastX: rows[rows.length - 1].x, trace: rows.filter((r, i) => i % 5 === 0 || r.rail !== rows[i - 1].rail) };
  }, kmhTarget, rails);
  await p.close();
  return out;
}

(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'], args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--mute-audio'] });
  const res = {};
  for (const kmh of [40, 60]) for (const rails of [true, false]) {
    const k = kmh + (rails ? '_rails' : '_norails');
    const r = await run(b, kmh, rails);
    res[k] = r;
    console.log(k, JSON.stringify({ atLock: r.atLock, contactAtMs: r.contactAtMs, railEver: r.railEver, ratioBeforeRail: r.ratioBeforeRail, nBefore: r.nBefore, ratioOnRail: r.ratioOnRail, nRail: r.nRail, lastX: r.lastX }));
    for (const row of r.trace) console.log('    ', JSON.stringify(row));
  }
  fs.writeFileSync('/tmp/live-steer.json', JSON.stringify(res, null, 1));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
