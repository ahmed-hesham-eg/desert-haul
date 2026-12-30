// Steering check at speed, on the built game.
// Radius is measured from the simulation's own two integrals - odometer and yaw - so no
// wall-clock enters the number: R = d(odometer) / d(yaw) over a sliding window.
// Every sample carries the two flags that can change the answer: offroad (mu drops to 0.55)
// and rail (the guardrail damps yaw to zero on contact).
const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml' };
const root = process.env.ROOT || '/workspace/truck-phase0';
const srv = http.createServer((q, s) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); s.end(d); }); });

async function run(b, kmhTarget) {
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8127/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go');
  await sleep(1200);
  const out = await p.evaluate(async (kmhTarget) => {
    const t = window.__truck;
    const key = (ty, k) => window.dispatchEvent(new KeyboardEvent(ty, { key: k }));
    key('keydown', 'ArrowUp');
    const t0 = performance.now();
    while (t.speed * 3.6 < kmhTarget && performance.now() - t0 < 40000) await new Promise((r) => setTimeout(r, 50));
    key('keyup', 'ArrowUp');
    await new Promise((r) => setTimeout(r, 300));
    const entryKmh = t.speed * 3.6;
    key('keydown', 'ArrowRight');
    const rows = [];
    let contactAt = null;
    const start = performance.now();
    while (performance.now() - start < 9000) {
      await new Promise((r) => setTimeout(r, 100));
      if (t.barrierContact && contactAt === null) contactAt = Math.round(performance.now() - start);
      rows.push({ ms: Math.round(performance.now() - start), kmh: +(t.speed * 3.6).toFixed(1),
        steerDeg: +(t.steer * 180 / Math.PI).toFixed(2), odo: t.odometer, yaw: t.yaw,
        x: +t.pos.x.toFixed(2), off: !!t.offroad, rail: !!t.barrierContact });
      key(t.speed * 3.6 < kmhTarget - 2 ? 'keydown' : 'keyup', 'ArrowUp');
    }
    // now the recovery: off the right lock, onto the left lock, and see if it comes off the rail
    const beforeRec = { rail: !!t.barrierContact, x: +t.pos.x.toFixed(2), yawDeg: +(t.yaw * 180 / Math.PI).toFixed(1) };
    key('keyup', 'ArrowRight'); key('keydown', 'ArrowLeft');
    const recStart = performance.now();
    let offRailAt = null, maxAbsX = Math.abs(t.pos.x);
    while (performance.now() - recStart < 5000) {
      await new Promise((r) => setTimeout(r, 100));
      if (!t.barrierContact && offRailAt === null) offRailAt = Math.round(performance.now() - recStart);
      maxAbsX = Math.max(maxAbsX, Math.abs(t.pos.x));
      key(t.speed * 3.6 < kmhTarget - 2 ? 'keydown' : 'keyup', 'ArrowUp');
    }
    key('keyup', 'ArrowLeft'); key('keyup', 'ArrowUp');
    const afterRec = { rail: !!t.barrierContact, x: +t.pos.x.toFixed(2), yawDeg: +(t.yaw * 180 / Math.PI).toFixed(1),
      kmh: +(t.speed * 3.6).toFixed(1), offRailAtMs: offRailAt, maxAbsX: +maxAbsX.toFixed(2) };

    // radius from the simulation's own integrals, over a 4-sample (300 ms) window
    const settled = [];
    for (let i = 3; i < rows.length; i++) {
      const dOdo = rows[i].odo - rows[i - 3].odo, dYaw = Math.abs(rows[i].yaw - rows[i - 3].yaw);
      const s = rows[i];
      if (dYaw < 1e-3) continue;
      settled.push({ R: dOdo / dYaw, kmh: s.kmh, steerDeg: s.steerDeg, off: s.off, rail: s.rail });
    }
    const pick = (f) => { const a = settled.filter(f).map((s) => s.R).sort((x, y) => x - y); return a.length ? { n: a.length, med: +a[Math.floor(a.length / 2)].toFixed(1) } : null; };
    const lockDeg = +(t.steerLock * 180 / Math.PI).toFixed(2);
    return {
      entryKmh: +entryKmh.toFixed(1), lockDeg,
      theoryAtLock: +(5.45 / Math.tan(lockDeg * Math.PI / 180)).toFixed(1),
      contactAtMs: contactAt,
      cleanOnRoad: pick((s) => !s.off && !s.rail),
      offroadOnly: pick((s) => s.off && !s.rail),
      railOnly: pick((s) => s.rail),
      rec: { beforeRec, afterRec },
      trace: rows.filter((r, i) => i % 5 === 0).map((r) => ({ ms: r.ms, kmh: r.kmh, st: r.steerDeg, x: r.x, off: r.off ? 1 : 0, rail: r.rail ? 1 : 0 })),
    };
  }, kmhTarget);
  await p.close();
  return out;
}

(async () => {
  await new Promise((r) => srv.listen(8127, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'], args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--mute-audio'] });
  const res = {};
  for (const kmh of [40, 60]) {
    const r = await run(b, kmh);
    res[kmh] = r;
    console.log(JSON.stringify({ case: kmh, ...r, trace: undefined }));
    if (process.env.VERBOSE) for (const row of r.trace) console.log('   ', JSON.stringify(row));
  }
  fs.writeFileSync('/tmp/steer.json', JSON.stringify(res, null, 1));
  await b.close(); srv.close();
})().catch((e) => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
