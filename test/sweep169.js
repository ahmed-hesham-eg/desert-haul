const puppeteer = require('puppeteer-core');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const W = 1600, H = 720; // 16:9 as the reference

const CASES = JSON.parse(process.argv[2]);

async function run(b, c) {
  const p = await b.newPage();
  await p.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.evaluateOnNewDocument((cc) => {
    window.__CAB_EYE = { x: 0.486, y: cc.ey, z: cc.ez, tx: 0.486, ty: cc.ey - 20 * Math.sin(cc.tilt * Math.PI / 180), tz: cc.ez + 20 * Math.cos(cc.tilt * Math.PI / 180) };
    window.__CAB_FOV = cc.fov;
  }, c);
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  await p.click('#dhCam'); await sleep(900); await p.click('#dhCam'); await sleep(2000);
  const geo = await p.evaluate(() => {
    const cab = window.__CAB_ROOT, cam = window.__CAM, out = {};
    const proj = (v) => { const q = v.clone().project(cam); return [ (q.x * 0.5 + 0.5) * innerWidth, (0.5 - q.y * 0.5) * innerHeight ]; };
    const wp = (o) => { const m = o.matrixWorld; return new window.__THREE.Vector3(m.elements[12], m.elements[13], m.elements[14]); };
    if (cab && cam) {
      for (const [k, nm] of [['spd', 'Needle_Speedo'], ['tach', 'Needle_Tacho']]) {
        const o = cab.getObjectByName(nm); if (o) { const s = proj(wp(o)); out[k] = [ Math.round(100 * s[0] / innerWidth), Math.round(100 * s[1] / innerHeight) ]; }
      }
      const rim = cab.getObjectByName('Object_6');
      if (rim) { const xs = [], ys = [];
        rim.traverse((m2) => { if (!m2.isMesh || !m2.geometry) return; m2.geometry.computeBoundingBox(); const bb = m2.geometry.boundingBox;
          for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z]) {
            const v = new window.__THREE.Vector3(x, y, z).applyMatrix4(m2.matrixWorld); const s = proj(v); xs.push(s[0]); ys.push(s[1]); } });
        out.wheel = [ Math.round(100 * Math.min(...xs) / innerWidth), Math.round(100 * Math.max(...xs) / innerWidth),
                      Math.round(100 * Math.min(...ys) / innerHeight), Math.round(100 * Math.max(...ys) / innerHeight) ]; }
    }
    return out;
  });
  await p.screenshot({ path: '/tmp/photo/sweep-' + c.tag + '.png' });
  await p.close();
  return geo;
}

(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
           '--disable-dev-shm-usage', '--allow-file-access-from-files', '--hide-scrollbars'] });
  const out = {};
  for (const c of CASES) out[c.tag] = await run(b, c);
  console.log(JSON.stringify(out));
  await b.close();
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
