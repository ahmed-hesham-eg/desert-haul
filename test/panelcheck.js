const puppeteer = require('puppeteer-core');
const http = require('http'), fs = require('fs'), path = require('path');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const MIME = { '.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.json':'application/json','.glb':'model/gltf-binary','.jpg':'image/jpeg','.ogg':'audio/ogg','.webp':'image/webp','.svg':'image/svg+xml','.wasm':'application/wasm' };
const root = path.join(__dirname, '..');
const srv = http.createServer((req, res) => { let u = decodeURIComponent(req.url.split('?')[0]); if (u === '/') u = '/index.html';
  fs.readFile(path.join(root, u), (e, d) => { if (e) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(u)] || 'application/octet-stream' }); res.end(d); }); });
const probe = (p) => p.evaluate(() => {
  const panel = document.getElementById('panel'); const pr = panel.getBoundingClientRect();
  const rowOf = (label) => { const row = [...panel.querySelectorAll('.prow')].find(r => (r.querySelector('span')||{}).textContent === label);
    if (!row) return null;
    const rr = row.getBoundingClientRect();
    const btns = [...row.querySelectorAll('button')].map(b => { const q = b.getBoundingClientRect();
      return { text: b.textContent, w: Math.round(q.width), h: Math.round(q.height),
        insidePanel: q.left >= pr.left - 0.5 && q.right <= pr.right + 0.5, insideViewport: q.left >= 0 && q.right <= innerWidth,
        rightEdge: Math.round(q.right) }; });
    return { rowH: Math.round(rr.height), rowRight: Math.round(rr.right), panelRight: Math.round(pr.right), btns }; };
  return { vw: innerWidth, vh: innerHeight, panel: { w: Math.round(pr.width), h: Math.round(pr.height), left: Math.round(pr.left), right: Math.round(pr.right), fitsViewport: pr.left >= 0 && pr.right <= innerWidth, scrolls: panel.scrollHeight > panel.clientHeight + 1, content: panel.scrollHeight, box: panel.clientHeight },
    camera: rowOf('Camera'), steering: rowOf('Steering'), quality: rowOf('Quality'),
    credit: (() => { const e = [...panel.querySelectorAll('.credit')].find(x => /zairiq/.test(x.textContent)); const q = e.getBoundingClientRect();
      return { w: Math.round(q.width), h: Math.round(q.height), insidePanel: q.right <= pr.right + 0.5 }; })(),
    build: document.getElementById('ver').textContent };
});
(async () => {
  await new Promise(r => srv.listen(8099, '127.0.0.1', r));
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new', ignoreDefaultArgs: ['--enable-automation'],
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--disable-dev-shm-usage','--hide-scrollbars'] });
  const p = await b.newPage();
  const out = {};
  for (const [name, w, h, dpr] of [['844x390', 844, 390, 2], ['780x360', 780, 360, 2]]) {
    await p.setViewport({ width: w, height: h, deviceScaleFactor: dpr, isMobile: w < 800, hasTouch: w < 800 });
    if (name === '844x390') { await p.goto('http://127.0.0.1:8099/index.html', { waitUntil: 'load', timeout: 90000 }); await p.waitForFunction('window.__READY === true', { timeout: 90000 }); await p.click('#go'); await sleep(1500); }
    await sleep(1500);
    const on = await p.evaluate(() => document.getElementById('panel').classList.contains('on'));
    if (!on) await p.evaluate(() => document.getElementById('dhSet').click());
    await sleep(700);
    out[name] = await probe(p);
    await p.screenshot({ path: '/tmp/photo/panel-' + name + '.png' });
    await p.evaluate(() => { const pn = document.getElementById('panel'); if (pn.classList.contains('on')) document.getElementById('dhSet').click(); });
    await sleep(300);
  }
  console.log(JSON.stringify(out, null, 1));
  await b.close(); srv.close();
})().catch(e => { console.error('FAIL', e.message); srv.close(); process.exit(1); });
