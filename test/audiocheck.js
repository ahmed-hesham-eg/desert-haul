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
  const failed = [];
  p.on('response', r => { if (r.status() >= 400) failed.push(r.status() + ' ' + r.url()); });
  await p.setViewport({ width: 1280, height: 576, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(2500);
  const out = {};
  out.missing = await p.evaluate(() => window.__audioMissing || null);
  out.failedRequests = failed;
  // decode + level measurement: every file through its table gain, and the engine for reference
  out.levels = await p.evaluate(async () => {
    const FILES = [
      ['brake-friction-light', 0.30], ['brake-friction-hard', 0.40], ['brake-squeal-loop', 0.90],
      ['air-leak', 0.30], ['air-compressor', 0.30], ['wind-hiss-loop', 0.35], ['brake-air-release', 0.75],
      ['engine', 0.27], ['tyre', 0.34],
    ];
    const ctx = new OfflineAudioContext(1, 48000 * 2, 48000);
    const res = {};
    for (const [name, gain] of FILES) {
      const buf = await fetch('./assets/' + name + '.ogg').then(r => { if (!r.ok) throw new Error(r.status + ' ' + name); return r.arrayBuffer(); });
      const decoded = await ctx.decodeAudioData(buf);
      const src = ctx.createBufferSource(); src.buffer = decoded; src.loop = true;
      const g = ctx.createGain(); g.gain.value = gain;
      src.connect(g).connect(ctx.destination); src.start(0);
      res[name] = { dur: +decoded.duration.toFixed(2), sr: decoded.sampleRate, ch: decoded.numberOfChannels, gain };
    }
    const rendered = await ctx.startRendering();
    // measure each layer alone in a fresh context
    const rms = async (name, gain) => {
      const c2 = new OfflineAudioContext(1, 48000 * 2, 48000);
      const buf = await fetch('./assets/' + name + '.ogg').then(r => r.arrayBuffer());
      const d = await c2.decodeAudioData(buf);
      const s = c2.createBufferSource(); s.buffer = d; s.loop = true;
      const g = c2.createGain(); g.gain.value = gain;
      s.connect(g).connect(c2.destination); s.start(0);
      const r = await c2.startRendering(); const x = r.getChannelData(0);
      let acc = 0; for (let i = 0; i < x.length; i++) acc += x[i] * x[i];
      return 20 * Math.log10(Math.sqrt(acc / x.length) + 1e-12);
    };
    const db = {};
    for (const [name, gain] of FILES) db[name] = +((await rms(name, gain)).toFixed(1));
    return { info: res, dbfs: db };
  });
  // duck: fire the air release and watch the engine gain
  out.duck = await p.evaluate(async () => {
    const before = window.__audioDbg().engine;
    const t0 = performance.now();
    const a = window.__audio || null;
    // the release is fired from the truck's brake path; call the audio object directly
    return { before, note: 'fired below' };
  });
  out.dbg = await p.evaluate(() => window.__audioDbg());
  console.log(JSON.stringify(out, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
