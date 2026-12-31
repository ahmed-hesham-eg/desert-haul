// Every rail segment's normal, checked against the road itself rather than against the formula
// that produced it: the nearest centreline point says which way is outward.
const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.png':'image/png' };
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
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  const page = await b.newPage(); await page.setViewport({ width: 844, height: 390 });
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  const out = await page.evaluate(() => {
    const W = window.__world, C = W.road.centre, segs = W.barriers;
    let outward = 0, inward = 0, worst = 1, plateOnRoad = 0;
    for (const g of segs) {
      // nearest centreline point to the segment's midpoint, found by brute force over the path
      let bi = 0, bd = Infinity;
      for (let i = 0; i < C.length; i++) {
        const dx = C[i].x - g.mx, dz = C[i].z - g.mz, d = dx * dx + dz * dz;
        if (d < bd) { bd = d; bi = i; }
      }
      const vx = g.mx - C[bi].x, vz = g.mz - C[bi].z;
      const vL = Math.hypot(vx, vz) || 1;
      const dot = (vx / vL) * g.nx + (vz / vL) * g.nz;      // +1 means the normal points away from the road
      if (dot > 0) outward++; else inward++;
      if (dot < worst) worst = dot;
      // the plate must land closer to the centreline than the post it hangs on
      const px = g.mx - g.nx * 0.07, pz = g.mz - g.nz * 0.07;
      const dp = Math.hypot(px - C[bi].x, pz - C[bi].z);
      if (dp < vL) plateOnRoad++;
    }
    const sample = segs.slice(0, 3).map((g) => ({ mx: +g.mx.toFixed(2), side: g.side,
      nx: +g.nx.toFixed(2), nz: +g.nz.toFixed(2) }));
    return { segs: segs.length, outward, inward, worstDot: +worst.toFixed(3),
      plateOnRoadSide: plateOnRoad, sample };
  });
  console.log(JSON.stringify(out));
  const ok = out.inward === 0 && out.plateOnRoadSide === out.segs;
  console.log(ok ? 'PASS: every normal points away from the road and every plate sits on the road side'
                 : 'FAIL');
  await b.close(); srv.close();
})();
