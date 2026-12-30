const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.ogg':'audio/ogg','.webp':'image/webp','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars','--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  const measure = async () => p.evaluate(() => {
    const els = [...document.querySelectorAll('.credit')];
    const el = els.find(e => /zairiq/.test(e.textContent));
    if (!el) return { found: false, all: els.map(e => e.textContent.slice(0, 40)) };
    const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
    return { found: true, w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), top: Math.round(r.top),
      font: cs.fontSize, colour: cs.color, lines: Math.round(r.height / parseFloat(cs.lineHeight || '12.8')),
      panelVisible: getComputedStyle(document.getElementById('panel')).display,
      vw: innerWidth, vh: innerHeight };
  });
  const openPanel = async () => { const on = await p.evaluate(() => document.getElementById('panel').classList.contains('on'));
    for (let i = 0; i < 4 && !on; i++) { await p.evaluate(() => document.getElementById('dhSet').click()); await sleep(600);
      if (await p.evaluate(() => document.getElementById('panel').classList.contains('on'))) break; } };
  // 1600x720
  await p.setViewport({ width: 1600, height: 720, deviceScaleFactor: 1, isMobile: false, hasTouch: false });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(1200);
  await openPanel();
  const wide = await measure();
  await p.screenshot({ path: '/tmp/photo/credit-1600.png' });
  // phone width, portrait
  await p.setViewport({ width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await sleep(2000); await openPanel(); await sleep(600);
  const phone = await measure();
  await p.screenshot({ path: '/tmp/photo/credit-phone.png' });
  // audio sanity: both files decode, with their durations
  const audio = await p.evaluate(async () => {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const out = {};
    for (const n of ['engine', 'tyre', 'air']) {
      const buf = await fetch('./assets/' + n + '.ogg').then(r => r.arrayBuffer());
      try { const d = await ctx.decodeAudioData(buf); out[n] = { ok: true, dur: +d.duration.toFixed(2), ch: d.numberOfChannels, sr: d.sampleRate }; }
      catch (e) { out[n] = { ok: false, err: String(e).slice(0, 80) }; }
    }
    const r = await fetch('./assets/idle.ogg'); out.idle = r.ok ? 'STILL PRESENT' : 'absent (' + r.status + ')';
    return out;
  });
  const errors = await p.evaluate(() => (window.__STATS || {}).errors || null);
  console.log(JSON.stringify({ wide, phone, audio, errors }));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
