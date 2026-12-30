// Centre-line following on the 8 km test track: the test that says whether the track is
// drivable, rather than whether the truck turns.
//
// A pure-pursuit driver holds the centre line at a target speed. It is deliberately simple:
// the point is not to prove a good driver can do it, it is to measure how far the truck
// wanders from the centre line when it is being steered sensibly, and where.
//
// Node only, no browser: same Truck.update the game runs, stepped at 60 Hz.
//   node test/centrefollow.js [targetKmh] [maxMetres]
import './shim.js';
import { Truck } from '../src/truck.js';
import { GEARBOX, VEHICLE } from '../src/driveline.js';
import { trackCentreline, trackLength, TRACK_ELEMENTS } from '../src/track.js';

const dt = 1 / 60;
const TARGET = Number(process.argv[2] || 50) / 3.6;      // m/s
const MAXM = Number(process.argv[3] || 7400);            // stop after this many metres (the braking zone is not a following test)
const LOOKAHEAD = 14;                                    // metres at cruising speed
// A fixed 14 m lookahead cuts a 10 m radius corner by about 3 m: the target sits past the
// apex, so the driver takes the wide line by construction. Scale it with speed instead.
const lookAhead = (v) => Math.max(5, Math.min(18, 0.75 * Math.abs(v) + 3));
const PTS = trackCentreline(5);
const LEN = trackLength();

// segment lookup: which element a distance along the track is in
const SEGS = [];
{
  let d = 0;
  for (const el of TRACK_ELEMENTS) {
    const len = el.type === 'straight' ? el.len : el.r * el.deg * Math.PI / 180;
    SEGS.push({ label: el.label, type: el.type, r: el.r || null, from: d, to: d + len });
    d += len;
  }
}
const segAt = (d) => SEGS.find((s) => d >= s.from && d < s.to) || SEGS[SEGS.length - 1];

function pointAt(d) {
  if (d <= 0) return PTS[0];
  let lo = 0, hi = PTS.length - 1;
  while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (PTS[mid].dist <= d) lo = mid; else hi = mid; }
  const a = PTS[lo], b = PTS[hi];
  const span = (b.dist - a.dist) || 1;
  const t = Math.max(0, Math.min(1, (d - a.dist) / span));
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t,
           ux: a.ux + (b.ux - a.ux) * t, uz: a.uz + (b.uz - a.uz) * t };
}

// Nearest point on the polyline: progress along the track and the lateral offset.
// The first version searched for the nearest VERTEX and projected onto the one segment after
// it, which returns the vertex itself whenever the point sits just before that vertex - it
// reported a 2.2 m offset for a truck exactly on the centre line. Both segments touching the
// nearest vertex are projected now, and the better of the two wins.
function locate(px, pz) {
  // global vertex scan, then project onto the two segments that touch it. The local-window
  // version was faster but wrong whenever the window was seeded at the wrong place, which is
  // exactly what a per-curve run does.
  let best = Infinity, bi = 0;
  for (let i = 0; i < PTS.length; i++) {
    const dx = px - PTS[i].x, dz = pz - PTS[i].z;
    const d = dx * dx + dz * dz;
    if (d < best) { best = d; bi = i; }
  }
  let out = null;
  for (const k of [bi - 1, bi]) {
    if (k < 0 || k + 1 > PTS.length - 1) continue;
    const p = PTS[k], q = PTS[k + 1];
    if (!p || !q) continue;
    const ex = q.x - p.x, ez = q.z - p.z;
    const L = ex * ex + ez * ez || 1;
    let u = ((px - p.x) * ex + (pz - p.z) * ez) / L;
    u = Math.max(0, Math.min(1, u));
    const nx = p.x + ex * u, nz = p.z + ez * u;
    const d = Math.hypot(px - nx, pz - nz);
    if (out && d >= out.d) continue;
    // +X is the driver's left, so a point left of the centre line is a positive offset
    const left = -(ex * (pz - nz) - ez * (px - nx));
    out = { d, dist: p.dist + (q.dist - p.dist) * u, off: (left >= 0 ? 1 : -1) * d };
  }
  return out ? { dist: out.dist, off: out.off, bi } : { dist: 0, off: 0, bi };
}

const t = new Truck();
t.pos.set(PTS[0].x, 0, PTS[0].z);
t.yaw = Math.atan2(PTS[0].ux, PTS[0].uz);
t.trailerYaw = t.yaw;
t.mass = 36000;
t.dl.v = TARGET;
t.speed = TARGET;
{
  const v = TARGET; let g = 1;
  for (let k = 1; k < GEARBOX.ratios.length; k++) {
    const rpm = v * GEARBOX.ratios[k] * GEARBOX.finalDrive / VEHICLE.wheelR * 60 / (2 * Math.PI);
    if (rpm < 1400) g = k;
  }
  t.dl.gear = g; t.dl.shiftFrom = g; t.dl.shiftTo = g;
}

