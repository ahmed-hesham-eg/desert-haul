// Two regressions/fixes in one run, on the source tree:
//  1. the two steering chevrons must steer in wheel mode (they are painted in every mode)
//  2. ?cb= on the page must reach the model URLs, or a cold-load test is a cache hit
const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json', '.glb': 'model/gltf-binary', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml' };
const root = process.env.ROOT || '/workspace/truck-phase0';
const srv = http.createServer((q, s) => { let u = decodeURIComponent(q.url.split('?')[0]); if (u === '/') u = '/index.html'; fs.readFile(path.join(root, u), (e, d) => { if (e) { s.writeHead(404); s.end(); return; } s.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); s.end(d); }); });

(async () => {
  await new Promise((r) => srv.listen(8128, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'], args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--mute-audio'] });
  const p = await b.newPage();
  const glb = [];
  p.on('request', (r) => { if (/\.glb/.test(r.url())) glb.push(r.url().replace('http://127.0.0.1:8128', '')); });
  await p.setViewport({ width: 844, height: 390, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8128/index.html?cb=coldtest9', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go');
  await sleep(1500);
  const out = await p.evaluate(async () => {
    const t = window.__truck;
    const st = window.__STATS;
    const mode0 = st.ctrlMode;
    const before = { steer: t.steer, in: st.steerIn, steerKey: st.steer, wheelDeg: st.wheelDeg };
    const el = document.getElementById('dhRight');
    const r = el.getBoundingClientRect();
    const mk = (ty) => new PointerEvent(ty, { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerId: 71, pointerType: 'touch', isPrimary: true });
    const vis = { w: r.width, h: r.height, disp: getComputedStyle(el).display, op: getComputedStyle(el).opacity };
    el.dispatchEvent(mk('pointerdown'));
    const samples = [];
    for (let i = 0; i < 12; i++) {
      await new Promise((r2) => setTimeout(r2, 200));
      samples.push({ ms: (i + 1) * 200, roadDeg: +(t.steer * 180 / Math.PI).toFixed(2), in: +(window.__STATS.steerIn || 0).toFixed(3), chev: window.__chevron });
    }
    el.dispatchEvent(mk('pointerup'));
    const afterRight = +(t.steer * 180 / Math.PI).toFixed(2);
    // left chevron, from the right-locked position
    const el2 = document.getElementById('dhLeft');
    el2.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, pointerId: 72, pointerType: 'touch', isPrimary: true }));
    await new Promise((r2) => setTimeout(r2, 2500));
    const afterLeft = +(t.steer * 180 / Math.PI).toFixed(2);
    el2.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: 10, clientY: 10, pointerId: 72, pointerType: 'touch', isPrimary: true }));
    return { mode0, vis, before, samples, afterRight, afterLeft,
      steerKeyNow: window.__STATS.steer, steerInNow: window.__STATS.steerIn };
  });
  console.log('GLB urls:', JSON.stringify(glb));
  console.log(JSON.stringify(out, null, 1));
  await b.close(); srv.close();
})().catch((e) => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
