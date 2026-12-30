const puppeteer = require('puppeteer-core');
const fs = require('fs');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--allow-file-access-from-files','--hide-scrollbars','--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  await p.setViewport({ width: 800, height: 450, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('file:///workspace/truck-phase0/index.html', { waitUntil: 'load', timeout: 120000 });
  await p.waitForFunction('window.__READY === true', { timeout: 120000 });
  await p.click('#go'); await sleep(1200);
  const started = await p.evaluate(() => {
    const cv = window.__renderer.domElement;
    const stream = cv.captureStream(12);
    const rec = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8', videoBitsPerSecond: 6000000 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    window.__rec = { rec, chunks, done: null };
    rec.onstop = () => { const blob = new Blob(chunks, { type: 'video/webm' });
      const fr = new FileReader(); fr.onload = () => { window.__rec.done = fr.result; }; fr.readAsDataURL(blob); };
    rec.start(200);
    return { ok: true, state: rec.state, w: cv.width, h: cv.height };
  });
  const marks = [];
  const readStats = async (label) => { const s = await p.evaluate(() => ({ spd: Math.round((window.__STATS.speed||0)*3.6), rpm: Math.round(window.__STATS.rpm||0), gear: (window.__STATS.dbg||{}).gear }));
    marks.push({ label, ...s }); };
  await p.keyboard.down('ArrowUp');
  await sleep(2000); await readStats('accel 2s');
  await sleep(2500); await readStats('accel 4.5s');
  await sleep(2500); await readStats('accel 7s');
  await sleep(2500); await readStats('accel 9.5s');
  await p.keyboard.up('ArrowUp'); await p.keyboard.down('ArrowDown');
  await sleep(1200); await readStats('brake 1.2s');
  await sleep(900); await readStats('brake 2.1s');
  await p.keyboard.up('ArrowDown'); await p.keyboard.down('ArrowUp');
  await sleep(700); await readStats('kickdown 0.7s');
  await sleep(3000); await readStats('kickdown 3.7s');
  await p.keyboard.up('ArrowUp');
  const data = await p.evaluate(async () => {
    const r = window.__rec; r.rec.stop();
    const t0 = Date.now();
    while (!r.done && Date.now() - t0 < 8000) await new Promise(res => setTimeout(res, 100));
    return { url: r.done, state: r.rec.state };
  });
  if (!data.url) { console.log(JSON.stringify({ fail: 'no blob', marks })); await b.close(); return; }
  const b64 = data.url.split(',')[1];
  fs.writeFileSync('/tmp/vid/rec.webm', Buffer.from(b64, 'base64'));
  console.log(JSON.stringify({ bytes: Buffer.from(b64, 'base64').length, marks }));
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });
