// Runs the traffic step on its own clock and reports motion, gaps and the player rule.
const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.glb':'model/gltf-binary','.ogg':'audio/ogg','.wasm':'application/wasm','.css':'text/css','.webmanifest':'application/manifest+json' };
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
  const out = await page.evaluate(() => {
    const T = window.__world.traffic, N = T.bodies.length;
    const routeLen = window.__world.road.centre[window.__world.road.centre.length - 1].dist;
    const s0 = T.bodies.map((b) => b.s);
    const gaps = () => { let m = Infinity;
      for (const a of T.bodies) for (const b of T.bodies) { if (a === b) continue;
        let d = b.s - a.s; if (d < 0) d += routeLen; if (d < m) m = d; }
      return m; };
    let t = 1000, minGap = Infinity, minClear = Infinity, worst = '';
    for (let k = 0; k < 600; k++) { t += 0.1; T.step(t, null, false); const g = gaps(); if (g < minGap) minGap = g;
      for (const a of T.bodies) for (const c of T.bodies) { if (a === c) continue;
        let d = c.s - a.s; if (d < 0) d += routeLen;
        const clear = d - a.back - c.front;
        if (clear < minClear) { minClear = clear; worst = a.kind + ' ahead of ' + c.kind; } } }
    const moved = T.bodies.map((b, i) => Math.round(b.s - s0[i])).sort((a, c) => a - c);
    const after60 = T.bodies.map((b) => +b.s.toFixed(1));
    // now park a player 40 m ahead of the first vehicle and see the queue build
    const first = T.bodies.slice().sort((a, c) => a.s - c.s)[0];
    const playerS = (first.s + 40) % routeLen;
    for (let k = 0; k < 120; k++) { t += 0.1; T.step(t, playerS, true); }
    const gapToPlayer = T.bodies.map((b) => { let d = playerS - b.s; if (d < 0) d += routeLen; return +d.toFixed(1); }).sort((a, c) => a - c)[0];
    return { n: N, routeLen: Math.round(routeLen), moved60s: [moved[0], moved[moved.length - 1]],
      minGap60s: +minGap.toFixed(1), minClear: +minClear.toFixed(1), worst, gapToPlayerAfter12s: gapToPlayer,
      stoppedBehindPlayer: T.bodies.filter((b) => b.va === 0).length };
  });
  console.log(JSON.stringify(out));
  await b.close(); srv.close();
})();
