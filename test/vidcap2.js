const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const { spawn } = require('child_process');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
const FF = path.join(root, 'node_modules', 'ffmpeg-static', 'ffmpeg');
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: false, defaultViewport: null,
    ignoreDefaultArgs: ['--enable-automation'], env: { ...process.env, DISPLAY: ':99' },
    args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
      '--hide-scrollbars','--window-position=0,0','--window-size=1600,720','--no-first-run','--disable-infobars'] });
  await sleep(1200);
  const pages = await b.pages();
  const p = pages.find(x => x.url().includes('8099')) || pages[0];
  if (!p.url().includes('8099')) await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(800);
  let mode = '';
  for (let i = 0; i < 10; i++) { mode = await p.evaluate(() => (window.__STATS||{}).camMode); if (mode === 'cockpit') break; await p.click('#dhCam'); await sleep(1100); }
  console.error('CAMMODE ' + mode);
  if (mode !== 'cockpit') { console.error('NOT COCKPIT - aborting'); await b.close(); srv.close(); process.exit(2); }
  const vp = await p.evaluate(() => ({ w: innerWidth, h: innerHeight }));
  const stamp = await p.evaluate(() => (document.getElementById('stampTag')||{}).textContent || '');
  const ff = spawn(FF, ['-y','-f','x11grab','-video_size','1600x720','-framerate','15','-i',':99','-t','80',
    '-c:v','libx264','-preset','ultrafast','-crf','18','-pix_fmt','yuv420p','/tmp/vid/cap2.mp4'], { stdio: ['ignore','ignore','ignore'] });
  await sleep(900);
  const t0 = Date.now();
  await p.evaluate(() => { window.__MANUAL = true; window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    const tick = () => { window.__step(20); window.__renders = (window.__renders || 0) + 1; requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
  let s = null;
  for (let i = 0; i < 400; i++) { s = await p.evaluate(() => ({ t: +window.__truck.time.toFixed(2), kmh: +(window.__truck.speed*3.6).toFixed(1), r: window.__renders||0, rpm: Math.round(window.__truck.rpm), gear: window.__truck.gear }));
    if (i % 10 === 0) console.error('t+' + ((Date.now()-t0)/1000).toFixed(0) + 's sim ' + s.t + ' ' + s.kmh + ' renders ' + s.r);
    if (s.kmh >= 42) break; await sleep(400); }
  await sleep(600);
  const end = await p.evaluate(() => ({ t: +window.__truck.time.toFixed(2), kmh: +(window.__truck.speed*3.6).toFixed(1), r: window.__renders||0, rpm: Math.round(window.__truck.rpm), gear: window.__truck.gear }));
  ff.kill('SIGINT'); await sleep(2500);
  console.log(JSON.stringify({ vp, stamp, end, wallS: ((Date.now()-t0)/1000).toFixed(1) }));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
