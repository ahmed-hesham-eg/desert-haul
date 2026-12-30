// Full-lock radius against speed, on open sand with no guardrails.
// The point is to separate two things that both set the radius:
//   - the geometry: R = wheelbase / tan(steer)
//   - the grip clamp in truck.js: R = v^2 / (mu*g), mu 0.55 offroad
// The clamp does not care about the wheelbase, so if the measured radius is the same on two
// wheelbases, the number is the clamp and says nothing about the wheelbase.
const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml' };
const root = process.env.ROOT || '/workspace/truck-phase0';
const LABEL = process.env.LABEL || 'unknown';
const WB = parseFloat(process.env.WB || '5.45');
const srv = http.createServer((q, s) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); s.end(d); }); });

(async () => {
  await new Promise((r) => srv.listen(8129, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'], args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--mute-audio'] });
  const p = await b.newPage();
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8129/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go');
  await sleep(1200);
  const rows = await p.evaluate(async (WB) => {
    const t = window.__truck;
    t.setBarriers([]);
    const key = (ty, k) => window.dispatchEvent(new KeyboardEvent(ty, { key: k }));
    const settle = async (kmh) => {
      const t0 = performance.now();
      while (performance.now() - t0 < 25000) {
        const cur = t.speed * 3.6;
        if (Math.abs(cur - kmh) < 1.5) break;
        key(cur < kmh - 1 ? 'keydown' : 'keyup', 'ArrowUp');
        if (cur > kmh + 1.5) key('keydown', 'ArrowDown'); else key('keyup', 'ArrowDown');
        await new Promise((r) => setTimeout(r, 60));
      }
      key('keyup', 'ArrowUp'); key('keyup', 'ArrowDown');
      await new Promise((r) => setTimeout(r, 250));
    };
    const out = [];
    for (const kmh of [10, 20, 30, 40]) {
      key('keyup', 'ArrowRight');
      await new Promise((r) => setTimeout(r, 900));       // wheel centres
      await settle(kmh);
      key('keydown', 'ArrowRight');
      await new Promise((r) => setTimeout(r, 2600));      // lock settles, truck settles into the circle
      const a = { odo: t.odometer, yaw: t.yaw };
      let rail = false;
      const t0 = performance.now();
      while (performance.now() - t0 < 3000) {
        await new Promise((r) => setTimeout(r, 100));
        rail = rail || !!t.barrierContact;
        const cur = t.speed * 3.6;
        key(cur < kmh - 1 ? 'keydown' : 'keyup', 'ArrowUp');
      }
      key('keyup', 'ArrowUp');
      const dOdo = t.odometer - a.odo, dYaw = Math.abs(t.yaw - a.yaw);
      const steer = t.steer * 180 / Math.PI;
      out.push({
        kmh: +(t.speed * 3.6).toFixed(1), steerDeg: +steer.toFixed(2),
        R_measured: dYaw > 1e-3 ? +(dOdo / dYaw).toFixed(2) : null,
        R_geometry: +(WB / Math.tan(t.steer)).toFixed(2),
        R_gripLimit: +((t.speed * t.speed) / (0.55 * 9.81)).toFixed(2),
        offroad: !!t.offroad, rail, dYawDeg: +(dYaw * 180 / Math.PI).toFixed(1), dist: +dOdo.toFixed(1),
      });
      key('keyup', 'ArrowRight');
    }
    return out;
  }, WB);
  console.log(LABEL, 'wheelbase', WB);
  for (const r of rows) console.log('  ', JSON.stringify(r));
  fs.writeFileSync('/tmp/lockradius-' + LABEL + '.json', JSON.stringify(rows, null, 1));
  await b.close(); srv.close();
})().catch((e) => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
