const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const { spawn } = require('child_process');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
const FF = path.join(__dirname, '..', 'node_modules', 'ffmpeg-static', 'ffmpeg');
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: false,
    defaultViewport: null, ignoreDefaultArgs: ['--enable-automation'],
    env: { ...process.env, DISPLAY: ':99' },
    args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage',
      '--hide-scrollbars','--window-position=0,0','--window-size=1600,720','--app=http://127.0.0.1:8099/index.html','--no-first-run','--disable-infobars'] });
  await sleep(1500);
  const pages = await b.pages();
  const p = pages.find(x => x.url().includes('8099')) || pages[0];
  if (!p.url().includes('8099')) await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 });
  await p.waitForFunction('window.__READY === true', { timeout: 90000 });
  await p.click('#go'); await sleep(1200);
  for (let i = 0; i < 5; i++) { const m = await p.evaluate(() => (window.__STATS||{}).camMode); if (m === 'cockpit') break; await p.click('#dhCam'); await sleep(1200); }
  const vp = await p.evaluate(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio }));
  console.error('VIEWPORT ' + JSON.stringify(vp));
  const stamp = await p.evaluate(() => (document.getElementById('stampTag')||{}).textContent || '');
  const rect = await p.evaluate(() => { const g = document.getElementById('gearsel'); const r = g.getBoundingClientRect();
    const btns = [...g.querySelectorAll('button')].map(x => { const q = x.getBoundingClientRect(); return { txt: x.textContent, l: Math.round(q.left), r: Math.round(q.right), w: Math.round(q.width) }; });
    return { left: Math.round(r.left), right: Math.round(r.right), w: Math.round(r.width), vw: innerWidth, vh: innerHeight, margin: Math.round(innerWidth - r.right), btns }; });
  await p.screenshot({ path: '/tmp/photo/cap-rest.png' });
  console.log('RECT ' + JSON.stringify(rect));
  const ff = spawn(FF, ['-y','-f','x11grab','-video_size','1600x720','-framerate','15','-i',':99','-t','75',
    '-c:v','libx264','-preset','ultrafast','-crf','20','-pix_fmt','yuv420p','/tmp/vid/clip.mp4'], { stdio: ['ignore','ignore','pipe'] });
  let ffErr = ''; ff.stderr.on('data', d => { ffErr += d.toString(); });
  await sleep(1200);
  const wall0 = Date.now();
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' })));
  const log = [];
  for (let i = 0; i < 600; i++) {
    const s = await p.evaluate(() => { const t = window.__truck;
      return { t: +t.time.toFixed(2), kmh: +(t.speed*3.6).toFixed(1), rpm: Math.round(t.rpm), gear: t.gear,
        hudD: (document.querySelector('#gearsel button[data-dir="1"]')||{}).textContent }; });
    log.push(s);
    if (i % 10 === 0) console.error('t+' + ((Date.now()-wall0)/1000).toFixed(0) + 's sim ' + s.t + ' ' + s.kmh + ' ' + s.hudD);
    if (s.kmh >= 50 || Date.now() - wall0 > 70000) break;
    await sleep(200);
  }
  await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp' })));
  fs.writeFileSync('/tmp/vid/log.json', JSON.stringify({ stamp, rect, log, wallS: ((Date.now()-wall0)/1000).toFixed(1) }));
  await p.screenshot({ path: '/tmp/photo/cap-last.png' });
  ff.kill('SIGINT'); await sleep(2500);
  console.log(JSON.stringify({ stamp, rect, start: log[0], end: log[log.length-1], samples: log.length,
    wallS: ((Date.now()-wall0)/1000).toFixed(1), ff: ffErr.split('\n').filter(l=>/frame=|error|Error/.test(l)).slice(-2) }));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
