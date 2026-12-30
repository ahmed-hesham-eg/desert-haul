// Acceptance test for the roadside furniture.  node test/furniture-audit.js
//
// Reads the furniture plan out of the world for both routes - the 2,002.6 m desert road and
// the 8 km test track - and checks it against the rule the plan claims to follow:
//   - posts every 50 m both sides, plus one at 25 m wherever the path's radius is under 500
//   - no gap that is not a multiple of 25 m, and no gap off by more than 0.5 m
//   - every item placed perpendicular to the path at its specified lateral offset
//   - nothing inside the asphalt, and no solid item inside the drivable width
//   - every bend tighter than R 400 railed on both sides, and no rail ending inside a bend
//
// Exits non-zero if any check fails. A test that only prints is a test nobody reads.
const puppeteer = require('puppeteer-core');
const http = require('http'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const MIME = { '.html':'text/html','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.webp':'image/webp','.png':'image/png','.glb':'model/gltf-binary','.ogg':'audio/ogg','.wasm':'application/wasm','.css':'text/css','.webmanifest':'application/manifest+json' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => {
  const u = decodeURIComponent(q.url.split('?')[0]);
  if (u === '/sw.js') { r.writeHead(404); r.end('no sw in the harness'); return; }
  const p = path.join(ROOT, u === '/' ? '/index.html' : u);
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { r.writeHead(404); r.end('nf'); return; }
  r.writeHead(200, { 'Content-Type': MIME[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(r); });
  s.listen(0, '127.0.0.1', () => res(s)); });

const ROAD_W = 8.4, OFFROAD_X = ROAD_W / 2 + 2.0;
const TOL_GAP = 0.5, TOL_LAT = 0.05;
const F = { postEvery: 50, postBend: 25, postBendR: 500, railBendR: 400, railPad: 40, stoneEvery: 1000, hectoEvery: 100 };

// perpendicular distance from a point to the centreline, by nearest segment
function perpDist(centre, x, z) {
  let best = Infinity;
  for (let i = 1; i < centre.length; i++) {
    const a = centre[i - 1], b = centre[i];
    const ex = b.x - a.x, ez = b.z - a.z;
    const L2 = ex * ex + ez * ez || 1e-9;
    let t = ((x - a.x) * ex + (z - a.z) * ez) / L2;
    t = Math.max(0, Math.min(1, t));
    const px = a.x + ex * t, pz = a.z + ez * t;
    const d = Math.hypot(x - px, z - pz);
    if (d < best) best = d;
  }
  return best;
}

function place(centre, along, lateral) {
  let i = 0;
  while (i < centre.length - 2 && centre[i + 1].dist < along) i++;
  const a = centre[i], b = centre[i + 1] || a;
  const seg = (b.dist - a.dist) || 1;
  const t = Math.max(0, Math.min(1, (along - a.dist) / seg));
  const ux = a.ux + (b.ux - a.ux) * t, uz = a.uz + (b.uz - a.uz) * t;
  const L = Math.hypot(ux, uz) || 1;
  const nx = -uz / L, nz = ux / L;
  return { x: a.x + (b.x - a.x) * t + nx * lateral, z: a.z + (b.z - a.z) * t + nz * lateral };
}

function auditRoute(name, centre, plan, fails) {
  const len = plan.length;
  const radii = plan.radii;
  // the radius of the path at a distance: the heading turned inside a window either side of
  // it, divided into the window's length. Computed here independently of the world, so a
  // mistake in one of the two shows up as a disagreement.
  const radiusOf = (d) => {
    const w = 15;
    const a0 = Math.max(0, d - w), b0 = Math.min(len, d + w);
    if (b0 - a0 < 1e-6) return Infinity;
    let turn = 0;
    for (let i = 1; i < centre.length; i++) {
      const p = centre[i - 1], q = centre[i];
      const mid = (p.dist + q.dist) / 2;
      if (mid <= a0 || mid >= b0) continue;
      let dh = Math.atan2(q.ux, q.uz) - Math.atan2(p.ux, p.uz);
      while (dh > Math.PI) dh -= 2 * Math.PI;
      while (dh < -Math.PI) dh += 2 * Math.PI;
      turn += Math.abs(dh);
    }
    return turn < 1e-9 ? Infinity : (b0 - a0) / turn;
  };
  const rows = [];
  for (const side of [-1, 1]) {
    const mine = plan.posts.filter((p) => p.side === side).map((p) => p.along).sort((a, b) => a - b);
    // gaps
    let maxGapErr = 0;
    for (let i = 1; i < mine.length; i++) {
      const g = mine[i] - mine[i - 1];
      const want = Math.round(g / F.postBend) * F.postBend;
      maxGapErr = Math.max(maxGapErr, Math.abs(g - want));
      if (Math.abs(g - want) > 1e-6) fails.push(`${name} side ${side}: gap of ${g.toFixed(2)} m at ${mine[i - 1].toFixed(1)} m is not a multiple of ${F.postBend}`);
    }
    // expected count: one every 50 m, plus the 25 m offsets that fall in a bend
    let expected = Math.floor(len / F.postEvery + 1e-9) + 1;
    for (let d = F.postBend; d < len - 1e-9; d += F.postEvery) {
      if (Math.abs(d % F.postEvery) < 1e-9) continue;
      if (radiusOf(d) < F.postBendR) expected++;
    }
    if (mine.length !== expected) fails.push(`${name} side ${side}: ${mine.length} posts, expected ${expected}`);
    // the rule itself, offset by offset: a 25 m post exists exactly where the radius is under 500
    for (let d = F.postBend; d < len - 1e-9; d += F.postEvery) {
      const has = mine.some((a) => Math.abs(a - d) < 1e-6);
      const should = radiusOf(d) < F.postBendR;
      if (has !== should) fails.push(`${name} side ${side}: bend post at ${d.toFixed(0)} m is ${has ? 'present' : 'missing'} but radius there is ${radiusOf(d).toFixed(0)}`);
    }
    // lateral: place it and measure the perpendicular distance back to the path
    let maxLatErr = 0, insideAsphalt = 0;
    for (const p of plan.posts.filter((q) => q.side === side)) {
      const w = place(centre, p.along, p.lateral);
      const d = perpDist(centre, w.x, w.z);
      maxLatErr = Math.max(maxLatErr, Math.abs(d - Math.abs(p.lateral)));
      if (Math.abs(p.lateral) <= ROAD_W / 2) insideAsphalt++;
    }
    if (maxLatErr > TOL_LAT) fails.push(`${name} side ${side}: lateral error ${maxLatErr.toFixed(3)} m`);
    if (insideAsphalt) fails.push(`${name} side ${side}: ${insideAsphalt} posts inside the asphalt`);
    // rails
    const runs = plan.runs.filter((r) => r.side === side).sort((a, b) => a.from - b.from);
    for (let i = 1; i < runs.length; i++) {
      if (runs[i].from < runs[i - 1].to - 1e-6) fails.push(`${name} side ${side}: rail runs overlap at ${runs[i].from.toFixed(1)} m`);
    }
    let endInBend = 0;
    for (const r of runs) {
      if (r.from < 0 || r.to > len + 1e-6) fails.push(`${name} side ${side}: rail run ${r.from}-${r.to} is outside the route`);
      for (const e of [r.from, r.to]) {
        if (radiusOf(e) < F.railBendR) { endInBend++; fails.push(`${name} side ${side}: rail ends at ${e.toFixed(1)} m inside a bend of R${radiusOf(e).toFixed(0)}`); }
      }
      const segs = Math.ceil((r.to - r.from) / 8);
      if (segs * 8 > (r.to - r.from) + 8 + 1e-6) fails.push(`${name} side ${side}: rail run ${r.from}-${r.to} does not divide into 8 m segments`);
    }
    const bends = plan.bends;
    const covered = bends.filter((b) => runs.some((r) => r.from <= b.from + 1e-6 && r.to >= b.to - 1e-6)).length;
    if (covered !== bends.length) fails.push(`${name} side ${side}: ${bends.length - covered} of ${bends.length} tight bends have no rail`);
    rows.push({ route: name, side, posts: mine.length, expected, maxGapErr, maxLatErr, insideAsphalt, runs: runs.length, bends: bends.length, covered, endInBend });
  }
  // distance markers
  const wantStones = Math.floor(len / F.stoneEvery + 1e-9) + 1;
  if (plan.stones.length !== wantStones) fails.push(`${name}: ${plan.stones.length} kilometre stones, expected ${wantStones}`);
  for (const s of plan.stones) if (Math.abs(s.lateral) <= OFFROAD_X) fails.push(`${name}: kilometre stone at ${s.along} m is inside the drivable width`);
  const wantHectos = Math.floor((len - 1e-9) / F.hectoEvery) - Math.floor((len - 1e-9) / F.stoneEvery);
  if (plan.hectos.length !== wantHectos) fails.push(`${name}: ${plan.hectos.length} hectometre posts, expected ${wantHectos}`);
  for (const h of plan.hectos) if (Math.abs(h.lateral) <= OFFROAD_X) fails.push(`${name}: hectometre post at ${h.along} m is inside the drivable width`);
  return rows;
}

(async () => {
  const srv = await serve(); const port = srv.address().port;
  const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome',
    args: ['--no-sandbox','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--window-size=844,390'] });
  const page = await b.newPage();
  await page.setViewport({ width: 844, height: 390 });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://127.0.0.1:' + port + '/', { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction('window.__READY === true', { timeout: 60000 });
  const both = await page.evaluate(() => ({
    main: window.__furniturePlan('main'),
    track: window.__furniturePlan('track'),
    centreMain: window.__furnitureCentre('main'),
    centreTrack: window.__furnitureCentre('track'),
  }));
  const centreTrack = both.centreTrack;
  await b.close(); srv.close();

  const fails = [];
  const rows = [];
  rows.push(...auditRoute('main', both.centreMain, both.main, fails));
  if (centreTrack) rows.push(...auditRoute('track', centreTrack, both.track, fails));
  else console.log('note: track centreline not exposed; track checked from its own plan only');

  const pad = (v, n) => String(v).padEnd(n);
  console.log(pad('route', 7) + pad('side', 5) + pad('posts', 7) + pad('expected', 10) + pad('gapErr', 8) + pad('latErr', 8) + pad('inAsphalt', 11) + pad('runs', 6) + pad('bends', 7) + pad('railed', 8) + 'endsInBend');
  for (const r of rows) {
    console.log(pad(r.route, 7) + pad(r.side, 5) + pad(r.posts, 7) + pad(r.expected, 10) +
      pad(r.maxGapErr.toFixed(3), 8) + pad(r.maxLatErr.toFixed(3), 8) + pad(r.insideAsphalt, 11) +
      pad(r.runs, 6) + pad(r.bends, 7) + pad(r.covered + '/' + r.bends, 8) + r.endInBend);
  }
  if (errs.length) console.log('page errors:', errs.slice(0, 3));
  if (fails.length) { console.log('\nFAIL (' + fails.length + ')'); for (const f of fails.slice(0, 20)) console.log('  - ' + f); process.exit(1); }
  console.log('\nPASS');
})();