// --- curve sweep: can this curve be held at this speed? -------------------
// The track was specified with an R10; the truck's real turning circle is 7.4 m and the road
// is 8.4 m wide, so whether each curve can be held is a fact about the track, not about the
// driver. Start 80 m before the element, follow it, and report the worst offset INSIDE it.
function curveRun(seg, kmh) {
  const v = kmh / 3.6;
  const c = new Truck();
  const start = Math.max(0, seg.from - 80);
  const p0 = pointAt(start);
  c.pos.set(p0.x, 0, p0.z);
  c.yaw = Math.atan2(p0.ux, p0.uz);
  c.trailerYaw = c.yaw;
  c.mass = 36000; c.dl.v = v; c.speed = v;
  let g = 1;
  for (let k = 1; k < GEARBOX.ratios.length; k++) {
    const rpm = v * GEARBOX.ratios[k] * GEARBOX.finalDrive / VEHICLE.wheelR * 60 / (2 * Math.PI);
    if (rpm < 1400) g = k;
  }
  c.dl.gear = g; c.dl.shiftFrom = g; c.dl.shiftTo = g;
  let worst = 0, worstAt = null, onAsphalt = true;
  for (let i = 0; i < 200 * 60; i++) {
    const loc = locate(c.pos.x, c.pos.z);
    if (loc.dist > seg.to + 40) break;
    const tgt = pointAt(Math.min(LEN, loc.dist + lookAhead(c.speed)));
    const dx = tgt.x - c.pos.x, dz = tgt.z - c.pos.z;
    let err = Math.atan2(dx, dz) - c.yaw;
    while (err > Math.PI) err -= 2 * Math.PI;
    while (err < -Math.PI) err += 2 * Math.PI;
    const steer = Math.max(-1, Math.min(1, -err * 3.2));
    const throttle = c.speed < v ? Math.min(1, (v - c.speed) * 1.2 + 0.35) : 0;
    c.update(dt, { throttle, brake: c.speed > v + 0.7 ? 0.25 : 0, steer, dir: 1 });
    if (loc.dist >= seg.from && Math.abs(loc.off) > worst) { worst = Math.abs(loc.off); worstAt = +loc.dist.toFixed(0); }
    if (loc.dist >= seg.from && Math.abs(loc.off) > 4.2) onAsphalt = false;
  }
  return { kmh, maxOff: +worst.toFixed(2), at: worstAt, onAsphalt };
}

if (process.argv[2] === '--curves') {
  const rows = [];
  // SEGS, not TRACK_ELEMENTS: the elements do not carry their own from/to distances
  for (const seg of SEGS) {
    if (seg.type !== 'arc') continue;
    for (const kmh of [60, 55, 50, 45, 40, 35, 30]) {
      rows.push({ curve: seg.label, r: seg.r, ...curveRun(seg, kmh) });
    }
  }
  console.log(JSON.stringify(rows, null, 1));
  process.exit(0);
}

const samples = [];
let prevDist = 0;
for (let i = 0; i < 1200 * 60; i++) {
  const loc = locate(t.pos.x, t.pos.z);
  if (loc.dist > MAXM) break;
  // pure pursuit on the centre line
  const tgt = pointAt(Math.min(LEN, loc.dist + lookAhead(t.speed)));
  const dx = tgt.x - t.pos.x, dz = tgt.z - t.pos.z;
  const want = Math.atan2(dx, dz);
  let err = want - t.yaw;
  while (err > Math.PI) err -= 2 * Math.PI;
  while (err < -Math.PI) err += 2 * Math.PI;
  const steer = Math.max(-1, Math.min(1, -err * 3.2));   // positive steer gives negative yaw
  const throttle = t.speed < TARGET ? Math.min(1, (TARGET - t.speed) * 1.2 + 0.35) : 0;
  t.update(dt, { throttle, brake: t.speed > TARGET + 0.7 ? 0.25 : 0, steer, dir: 1 });
  if (i % 12 === 0) {
    const l2 = locate(t.pos.x, t.pos.z);
    samples.push({ d: +l2.dist.toFixed(1), off: +l2.off.toFixed(3), kmh: +(t.speed * 3.6).toFixed(1),
      seg: segAt(l2.dist).label, yawDeg: +(t.yaw * 180 / Math.PI).toFixed(2), steerDeg: +(t.steer * 180 / Math.PI).toFixed(2) });
  }
  prevDist = loc.dist;
}

const abs = samples.map((s) => Math.abs(s.off));
const q = (a, p) => { const b = a.slice().sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.round(p * (b.length - 1)))]; };
const bySeg = {};
for (const s of samples) {
  const k = s.seg;
  (bySeg[k] = bySeg[k] || []).push(Math.abs(s.off));
}
const segs = Object.keys(bySeg).map((k) => ({
  seg: k, n: bySeg[k].length,
  mean: +(bySeg[k].reduce((a, b) => a + b, 0) / bySeg[k].length).toFixed(2),
  p95: +q(bySeg[k], 0.95).toFixed(2), max: +Math.max(...bySeg[k]).toFixed(2),
}));
console.log(JSON.stringify({
  targetKmh: +(TARGET * 3.6).toFixed(1), trackLen: +LEN.toFixed(1), metresRun: +samples[samples.length - 1].d.toFixed(1),
  n: samples.length,
  latErr: { mean: +(abs.reduce((a, b) => a + b, 0) / abs.length).toFixed(2),
            p50: +q(abs, 0.5).toFixed(2), p95: +q(abs, 0.95).toFixed(2), max: +Math.max(...abs).toFixed(2) },
  kmh: { min: Math.min(...samples.map((s) => s.kmh)), mean: +(samples.reduce((a, s) => a + s.kmh, 0) / samples.length).toFixed(1),
         max: Math.max(...samples.map((s) => s.kmh)) },
  offRoadSamples: samples.filter((s) => Math.abs(s.off) > 4.2).length,
  perSegment: segs,
  worst: samples.slice().sort((a, b) => Math.abs(b.off) - Math.abs(a.off)).slice(0, 6),
}, null, 1));
