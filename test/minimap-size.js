// My map at the sizes the HUD actually uses, captured synchronously after my own draw so the
// other drawer on this canvas cannot overwrite it before the pixels are read.
const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png','.glb':'model/gltf-binary','.webp':'image/webp','.ogg':'audio/ogg','.wasm':'application/wasm','.css':'text/css' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/sw.js') { r.writeHead(404); r.end('no sw'); return; }
  const p = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
  s.listen(0, '127.0.0.1', () => res(s)); });
(async () => {
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  await page.click('#go'); await new Promise(r => setTimeout(r, 500));
  await page.waitForFunction(() => {
    const r = window.__worldRoad && window.__worldRoad();
    if (!r || !r.centre) return false;
    let mn = Infinity, mx = -Infinity;
    for (const p of r.centre) { if (p.x < mn) mn = p.x; if (p.x > mx) mx = p.x; }
    return (mx - mn) > 100;
  }, { timeout: 20000 });
  await page.addScriptTag({ type: 'module', url: '/src/minimap.js' });
  await new Promise(r => setTimeout(r, 900));
  // the worst case for the label: the longest distance string the route can produce
  await page.evaluate(() => {
    const tk = window.__truck;
    const r = window.__worldRoad();
    if (tk && r && r.centre) {
      const p = r.centre[Math.round(r.centre.length * 0.60)];
      tk.pos.x = p.x; tk.pos.z = p.z; tk.renderPos.copy(tk.pos);
    }
  });
  await new Promise(r => setTimeout(r, 200));
  for (const px of [108, 166]) {
    const out = await page.evaluate((px) => {
      const c = document.getElementById('dhMapCanvas');
      c.style.width = px + 'px'; c.style.height = px + 'px';
      // force my module to re-measure the box, draw, and read back in the same task
      const m = window.__minimap;
      if (m && m.redraw) m.redraw(); else if (m) m.draw();
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let painted = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 8) painted++;
      // every label pixel must be inside the disc's inscribed circle, not just inside the canvas
      const R = c.width / 2, cx = R, cy = R;
      let outside = 0, labelPx = 0;
      for (let y = Math.round(c.height * 0.80); y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          const i = (y * c.width + x) * 4;
          if (d[i + 3] < 100) continue;
          const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
          if (l < 100) continue;
          labelPx++;
          const dd = Math.hypot(x - cx, y - cy);
          if (dd > R - 1) outside++;
        }
      }
      return { px, backing: [c.width, c.height], painted, labelPx, labelOutside: outside,
               url: c.toDataURL('image/png') };
    }, px);
    fs.writeFileSync('/downloads/mine-' + px + '.png', Buffer.from(out.url.split(',')[1], 'base64'));
    delete out.url;
    console.log(JSON.stringify(out));
  }
  await b.close(); srv.close();
})();
