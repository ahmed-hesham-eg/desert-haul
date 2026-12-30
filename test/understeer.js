// Understeer check: hold full lock at a fixed speed and measure the radius two ways -
// instantaneous (speed / |dyaw/dt|) and over the whole run (distance / dyaw) - with the
// guardrails in place and with them removed. Isolates the rail from the steering model.
const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml' };
const root = process.env.ROOT || '/workspace/truck-phase0';
const srv = http.createServer((q, s) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); s.end(d); }); });

async function run(b, kmhTarget, keepRails) {
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8127/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go');
  await sleep(1200);
  const out = await p.evaluate(async (kmhTarget, keepRails) => {
    const t = window.__truck;
    if (!keepRails) t.setBarriers([]);
    const key = (ty, k) => window.dispatchEvent(new KeyboardEvent(ty, { key: k }));
    // roll up to the target speed, then hold it with a light throttle
    key('keydown', 'ArrowUp');
    const t0 = performance.now();
    while (t.speed * 3.6 < kmhTarget && performance.now() - t0 < 40000) await new Promise((r) => setTimeout(r, 50));
    key('keyup', 'ArrowUp');
    await new Promise((r) => setTimeout(r, 300));
    const entryKmh = t.speed * 3.6;
    const steer0 = t.steer;
    // full lock to the right, held
    key('keydown', 'ArrowRight');
    const rows = [];
    let contactAt = null;
    const s0 = { x: t.pos.x, z: t.pos.z, yaw: t.yaw, odo: t.odometer };
    let lastYaw = t.yaw, lastT = performance.now();
    const start = performance.now();
    while (performance.now() - start < 9000) {
      await new Promise((r) => setTimeout(r, 100));
      const now = performance.now();
      const w = (t.yaw - lastYaw) / ((now - lastT) / 1000);
      if (t.barrierContact && contactAt === null) contactAt = +(now - start).toFixed(0);
      rows.push({
        ms: Math.round(now - start), kmh: +(t.speed * 3.6).toFixed(1),
        steerDeg: +(t.steer * 180 / Math.PI).toFixed(2),
        R: Math.abs(w) > 1e-4 ? +(t.speed / Math.abs(w)).toFixed(1) : null,
        x: +t.pos.x.toFixed(2), rail: !!t.barrierContact,
        thr: t.speed * 3.6 < kmhTarget - 3 ? 1 : 0,
      });
      // keep the speed roughly at target so the comparison is at a constant speed
      key(t.speed * 3.6 < kmhTarget - 2 ? 'keydown' : 'keyup', 'ArrowUp');
      lastYaw = t.yaw; lastT = now;
    }
    key('keyup', 'ArrowRight'); key('keyup', 'ArrowUp');
    const dyaw = Math.abs(t.yaw - s0.yaw), dist = t.odometer - s0.odo;
    const theory = Math.abs(t.speed * Math.tan(t.steer)) / 5.45;
    return {
      entryKmh: +entryKmh.toFixed(1), steer0Deg: +(steer0 * 180 / Math.PI).toFixed(2),
      steerDeg: +(t.steer * 180 / Math.PI).toFixed(2),
      lockDeg: +(t.steerLock * 180 / Math.PI).toFixed(2),
      finalKmh: +(t.speed * 3.6).toFixed(1),
      theoryR: theory > 0 ? +(t.speed / theory).toFixed(1) : null,
      runR: dyaw > 1e-3 ? +(dist / dyaw).toFixed(1) : null,
      dyawDeg: +(dyaw * 180 / Math.PI).toFixed(1), dist: +dist.toFixed(1),
      contactAtMs: contactAt, railEver: rows.some((r) => r.rail),
      xEnd: +t.pos.x.toFixed(2),
      rows: rows.filter((r, i) => i % 5 === 0 || r.rail !== (rows[i - 1] || {}).rail),
    };
  }, kmhTarget, keepRails);
  await p.close();
  return out;
}

(async () => {
  await new Promise((r) => srv.listen(8127, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'], args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--mute-audio'] });
  const res = {};
  for (const kmh of [40, 60]) for (const rails of [true, false]) {
    const r = await run(b, kmh, rails);
    res[kmh + '_' + (rails ? 'rails' : 'open')] = r;
    console.log(JSON.stringify({ case: kmh + '_' + (rails ? 'rails' : 'open'), ...r, rows: undefined }));
    if (process.env.VERBOSE) for (const row of r.rows) console.log('   ', JSON.stringify(row));
  }
  fs.writeFileSync('/tmp/understeer.json', JSON.stringify(res, null, 1));
  await b.close(); srv.close();
})().catch((e) => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
