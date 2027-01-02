import * as THREE from 'three';
import { trackCentreline, makeTrackQuery } from './track.js';
import { ROAD_W, SHOULDER_W } from './road.js';

// ---------------------------------------------------------------------------
// World: sky, haze, ground, road and roadside scenery.
// Everything here is built to be cheap: procedural textures (no downloads),
// non-uniform terrain grid (detail near the road, coarse far away), instanced
// props and unlit haze-coloured ridges for the horizon.
// ---------------------------------------------------------------------------

export const ROAD_LEN = 2000;

const VERGE = 24;

// ---- the route -------------------------------------------------------------
// The desert road is a PATH, not a line: a run of straights and arcs that the road
// ribbon, the verges, the markings, the grading and every road-following prop are
// generated from. Distances are metres along the path; the tight corner is R120, which a
// loaded 36 t rig has to brake for.
const PATH = [
  { t: 's', len: 380 },
  { t: 'a', r: 700, deg: -11 },   // gentle right sweep
  { t: 's', len: 190 },
  { t: 'a', r: 900, deg: 9 },     // and back
  { t: 's', len: 170 },
  { t: 'a', r: 420, deg: -13 },
  { t: 's', len: 150 },
  { t: 'a', r: 120, deg: -34 },   // THE tight corner
  { t: 's', len: 60 },
  { t: 'a', r: 140, deg: 30 },    // opens out of it
  { t: 's', len: 140 },
  { t: 'a', r: 600, deg: -8 },
  { t: 's', len: 200 },
  { t: 'a', r: 700, deg: 6 },
  { t: 's', len: 40 },
];

// sample the path into the centreline shape everything else consumes:
// { x, z, ux, uz, dist, width } with ux/uz the unit tangent.
export function pathCentreline(step = 10, width = ROAD_W) {
  let x = 0, z = 0, h = 0, dist = 0;
  const pts = [];
  const push = (px, pz, hh, d) => pts.push({ x: px, z: pz, ux: Math.sin(hh), uz: Math.cos(hh), dist: d, width });
  push(x, z, h, 0);
  for (const el of PATH) {
    if (el.t === 's') {
      const n2 = Math.max(1, Math.round(el.len / step));
      for (let i = 1; i <= n2; i++) {
        const d = el.len * i / n2;
        push(x + Math.sin(h) * d, z + Math.cos(h) * d, h, dist + d);
      }
      x += Math.sin(h) * el.len; z += Math.cos(h) * el.len; dist += el.len;
    } else {
      const rad = el.deg * Math.PI / 180, sgn = Math.sign(rad), r = el.r;
      const n2 = Math.max(2, Math.round((r * Math.abs(rad)) / step));
      for (let i = 1; i <= n2; i++) {
        const a = rad * i / n2;
        push(x + sgn * r * (Math.cos(h) - Math.cos(h + a)),
             z + sgn * r * (Math.sin(h + a) - Math.sin(h)), h + a, dist + r * Math.abs(a));
      }
      x += sgn * r * (Math.cos(h) - Math.cos(h + rad));
      z += sgn * r * (Math.sin(h + rad) - Math.sin(h));
      dist += r * Math.abs(rad); h += rad;
    }
  }
  return pts;
}

// The path, built once per world and read by terrainH, the grading and every placement.
let PATH_PTS = null;
function pathPts() { if (!PATH_PTS) PATH_PTS = pathCentreline(8); return PATH_PTS; }

// distance from a world point to the path, and the point's distance along it.
export function pathNearest(px, pz) {
  const P = pathPts();
  let best = Infinity, bi = 0;
  for (let i = 0; i < P.length; i++) {
    const dx = px - P[i].x, dz = pz - P[i].z;
    const d = dx * dx + dz * dz;
    if (d < best) { best = d; bi = i; }
  }
  const p = P[bi], q = P[Math.min(P.length - 1, bi + 1)];
  const ex = q.x - p.x, ez = q.z - p.z;
  const L = ex * ex + ez * ez || 1;
  let t = ((px - p.x) * ex + (pz - p.z) * ez) / L;
  t = Math.max(0, Math.min(1, t));
  const nx = p.x + ex * t, nz = p.z + ez * t;
  return { d: Math.hypot(px - nx, pz - nz), dist: p.dist + (q.dist - p.dist) * t, i: bi };
}

// place a prop at (along, lateral): world position and the heading to turn it by.
// lateral is signed: positive is the driver's left, matching the ribbon's left normal.
export function pathPlace(along, lateral) {
  const P = pathPts();
  let i = 0;
  while (i < P.length - 2 && P[i + 1].dist < along) i++;
  const a = P[i], b = P[Math.min(P.length - 1, i + 1)];
  const seg = (b.dist - a.dist) || 1;
  const t = Math.max(0, Math.min(1, (along - a.dist) / seg));
  const ux = a.ux + (b.ux - a.ux) * t, uz = a.uz + (b.uz - a.uz) * t;
  const len = Math.hypot(ux, uz) || 1;
  const nx = -uz / len, nz = ux / len;
  return { x: a.x + (b.x - a.x) * t + nx * lateral,
           z: a.z + (b.z - a.z) * t + nz * lateral,
           yaw: Math.atan2(ux / len, uz / len) };
}

// ---- roadside furniture, generated from the path --------------------------
// One layout, read by the meshes in buildWorld and by test/furniture-audit.js. The
// interval is a constant because a constant is what "unbroken" means; the only thing here
// that asks the road a question is the bend rule, so the rhythm tightens exactly where the
// road bends and nowhere else. Pure maths, no THREE, so the audit can drive it directly.
export const FURNITURE = {
  postEvery: 50,        // m between delineator posts, constant, no jitter
  postBend: 25,         // ...plus one more at half that through a bend
  postBendR: 500,       // a bend, for the posts, is anything tighter than this radius
  railBendR: 400,       // a guardrail run covers bends tighter than this. R500 was tried
                        // and reverted: it railed the R420 corner at 985-1,151 m but merged
                        // the right side into one run 40-1,960 m while the left stayed at
                        // two, which reads as an asymmetric road rather than a mountain one
  railPad: 40,          // m of rail either side of a bend
  stoneEvery: 1000,     // kilometre stone, right side
  hectoEvery: 100,      // hectometre post, right side
  postLat: ROAD_W / 2 + 1.5,     // on the gravel verge, where a delineator belongs
  railGapEvery: 240,    // m between deliberate gaps in the rail, measured along a run
  railGapLen: 24,       // m of missing rail per gap: three 8 m segments. A rig is 16.5 m
                        // long and 2.56 m wide, so at a 20 degree exit it needs 16.4 m of
                        // clear rail line. 24 m is that plus 7.6 m of margin, and a wider gap
                        // buys nothing: at 32 m the same single gap still grazed the rail end.
  railLat: ROAD_W / 2 + 1.15,
  stoneLat: ROAD_W / 2 + 3.2,    // off the verge, out of the truck's reach
  hectoLat: ROAD_W / 2 + 2.8,
};

// the radius of the path at each sample, from the turn rate of its own tangents.
// Infinity on a straight. The furniture never stores a radius; it asks this.
export function pathRadii(pts) {
  const r = new Array(pts.length).fill(Infinity);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    const d1 = Math.hypot(b.x - a.x, b.z - a.z) || 1e-9;
    const d2 = Math.hypot(c.x - b.x, c.z - b.z) || 1e-9;
    const cross = (b.x - a.x) * (c.z - b.z) - (b.z - a.z) * (c.x - b.x);
    const dot = (b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z);
    const ang = Math.abs(Math.atan2(cross, dot));
    if (ang < 1e-7) continue;
    r[i] = (d1 + d2) / (2 * ang);
  }
  if (pts.length > 2) { r[0] = r[1]; r[pts.length - 1] = r[pts.length - 2]; }
  return r;
}

export function radiusAt(pts, radii, along) {
  if (along <= pts[0].dist) return radii[0];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].dist >= along) {
      const a = pts[i - 1], b = pts[i];
      const ra = radii[i - 1], rb = radii[i];
      const t = (along - a.dist) / ((b.dist - a.dist) || 1);
      if (!isFinite(ra) && !isFinite(rb)) return Infinity;
      if (!isFinite(ra)) return rb;
      if (!isFinite(rb)) return ra;
      return ra + (rb - ra) * t;
    }
  }
  return radii[radii.length - 1];
}

// the radius of the path at any distance along it: the heading turned inside a window either
// side of that distance, divided into the length of the window. Not a three-point estimate,
// because the centreline is a polyline: its turn collects at the sample joints, and three
// points that straddle one joint read twice the true curvature. Summing the turn along the
// window does not care where the joints fall.
export function curvatureRadius(centre, d, w = 15) {
  const len = centre[centre.length - 1].dist;
  const a = Math.max(0, d - w), b = Math.min(len, d + w);
  if (b - a < 1e-6) return Infinity;
  let turn = 0;
  for (let i = 1; i < centre.length; i++) {
    const p = centre[i - 1], q = centre[i];
    const mid = (p.dist + q.dist) / 2;
    if (mid <= a || mid >= b) continue;
    let dh = Math.atan2(q.ux, q.uz) - Math.atan2(p.ux, p.uz);
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    turn += Math.abs(dh);
  }
  if (turn < 1e-9) return Infinity;
  return (b - a) / turn;
}

// contiguous stretches of path tighter than r, as {from, to} in metres along, padded
export function bendRanges(pts, radii, r, pad = 0) {
  const len = pts[pts.length - 1].dist;
  const out = [];
  let start = null;
  for (let i = 0; i < pts.length; i++) {
    const tight = radii[i] < r;
    if (tight && start === null) start = pts[i].dist;
    if (!tight && start !== null) { out.push({ from: start, to: pts[i].dist }); start = null; }
  }
  if (start !== null) out.push({ from: start, to: len });
  return out.map((b) => ({ from: Math.max(0, b.from - pad), to: Math.min(len, b.to + pad) }));
}

export function furniturePlan(centre) {
  const len = centre[centre.length - 1].dist;
  const radii = pathRadii(centre);
  const F = FURNITURE;
  const radiusOf = (d) => curvatureRadius(centre, d);

  const posts = [];
  for (const side of [-1, 1]) {
    for (let d = 0; d <= len + 1e-6; d += F.postEvery) {
      posts.push({ along: d, lateral: side * F.postLat, side, bend: false });
    }
    for (let d = F.postBend; d < len - 1e-6; d += F.postEvery) {
      if (radiusOf(d) < F.postBendR) posts.push({ along: d, lateral: side * F.postLat, side, bend: true });
    }
  }

  const stones = [], hectos = [];
  for (let d = 0; d <= len + 1e-6; d += F.stoneEvery) {
    stones.push({ along: d, lateral: F.stoneLat, km: Math.round(d / 1000) });
  }
  for (let d = F.hectoEvery; d < len - 1e-6; d += F.hectoEvery) {
    if (Math.abs(d % F.stoneEvery) > 1e-6) hectos.push({ along: d, lateral: F.hectoLat, m: d });
  }

  // guardrail: the drop-side runs the references show, every end snapped clear of a bend,
  // and any tight bend that has no rail given one. Then merged, so a run that was broken
  // only because its end was misplaced becomes one continuous run.
  const bends = bendRanges(centre, radii, F.railBendR, F.railPad);
  const base = [
    { side: 1, from: 40, to: 980 },
    { side: 1, from: 1060, to: 1960 },
    { side: -1, from: 60, to: 860 },
    { side: -1, from: 940, to: 1900 },
  ];
  const snap = (d, dir) => {
    let v = Math.max(0, Math.min(len, d));
    for (let guard = 0; guard < 8; guard++) {
      const hit = bends.find((b) => v > b.from && v < b.to);
      if (!hit) break;
      v = dir > 0 ? hit.from : hit.to;
    }
    return Math.max(0, Math.min(len, v));
  };
  const runs = [];
  for (const r of base) {
    const from = snap(r.from, +1), to = snap(r.to, -1);
    if (to - from > 1) runs.push({ side: r.side, from, to });
  }
  for (const side of [-1, 1]) {
    for (const b of bends) {
      const covered = runs.some((r) => r.side === side && r.from <= b.from + 1e-6 && r.to >= b.to - 1e-6);
      if (!covered) runs.push({ side, from: b.from, to: b.to });
    }
  }
  runs.sort((a, b) => (a.side - b.side) || (a.from - b.from));
  const merged = [];
  for (const r of runs) {
    const last = merged[merged.length - 1];
    // a gap shorter than one 8 m rail segment cannot hold a segment, so it is a break with
    // nothing in it: close it rather than leave a sliver of missing rail
    if (last && last.side === r.side && r.from <= last.to + 8) last.to = Math.max(last.to, r.to);
    else merged.push({ side: r.side, from: r.from, to: r.to });
  }

  // ---- deliberate gaps: the driver has to be able to leave the road on purpose ----
  // QA proved a fully-locked 36 t rig cannot get past a rail at walking pace, so the rail is
  // the only thing keeping the rig on the road, and an unbroken run is a road with no exit.
  // A gap is therefore the exit, and it goes where the rail earns nothing: the straights.
  // Every bend keeps its rail - the base runs are already snapped clear of bends and each
  // uncovered bend is given a run of its own - and no gap is cut within a gap's own length of
  // one, so a bend never loses a segment to rounding.
  const gapLen = F.railGapLen, gapEvery = F.railGapEvery;
  const nearBend = (d) => bends.some((b) => d > b.from - gapLen && d < b.to + gapLen);
  const gapped = [], gaps = [];
  for (const r of merged) {
    let from = r.from;
    let d = r.from + gapEvery;
    while (d + gapLen < r.to) {
      // a bend keeps its rail, and the walk steps past it rather than giving up on the
      // stretch beyond: the grid is anchored to the run, so without this a bend swallowed
      // every candidate for the next 700 m
      if (nearBend(d) || nearBend(d + gapLen) || d - from < gapLen) { d += gapLen; continue; }
      gaps.push({ side: r.side, from: d, to: d + gapLen });
      gapped.push({ side: r.side, from, to: d });
      from = d + gapLen;
      d = from + gapEvery;
    }
    if (r.to - from > 1) gapped.push({ side: r.side, from, to: r.to });
  }
  // INHERITED BREAKS, trimmed to the same width as a gap. The base plan above writes the
  // drop-side rail as two runs a side, with an 80 m break between them (right 980-1060, left
  // 860-940). Those breaks were never measured, and QA drove straight out through the right one
  // at 997-1021 with zero barrier contact and zero penetration - an exit as wide as a car park
  // that nothing in this file chose. Each break is trimmed to the standard gap width, keeping
  // its far end where the plan put it, so the only ways off the road are the ones cut here and
  // named in `gaps`. Flagged `inherited` so a report can tell the two apart.
  for (const side of [-1, 1]) {
    const rs = gapped.filter((r) => r.side === side).sort((a, b) => a.from - b.from);
    for (let i = 1; i < rs.length; i++) {
      const brk = rs[i].from - rs[i - 1].to;
      if (brk <= gapLen + 1) continue;
      const to = rs[i].from - gapLen;
      if (to - rs[i - 1].from < gapLen) continue;          // never leave a stub under a gap
      rs[i - 1].to = to;
      gaps.push({ side, from: to, to: rs[i].from, inherited: true });
    }
  }
  gapped.sort((a, b) => (a.side - b.side) || (a.from - b.from));
  gaps.sort((a, b) => (a.side - b.side) || (a.from - b.from));

  return { length: len, radii, posts, stones, hectos, runs: gapped, bends, gaps, railRuns: merged };
}

// The road is described as segments: start, end, width. Today that is one straight
// run, but everything below is generated from this list, so a junction is another
// segment that meets this one at an angle rather than a rewrite.
const ROAD_SEGMENTS = [
  { a: [0, -40], b: [0, ROAD_LEN - 40], width: ROAD_W },
];

// sample a segment list into a centreline with distance-along-road
function roadCentreline(segments, step) {
  const pts = [];
  let dist = 0;
  for (const seg of segments) {
    const dx = seg.b[0] - seg.a[0], dz = seg.b[1] - seg.a[1];
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len;
    const n = Math.max(1, Math.round(len / step));
    for (let i = 0; i <= n; i++) {
      if (i === 0 && pts.length) continue;
      const t = i / n;
      pts.push({ x: seg.a[0] + dx * t, z: seg.a[1] + dz * t, ux, uz, dist: dist + len * t, width: seg.width });
    }
    dist += len;
  }
  return pts;
}

// ribbon between two lateral offsets from the centreline (metres, signed)
function roadRibbon(pts, offA, offB, tileU, tileV, y) {
  const pos = new Float32Array(pts.length * 2 * 3);
  const uv = new Float32Array(pts.length * 2 * 2);
  const idx = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const nx = -p.uz, nz = p.ux;          // left normal
    const ax = p.x + nx * offA, az = p.z + nz * offA;
    const bx = p.x + nx * offB, bz = p.z + nz * offB;
    pos[i * 6 + 0] = ax; pos[i * 6 + 1] = y; pos[i * 6 + 2] = az;
    pos[i * 6 + 3] = bx; pos[i * 6 + 4] = y; pos[i * 6 + 5] = bz;
    uv[i * 4 + 0] = 0; uv[i * 4 + 1] = p.dist / tileV;
    uv[i * 4 + 2] = Math.abs(offB - offA) / tileU; uv[i * 4 + 3] = p.dist / tileV;
    if (i < pts.length - 1) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}            // ground stays flat (graded) inside this half-width
const TILE_SAND = 7;         // metres per sand texture repeat
const TILE_ROAD = 13;        // metres per asphalt texture repeat

const HAZE_HEX = 0xdcd6c6;   // one colour for fog and sky horizon, so they meet
// The noon haze, as the reference for "unlit, but still riding the light". The far ridge ring
// is drawn unlit with baked daylight vertex colours, so nothing in the scene can dim it; it is
// scaled by how much darker the haze is now than at noon, which leaves noon at exactly 1.
const HAZE_DAY_LUM = (() => { const c = new THREE.Color(HAZE_HEX);
  return c.r * 0.3 + c.g * 0.6 + c.b * 0.1; })();
const HAZE = new THREE.Color(HAZE_HEX);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (x, e0, e1) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const hash2 = (x, y) => hash(x * 57.3 + y * 131.7);


// ---------------------------------------------------------------------------
// Wheel marks: the marks a locked or slipping wheel leaves on the surface.
//
// Two layers, because the two surfaces are not the same thing. On asphalt a tyre
// leaves a thin dark rubber line. On sand a locked wheel does not paint anything: it
// digs, so the mark is a wider, broken, slightly darker track with the sand thrown to
// the edges. Drawing rubber on sand would read as a stripe of paint.
//
// Storage is a fixed ring buffer per surface, so the cost cannot grow: marks stay for
// the whole run and the oldest are only lost when the buffer wraps, which at 0.6 m per
// segment is 2.4 km of continuous marking per surface. Two draw calls total, and zero
// when nothing has been marked.
// ---------------------------------------------------------------------------
function buildMarkLayer({ max, color, opacity, noise, widthScale, lift }) {
  const verts = max * 4, idx = max * 6;
  const pos = new Float32Array(verts * 3);
  const col = new Float32Array(verts * 3);
  const uv = new Float32Array(verts * 2);
  const index = new Uint32Array(idx);
  for (let q = 0; q < max; q++) {
    const v = q * 4, i = q * 6;
    // wound so the face looks up: a mark is only ever seen from above
    index[i] = v; index[i + 1] = v + 2; index[i + 2] = v + 1;
    index[i + 3] = v + 1; index[i + 4] = v + 2; index[i + 5] = v + 3;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.setDrawRange(0, 0);
  const mat = new THREE.MeshBasicMaterial({
    color, vertexColors: true, transparent: true, opacity,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    alphaMap: noise || null, fog: true,
    // the quads are wound to look up (see the index above), so one face is enough: a
    // double-sided transparent material is drawn twice by three.js and would cost two
    // draw calls per layer for nothing
    side: THREE.FrontSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  mesh.visible = false;
  return { geo, pos, col, uv, mesh, max, head: 0, used: 0, widthScale, lift, count: 0 };
}

function buildMarks() {
  // Alpha for a mark. Two things make a mark read as rubber or as dug sand rather than as a
  // painted stripe: it has to break up along its length, and its edges have to be soft.
  // u runs across the mark, so the edge falloff is baked here and lands exactly on the
  // ribbon's edges; v tiles along it. (three.js reads an alphaMap from the green channel.)
  function markAlpha({ edge, base, spots, spread, chewed }) {
    const S = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const c = cv.getContext('2d');
    c.fillStyle = 'rgb(0,' + Math.round(base * 255) + ',0)';
    c.fillRect(0, 0, S, S);
    for (let i = 0; i < spots; i++) {
      const x = Math.random() * S, y = Math.random() * S, r = 1 + Math.random() * spread;
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      const v = Math.max(0, Math.min(255, Math.round(255 * (base + (Math.random() - 0.5) * 2 * chewed))));
      g.addColorStop(0, 'rgba(0,' + v + ',0,0.9)');
      g.addColorStop(1, 'rgba(0,' + v + ',0,0)');
      c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 6.283); c.fill();
    }
    const img = c.getImageData(0, 0, S, S), d = img.data;
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = x / (S - 1);
        const e = Math.min(1, Math.min(u, 1 - u) / edge);
        d[(y * S + x) * 4 + 1] *= e * e * (3 - 2 * e);    // soft edge across the mark
      }
    }
    c.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  }

  // rubber on asphalt: a dark smear, mostly continuous, edges feathered
  // width and opacity are set for the chase camera at 70 km/h, not for a still: at that
  // distance a true 0.3 m tyre line is three pixels and reads as nothing
  const asphalt = buildMarkLayer({ max: 4000, color: 0x0c0908, opacity: 0.7, widthScale: 1.5, lift: 0.035,
    noise: markAlpha({ edge: 0.22, base: 0.66, spots: 700, spread: 4, chewed: 0.3 }) });
  // sand: the wheel digs, so the track is wider, darker in the middle and chewed at the edges
  const sand = buildMarkLayer({ max: 4000, color: 0x453620, opacity: 0.8, widthScale: 2.4, lift: 0.05,
    noise: markAlpha({ edge: 0.28, base: 0.52, spots: 2200, spread: 6, chewed: 0.6 }) });
  const layers = { asphalt, sand };

  // last sample per wheel id, so a mark is a ribbon between two samples of that wheel
  const last = new Map();

  function fadeQuad(L, q, f) {
    if (!L || q === undefined) return;
    const v = q * 4;
    for (let i = 0; i < 4; i++) {
      L.col[(v + i) * 3] *= f; L.col[(v + i) * 3 + 1] *= f; L.col[(v + i) * 3 + 2] *= f;
    }
  }

  function emit(m) {
    // m: { id, x, z, yaw, halfWidth, slip, strength, surface }
    const L = layers[m.surface === 'sand' ? 'sand' : 'asphalt'];
    const prev = last.get(m.id);
    if (!prev) { last.set(m.id, { x: m.x, z: m.z, run: 0 }); return; }
    const dx = m.x - prev.x, dz = m.z - prev.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.25) return;                       // same spot: keep the sample we already have
    if (len > 6) {                                // a teleport, not a slide
      fadeQuad(prev.layer, prev.q, 0.4);
      last.set(m.id, { x: m.x, z: m.z, run: 0 });
      return;
    }
    const run = len > 1.5 ? 0 : prev.run + 1;
    if (run === 0) fadeQuad(prev.layer, prev.q, 0.4);   // the last run ended here: taper its end
    const nx = -dz / len, nz = dx / len;          // across the wheel's path
    // strength (0..1) is how hard the wheel is working, and it is separate from slip: a
    // heavy trailer under a hard stop lays a wider, darker mark than a light one, and on
    // sand a deeper furrow. slip says the wheel is sliding at all.
    const st = m.strength === undefined ? 1 : Math.max(0, Math.min(1, m.strength));
    const sl = m.slip === undefined ? 1 : Math.max(0, Math.min(1, m.slip));
    const hw = (m.halfWidth || 0.16) * L.widthScale * (0.7 + 0.5 * st);
    const q = L.head;
    const v = q * 4;
    // sand is not flat: the mark has to sit on the terrain, not at y = 0 under it
    const onSand = m.surface === 'sand';
    const ya = (onSand ? terrainH(prev.x, prev.z) : 0) + L.lift;
    const yb = (onSand ? terrainH(m.x, m.z) : 0) + L.lift;
    const va = (q - 1) * 0.8, vb = q * 0.8;
    const set = (i, px, pz, u, py, vv) => {
      L.pos[(v + i) * 3] = px; L.pos[(v + i) * 3 + 1] = py; L.pos[(v + i) * 3 + 2] = pz;
      L.uv[(v + i) * 2] = u; L.uv[(v + i) * 2 + 1] = vv;
    };
    set(0, prev.x + nx * hw, prev.z + nz * hw, 0, ya, va);
    set(1, prev.x - nx * hw, prev.z - nz * hw, 1, ya, va);
    set(2, m.x + nx * hw, m.z + nz * hw, 0, yb, vb);
    set(3, m.x - nx * hw, m.z - nz * hw, 1, yb, vb);
    // the start of a run fades in, so a mark begins as a smear instead of a cut edge
    const k = (0.5 + 0.5 * sl) * (0.6 + 0.4 * st) * Math.min(1, 0.3 + 0.35 * run);
    for (let i = 0; i < 4; i++) {
      L.col[(v + i) * 3] = k; L.col[(v + i) * 3 + 1] = k; L.col[(v + i) * 3 + 2] = k;
    }
    L.head = (L.head + 1) % L.max;
    L.used = Math.min(L.max, L.used + 1);
    L.count++;
    last.set(m.id, { x: m.x, z: m.z, run, q, layer: L });
  }

  function flush() {
    for (const L of Object.values(layers)) {
      if (!L.used) continue;
      L.mesh.visible = true;
      L.geo.setDrawRange(0, L.used * 6);
      L.geo.attributes.position.needsUpdate = true;
      L.geo.attributes.color.needsUpdate = true;
      L.geo.attributes.uv.needsUpdate = true;
      // the buffer is a ring: once it wraps, the oldest quads are still in the array but
      // they are behind the head, so draw the whole used range and let the new quads win
    }
  }

  return {
    layers, emit, flush,
    count: () => layers.asphalt.count + layers.sand.count,
    reset() { for (const L of Object.values(layers)) { L.head = 0; L.used = 0; L.count = 0; L.mesh.visible = false; L.geo.setDrawRange(0, 0); } last.clear(); },
  };
}

// ---------------------------------------------------------------------------
// small geometry helpers
// ---------------------------------------------------------------------------

function mergeGeos(parts) {
  let total = 0;
  const prepared = parts.map(({ geo, matrix }) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    total += g.attributes.position.count;
    return g;
  });
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const hasColor = parts.some(({ geo }) => geo.attributes.color);
  const col = hasColor ? new Float32Array(total * 3) : null;
  let o = 0;
  for (const g of prepared) {
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (col && g.attributes.color) col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// a thin bar between two points - the workhorse for lattice towers and rails
function bar(a, b, w, h) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.BoxGeometry(w, len, h === undefined ? w : h);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  return { geo: g, matrix: m };
}

function box(w, h, d, x, y, z, ry) {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Matrix4();
  if (ry) m.makeRotationY(ry);
  m.setPosition(x, y, z);
  return { geo: g, matrix: m };
}

function cyl(rt, rb, h, seg, x, y, z) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  const m = new THREE.Matrix4().setPosition(x, y, z);
  return { geo: g, matrix: m };
}

// ---------------------------------------------------------------------------
// sky: soft gradient with layered cloud, drawn once into an equirect canvas
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Time of day: four baked presets.
//
// His reference frames are dusk and night - the brightest at a sky luminance of 101, the
// darkest at 4 - and the build could only render one fixed noon. Four presets, each a table
// row, so the sky, the sun, the haze and the fill all move together instead of being tinted
// separately and drifting apart at the horizon.
//
// Every row is baked at load: one sky canvas and one environment map each. Switching is
// then a texture swap and a handful of uniforms - no rebuild, no hitch while driving.
// ---------------------------------------------------------------------------
export const TIME_PRESETS = [
  {
    id: 'dawn',
    sunEl: 0.10, sunAz: -0.95, sunCol: 0xffc48a, sunI: 2.0,
    sky: [[0.00, '#0f203a'], [0.34, '#213753'], [0.62, '#49586d'], [0.80, '#7c7378'],
          [0.90, '#aa8a70'], [0.96, '#bfa287'], [1.00, '#c4b3a0']],
    cloudTop: '255,232,214', cloudBase: '158,136,140', cloudA: 0.62, veil: '236,206,178',
    groundHex: '#a79b87', envGround: ['#a2947d', '#6f5a3f', '#463827'],
    haze: 0x8f8270, fogD: 0.00060,
    hemiSky: 0x93a8c4, hemiGround: 0x6d553d, hemiI: 0.40,
    envI: 0.65, exposure: 0.99,
    disc: [1.0, 0.80, 0.58], discGain: 2.2,
    halo: [1.0, 0.70, 0.44], haloGain: 0.34,
    wash: [1.0, 0.62, 0.36], washGain: 0.12,
    shadowBias: -0.0008, normalBias: 1.2, ortho: 82, stars: 0, night: 0, ridge: 1.00,
  },
  {
    id: 'noon',
    sunEl: 0.46, sunAz: -0.62, sunCol: 0xffd9a4, sunI: 3.5,
    sky: [[0.00, '#12325e'], [0.34, '#1d4d80'], [0.62, '#2f6a9e'], [0.80, '#4b82ae'],
          [0.90, '#7ba0b6'], [0.96, '#b6bfbd'], [1.00, '#ded6c2']],
    cloudTop: '250,250,246', cloudBase: '126,140,158', cloudA: 0.88, veil: '226,220,202',
    groundHex: '#dcd6c6', envGround: ['#cdc3ad', '#8d7350', '#5c4a33'],
    haze: 0xdcd6c6, fogD: 0.00045,
    hemiSky: 0x9dc0e4, hemiGround: 0xb08a5c, hemiI: 0.55,
    envI: 0.85, exposure: 0.98,
    disc: [1.0, 0.90, 0.72], discGain: 2.4,
    halo: [1.0, 0.84, 0.58], haloGain: 0.42,
    wash: [1.0, 0.76, 0.46], washGain: 0.20,
    shadowBias: -0.0009, normalBias: 1.4, ortho: 95, stars: 0, night: 0, ridge: 1.00,
  },
  {
    id: 'dusk',
    // the sun has just gone: a cooler light and a much smaller warm bloom, because the bloom is
    // what paints the sky orange. His dusk frame has no warm bloom in it at all - the sky is
    // neutral grey with the warmth only in the last degrees above the horizon.
    sunEl: 0.075, sunAz: -0.62, sunCol: 0xffcfb4, sunI: 1.8,
    // Dusk is a GREY evening, not an orange one. His dusk frame measures (41,42,43) R-B -2 in
    // the upper sky and (55,57,56) R-B -1 near the horizon: neutral, and brighter toward the
    // horizon. Ours measured R-B +20 at the same luminance - a 22-unit swing toward orange -
    // because the warm takeover started at 0.62 of the gradient and ran to the horizon. The
    // shape (brighter low) was already right; only the hue was wrong. Warmth is kept in the last
    // two stops, where a sunset has it, and everything above them is neutral slate.
    // The cockpit only ever sees the lowest few degrees of sky, and his frame measures THOSE as
    // neutral too - (55,57,56) R-B -1 just above the horizon. So the warmth is confined to the
    // last stop, which is the haze line itself, and the whole visible band is neutral slate.
    sky: [[0.00, '#0d1b35'], [0.34, '#232d47'], [0.62, '#3f4350'], [0.80, '#4a4c50'],
          [0.90, '#555452'], [0.96, '#5e5b56'], [1.00, '#6a655d']],
    cloudTop: '212,206,200', cloudBase: '122,118,120', cloudA: 0.55, veil: '214,208,198',
    groundHex: '#947f66', envGround: ['#8c7459', '#583e26', '#302218'],
    // the haze IS the visible dusk sky: the shader mixes it in over the last few degrees, and
    // the cockpit sees nothing but those, which is why changing the gradient alone moved the
    // cockpit reading by nothing at all. Neutral grey here is what makes the band neutral.
    // the haze has to meet the sky's own horizon luminance or the two seamed: cooling the sky
    // to 106 at the horizon left this at 144 and the audit caught a 27.8 luma step.
    haze: 0x6a6d70, fogD: 0.00055,
    hemiSky: 0x93a9cc, hemiGround: 0x4b4136, hemiI: 0.42,
    envI: 0.38, envNeutral: 0.55, exposure: 1.0,
    disc: [1.0, 0.88, 0.74], discGain: 2.4,
    halo: [0.92, 0.88, 0.86], haloGain: 0.30,
    wash: [0.92, 0.88, 0.84], washGain: 0.09,
    shadowBias: -0.0007, normalBias: 1.0, ortho: 80, stars: 0, night: 0, ridge: 0.85,
  },
  {
    id: 'night',
    sunEl: 0.55, sunAz: -0.35, sunCol: 0xa8c0e0, sunI: 0.34,
    sky: [[0.00, '#020308'], [0.34, '#03050a'], [0.62, '#05070d'], [0.80, '#070a12'],
          [0.90, '#090d16'], [0.96, '#0b111b'], [1.00, '#0e1520']],
    cloudTop: '58,70,90', cloudBase: '22,28,38', cloudA: 0.14, veil: '30,40,54',
    groundHex: '#0e1520', envGround: ['#0a1018', '#070b12', '#04070c'],
    haze: 0x0d131d, fogD: 0.00085,
    hemiSky: 0x2a3f5c, hemiGround: 0x0e1219, hemiI: 0.13,
    envI: 0.22, exposure: 1.10,
    disc: [0.85, 0.92, 1.0], discGain: 1.6,
    halo: [0.60, 0.75, 1.0], haloGain: 0.18,
    wash: [0.45, 0.58, 0.80], washGain: 0.05,
    shadowBias: -0.0006, normalBias: 0.8, ortho: 70, stars: 1, night: 1, ridge: 0.07,
  },
];
const PRESET_INDEX = { dawn: 0, noon: 1, dusk: 2, night: 3 };

function makeSkyTexture(env, preset) {
  const P = preset || TIME_PRESETS[1];
  const W = 1024, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const horizonY = H * 0.5;

  const g = c.createLinearGradient(0, 0, 0, horizonY);
  for (const [t, col] of P.sky) g.addColorStop(t, col);
  c.fillStyle = g;
  c.fillRect(0, 0, W, horizonY);

  // stars are baked into the canvas rather than drawn per frame: they are the one part of
  // the night that costs nothing at run time
  if (P.stars) {
    for (let i = 0; i < 900; i++) {
      const x = hash(i * 1.7 + 0.3) * W;
      const y = hash(i * 5.9 + 1.1) * horizonY * 0.92;
      const a = 0.14 + hash(i * 3.3 + 2.2) * 0.66;
      const r = hash(i * 9.7 + 0.7) > 0.975 ? 1.05 : 0.55;
      c.fillStyle = 'rgba(214,228,255,' + a.toFixed(3) + ')';
      c.beginPath(); c.arc(x, y, r, 0, 6.2832); c.fill();
    }
  }

  if (env) {
    const ge = c.createLinearGradient(0, horizonY, 0, H);
    ge.addColorStop(0, P.envGround[0]);
    ge.addColorStop(0.35, P.envGround[1]);
    ge.addColorStop(1, P.envGround[2]);
    c.fillStyle = ge;
    c.fillRect(0, horizonY, W, H - horizonY);
  } else {
    c.fillStyle = P.groundHex;
    c.fillRect(0, horizonY, W, H - horizonY);
  }

  // ---- clouds: value noise, four octaves, drawn once per preset -----------
  //
  // Painted blobs could not work: at any falloff soft enough to look like cloud they read as
  // smudges, and hard enough to have an edge they read as ellipses. This is noise, so the
  // shapes have structure and their edges are wherever the noise crosses a threshold, which
  // is never a circle. It wraps in x, because the canvas is equirectangular and a seam at
  // u = 0 would be visible exactly where the sky is the subject.
  const clouds = (() => {
    const skyH = horizonY;
    const img = c.createImageData(W, skyH);
    const d = img.data;
    const vnoise = (x, y, cells, seed) => {
      const xi0 = Math.floor(x), yi0 = Math.floor(y);
      const xf = x - xi0, yf = y - yi0;
      const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      const wrap = (i) => ((i % cells) + cells) % cells;
      const h = (i, j) => hash2(wrap(i) + seed * 37.1, j + seed * 11.3);
      const a = h(xi0, yi0), b = h(xi0 + 1, yi0), cc = h(xi0, yi0 + 1), dd = h(xi0 + 1, yi0 + 1);
      return (a * (1 - u) + b * u) * (1 - v) + (cc * (1 - u) + dd * u) * v;
    };
    // five octaves, and the finest one counts for more low down: the band a driver actually
    // sees sits in the last few degrees above the horizon, where the projection smears
    // everything wide, so that is where the small structure has to come from
    const fbm = (x, y, seed, lowBand) => {
      let sum = 0, amp = 0.5, cells = 8, norm = 0;
      for (let o = 0; o < 5; o++) {
        const w = o === 4 ? amp * (1 + 1.6 * lowBand) : amp;
        sum += vnoise((x / W) * cells, (y / skyH) * (cells * skyH / W), cells, seed + o) * w;
        norm += w; amp *= 0.5; cells *= 2;
      }
      return sum / norm;
    };
    const top = P.cloudTop.split(',').map(Number);
    const base = P.cloudBase.split(',').map(Number);
    for (let y = 0; y < skyH; y++) {
      const yf = y / skyH;
      // a deck that lives between the zenith and the horizon, thinning at both ends
      // the driver only ever sees the sky from the horizon up to about 25 degrees, which
      // is the bottom fifth of this canvas: the deck belongs there, not overhead
      const band = smoothstep(yf, 0.10, 0.42) * (1 - smoothstep(yf, 0.93, 1.0));
      for (let x = 0; x < W; x++) {
        const low = smoothstep(yf, 0.45, 0.95);
        // two noise fields at different scales, so the deck has large masses and smaller
        // breaks inside them instead of one even texture across the frame
        const n = fbm(x, y, 3.1, low) * 0.68 + fbm(x * 2.3 + 91, y * 2.3 + 17, 21.4, low) * 0.32;
        const shape = smoothstep(n, 0.465, 0.775);           // the edge: a threshold, not a circle
        const shade = fbm(x + 37, y + 11, 8.7, low);
        let a = shape * band * P.cloudA;
        a *= 0.60 + 0.40 * smoothstep(yf, 0.25, 0.90);      // denser toward the horizon
        const mix = clamp((shade - 0.35) * 1.7, 0, 1);      // lit tops, shaded undersides
        const i = (y * W + x) * 4;
        d[i] = top[0] + (base[0] - top[0]) * (1 - mix);
        d[i + 1] = top[1] + (base[1] - top[1]) * (1 - mix);
        d[i + 2] = top[2] + (base[2] - top[2]) * (1 - mix);
        d[i + 3] = Math.round(clamp(a, 0, 1) * 255);
      }
    }
    return img;
  })();
  {
    const cc = document.createElement('canvas');
    cc.width = W; cc.height = horizonY;
    cc.getContext('2d').putImageData(clouds, 0, 0);
    c.drawImage(cc, 0, 0);
  }

  const veil = c.createLinearGradient(0, horizonY * 0.955, 0, horizonY);
  veil.addColorStop(0, 'rgba(' + P.veil + ',0)');
  veil.addColorStop(1, 'rgba(' + P.veil + ',0.7)');
  c.fillStyle = veil;
  c.fillRect(0, horizonY * 0.955, W, horizonY * 0.045);

  // An environment map tints everything it lights, not just what it reflects. His dusk is a
  // warm sky over cool ground, so the dusk environment is pulled toward neutral and the warmth
  // stays in the sky and the sun, where the eye reads it.
  if (env && P.envNeutral) {
    c.save();
    c.globalCompositeOperation = 'saturation';
    c.globalAlpha = P.envNeutral;
    c.fillStyle = 'rgb(128,128,128)';
    c.fillRect(0, 0, W, H);
    c.restore();
  }

  const t = new THREE.CanvasTexture(cv);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}

// ---------------------------------------------------------------------------
// ground height and colour
// ---------------------------------------------------------------------------

function terrainH(x, z) {
  // graded by distance to the road, not by |x|: the road curves now, so |x| would grade
  // a straight corridor through a bending one.
  const ax = pathNearest(x, z).d;
  const apron = smoothstep(ax, VERGE, VERGE + 20);      // graded flat beside the road
  const mid = smoothstep(ax, 60, 300);
  const far = smoothstep(ax, 220, 1100);
  const n1 = Math.sin(x * 0.021 + z * 0.011) * Math.cos(z * 0.014 - 0.4);
  const n2 = Math.sin(x * 0.0061 - 0.8) * Math.cos(z * 0.0043 + 1.1);
  const n3 = Math.sin((x + z * 0.6) * 0.043 + 2.2);
  const ridge = Math.pow(Math.abs(Math.sin(x * 0.0024 + z * 0.0013 + 0.7)), 2.2);
  let h = 1.6 * smoothstep(ax, VERGE + 1, VERGE + 26);
  h += apron * (2.4 + 2.6 * n1 + 0.7 * n3);
  h += mid * (5.5 * n2 + 3.4 * Math.sin(x * 0.017 - z * 0.009 + 0.6));
  const near = smoothstep(ax, 26, 95);
  h += near * 2.6 * Math.max(0, Math.sin(z * 0.042 + x * 0.017 + 1.3));
  h += far * (16.0 * n2 + 34.0 * ridge);
  return h;
}

// ---------------------------------------------------------------------------
// Landmarks: two buttes on the horizon.
//
// The route is a loop through ground that looks the same every kilometre, so the only thing
// telling a driver where they are in the trip is the number on the HUD. A landmark that grows
// for a minute and a half and then passes gives the drive chapters without a word of
// interface: the butte ahead, alongside, behind. Two of them bookend the middle third.
//
// ONE SWITCH, and the horizon is exactly as it was: set on to false and nothing is built, so
// there is nothing to unpick if the look is wrong.
// ---------------------------------------------------------------------------
export const LANDMARKS = {
  on: true,
  at: [0.34, 0.67],          // fraction of the route's length
  lateral: [520, -470],      // metres off the centreline; positive is the driver's left
  height: [152, 116],
  radius: [128, 100],
  sides: 16,
};

// the butte's tint, driven by daylight: it darkens after sunset so the rock sits a shade
// below the horizon band and reads as a silhouette, instead of being lifted to match it
let landmarkMat = null;
const landmarkTint = (d) => 0.45 + 0.55 * Math.pow(clamp(d, 0, 1), 0.35);

// A cutting is the other half of the same idea: the road does not cross a plain forever, it
// passes through a rise. Two banks, each a steep face at the verge with a crest and a back
// slope that melts into the plain, so the corridor is enclosed for a stretch and then opens.
// Same one switch: on false and the terrain is the flat plain it was.
export const CUTTINGS = {
  on: true,
  at: [0.22, 0.80],          // fraction of the route
  side: [-1, 1],             // which side of the road the bank rises on
  length: [140, 120],        // metres along the road
  height: [12, 15],
  depth: [55, 48],           // metres from the verge to where the bank meets the plain
};

// Traffic. Same discipline as everything else here: a vehicle is a route distance, a lateral
// offset and a speed, and its world position and heading come from pathPlace. Nothing is
// driven along a straight line and nothing is placed visually against the road.
export const TRAFFIC = {
  on: true,
  cars: 16,
  trucks: 8,
  // The other carriageway. Counted separately because a vehicle there is seen from the front,
  // where the thing that reads is the windscreen and the headlamp, not the tail lamp.
  onCars: 8,
  onRigs: 4,
  lane: 2.15,        // metres to the driver's right of the centreline: the near lane, same direction
  carSpeed: [21, 29],   // m/s
  truckSpeed: [15, 20],
  onSpeed: [19, 26],    // their own speed, which is what makes the closing speed look right
  gap: 3.0,          // clear metres a vehicle keeps to the back of the one ahead (plus both lengths)
  fadeM: 150,        // metres over which a vehicle fades in and out at the route seam
  headlamp: true,    // the flare on an oncoming lamp; off leaves the lens lit but flat
  tailFlare: true,  // the red flare on a rear lamp. Built and measured, but at 150 m it does
                     // not lift the lamp, and at 60 m the car body is blown white by the
                     // player's own headlights, so its range behaviour cannot be judged until
                     // the headlight falloff is fixed. Off until then; the lens fix is in.
};

const C_PALE = new THREE.Color(0xf2e2c2);
const C_OCHRE = new THREE.Color(0xd8b487);
const C_GRAVEL = new THREE.Color(0xb9a583);
const C_DARK = new THREE.Color(0x8a7350);

function groundColor(x, z, h, out) {
  // broad tone variation
  const t = 0.5 + 0.5 * Math.sin(x * 0.0072 + 1.1) * Math.cos(z * 0.0051 - 0.7);
  const t2 = 0.5 + 0.5 * Math.sin((x * 0.9 - z * 0.35) * 0.021 + 2.4);
  out.copy(C_PALE).lerp(C_OCHRE, clamp(t * 0.75 + t2 * 0.35, 0, 1));
  // gravel near the graded road corridor
  const ax = Math.abs(x);
  const grav = 1 - smoothstep(ax, 8.5, 26);
  if (grav > 0) out.lerp(C_GRAVEL, grav * 0.6);
  // hollows a touch darker, crests a touch lighter: fakes form without lights
  const shade = clamp(0.5 + h * 0.09, 0, 1);
  out.lerp(C_DARK, (1 - shade) * 0.35);
  const wash = Math.sin(x * 0.011 + z * 0.008) * Math.cos(z * 0.013 - x * 0.006);
  const patch = Math.sin(x * 0.052 + z * 0.031) * Math.sin(z * 0.077 - x * 0.043);
  const fine = Math.sin(x * 0.31 + z * 0.23) * Math.cos(z * 0.27 - x * 0.19);
  if (wash > 0.0) out.lerp(C_PALE, wash * 0.95);        // pale sand drifts
  else out.lerp(C_DARK, -wash * 0.62);                   // darker gravel washes
  if (patch > 0.05) out.lerp(C_PALE, (patch - 0.05) * 0.6);
  if (fine > 0.35) out.lerp(C_DARK, (fine - 0.35) * 0.4);
  if (h > 3) out.lerp(C_PALE, Math.min(0.45, (h - 3) * 0.05));  // high ground reads paler
  out.offsetHSL(0, 0, (shade - 0.5) * 0.06);
  return out;
}

// ---------------------------------------------------------------------------
// road markings (one long strip: edge lines, centre dashes, wheel polish, wear)
// ---------------------------------------------------------------------------

function makeMarkTexture(aniso) {
  const W = 256, H = 1024;                 // 8.4 m wide, 32 m long per tile
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const px = (xm) => ((xm + ROAD_W / 2) / ROAD_W) * W;
  const band = (xm, wm, style) => {
    const w = (wm / ROAD_W) * W;
    c.fillStyle = style;
    c.fillRect(px(xm) - w / 2, 0, w, H);
  };
  // darker polished bands where the wheels run
  for (const x of [-3.0, -1.2, 1.2, 3.0]) band(x, 0.62, 'rgba(0,0,0,0.15)');
  // a slightly lighter strip down the middle of each lane (worn aggregate)
  for (const x of [-2.1, 2.1]) band(x, 1.1, 'rgba(255,255,255,0.05)');

  const paint = (xm, wm, y0, y1, alpha) => {
    const w = Math.max(2, (wm / ROAD_W) * W);
    c.fillStyle = 'rgba(236,232,220,' + alpha + ')';
    c.fillRect(px(xm) - w / 2, y0, w, y1 - y0);
  };
  const mToPx = H / 32;
  paint(-(ROAD_W / 2 - 0.34), 0.16, 0, H, 0.95);
  paint(ROAD_W / 2 - 0.34, 0.16, 0, H, 0.95);
  for (const st of [0, 12, 24]) paint(0, 0.16, st * mToPx, (st + 3.4) * mToPx, 0.9);

  // tar seams and patches
  c.fillStyle = 'rgba(24,22,20,0.22)';
  c.fillRect(0, 4 * mToPx, W, 2);
  c.fillRect(0, 19 * mToPx, W, 2);
  c.fillStyle = 'rgba(30,28,26,0.16)';
  for (let i = 0; i < 6; i++) {
    c.fillRect(hash(i * 3.7) * W, hash(i * 5.1) * H, 30 + hash(i * 7.3) * 90, 10 + hash(i * 9.7) * 30);
  }

  // wear: nibble the paint so the lines look laid down, not drawn
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 6000; i++) {
    c.globalAlpha = Math.random() * 0.5;
    c.beginPath();
    c.arc(Math.random() * W, Math.random() * H, Math.random() * 1.6 + 0.2, 0, 6.283);
    c.fill();
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.repeat.set(1, (ROAD_LEN + 120) / 32);
  return t;
}

// a dry grass tuft, three crossed cards, alpha tested
function makeTuftTexture() {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, S, S);
  c.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x0 = S * 0.5 + (Math.random() - 0.5) * S * 0.22;
    const y0 = S * 0.98;
    const bend = (Math.random() - 0.5) * S * 0.55;
    const len = S * (0.35 + Math.random() * 0.55);
    const g = Math.random();
    c.strokeStyle = g > 0.55
      ? 'rgba(' + (150 + Math.random() * 40 | 0) + ',' + (132 + Math.random() * 30 | 0) + ',' + (78 + Math.random() * 26 | 0) + ',0.95)'
      : 'rgba(' + (104 + Math.random() * 26 | 0) + ',' + (96 + Math.random() * 22 | 0) + ',' + (58 + Math.random() * 18 | 0) + ',0.9)';
    c.lineWidth = 1 + Math.random() * 2.2;
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo(x0 + bend * 0.4, y0 - len * 0.6, x0 + bend, y0 - len);
    c.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

export async function buildWorld(scene, renderer, onProgress) {

  // BOOT STAGE MARKS. The 8.8-second cold boot is one unbroken synchronous task and nobody has
  // ever known where its time goes. These marks cost a performance.now() each and turn it into a
  // named list on the next load, published on window.__BOOT.stages for any harness to read.
  const __t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const __stages = [];
  const mark = (n) => {
    const t = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    __stages.push([n, Math.round(t - __t0)]);
    if (typeof window !== 'undefined' && window.__BOOT) window.__BOOT.stages = __stages.slice();
    return t;
  };
  mark('start');
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loader = new THREE.TextureLoader();
  const group = new THREE.Group();
  const killPropShadows = (g) => g.traverse((o) => { if (o.isInstancedMesh) o.castShadow = false; });
  scene.add(group);
  const step = () => { if (onProgress) onProgress(); };

  // A texture that never fires load or error hangs the whole boot on a promise that can
  // never settle (measured: the bar sat at 11 percent, one step of nine, forever). The
  // deadline was then a FIXED 8 s clock per attempt, and a fixed clock cannot tell a slow
  // pipe from a dead one: on a cold phone load it fired while the bytes were still arriving
  // and the whole boot failed on 'texture timed out' with the bar at 11 percent - two cold
  // failures in three attempts across two builds, on two different textures. The model path
  // got a progress-aware watchdog and it worked; this is the same treatment. The bytes are
  // fetched here rather than through the loader because three's ImageLoader reports no
  // progress at all, so a fixed clock was the only thing it could do.
  const STALL_MS = 8000;    // SILENCE, not elapsed time: every chunk resets it
  const TEX_CAP_MS = 45000; // a trickle that never stops still has to end somewhere
  const fetchBytes = (rawUrl) => new Promise((resolve, reject) => {
    // carry the page's cache-bust token onto the texture URLs too, or a retry re-asks the
    // service worker for the same bytes that just failed
    let url = rawUrl;
    try {
      const cb = new URLSearchParams(location.search).get('cb');
      if (cb && !/[?&]cb=/.test(url)) url += (url.includes('?') ? '&' : '?') + 'cb=' + encodeURIComponent(cb);
    } catch (_) {}
    const t0 = Date.now();
    let settled = false, timer = null;
    const stop = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); fn(v); };
    const arm = () => {
      clearTimeout(timer);
      const cap = Math.max(0, TEX_CAP_MS - (Date.now() - t0));
      timer = setTimeout(() => stop(reject, new Error('no bytes for ' + (STALL_MS / 1000) + ' s')), Math.min(STALL_MS, cap));
    };
    arm();
    fetch(url, { cache: 'default' }).then((res) => {
      if (!res.ok) { stop(reject, new Error('HTTP ' + res.status)); return; }
      const type = res.headers.get('content-type') || 'image/webp';
      const reader = res.body.getReader();
      const chunks = [];
      const pump = () => reader.read().then(({ done, value }) => {
        if (settled) return;
        if (done) { stop(resolve, new Blob(chunks, { type })); return; }
        chunks.push(value);
        // the boot watchdog has to hear this or a slow texture looks exactly like a hang
        if (typeof window !== 'undefined' && window.__noteProgress) window.__noteProgress();
        arm();
        pump();
      }).catch((e) => stop(reject, e));
      pump();
    }).catch((e) => stop(reject, e));
  });

  const load = (url, srgb) => new Promise((resolve, reject) => {
    if (typeof window !== 'undefined') window.__BOOT = Object.assign(window.__BOOT || {}, { tex: url });
    let settled = false;
    const finish = (fn, v) => { if (settled) return; settled = true; fn(v); };
    const attempt = (n) => {
      fetchBytes(url).then((blob) => {
        // the decode stays on the Image path the rest of this build expects: a blob URL into
        // the same TextureLoader keeps wrap, colour space and flip exactly as they were
        const objUrl = URL.createObjectURL(blob);
        loader.load(objUrl, (t) => {
          URL.revokeObjectURL(objUrl);
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = aniso;
          finish(resolve, t);
        }, undefined, (err) => {
          URL.revokeObjectURL(objUrl);
          if (n === 0) { attempt(1); return; }
          finish(reject, err || new Error('texture decode failed: ' + url));
        });
      }).catch((err) => {
        if (n === 0) { attempt(1); return; }
        finish(reject, new Error('texture timed out: ' + url + ' (' + (err && err.message) + ')'));
      });
    };
    attempt(0);
  });

  // A ground texture that fails is a cosmetic loss, not a reason to hand the player an error
  // screen: the boot used to reject on the first texture timeout and land on 'failed' before
  // the truck had even started loading. Fail soft with a flat colour and record which one.
  const softLoad = (url, srgb) => load(url, srgb).catch((err) => {
    if (typeof window !== 'undefined') {
      window.__BOOT = window.__BOOT || {};
      window.__BOOT.texFailed = (window.__BOOT.texFailed || []).concat(url);
    }
    console.warn(err && err.message);
    const cv = document.createElement('canvas');
    cv.width = cv.height = 8;
    const cx = cv.getContext('2d');
    cx.fillStyle = srgb ? '#b9a37e' : '#808080';
    cx.fillRect(0, 0, 8, 8);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = aniso;
    return t;
  });

  const retone = (tex, sat, bright, tint) => {
    const w = tex.image.width || 1024, h = tex.image.height || 1024;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d');
    cx.drawImage(tex.image, 0, 0, w, h);
    // 'saturation' blend with a grey source drops all colour, keeping detail
    cx.globalCompositeOperation = 'saturation';
    cx.fillStyle = '#808080';
    cx.fillRect(0, 0, w, h);
    cx.globalCompositeOperation = 'multiply';
    cx.fillStyle = tint || '#ffffff';
    cx.fillRect(0, 0, w, h);
    // the source photos are dark: lift them so the ground reads as sunlit sand
    cx.globalCompositeOperation = 'lighter';
    cx.globalAlpha = 0.34;
    cx.fillStyle = '#8d8270';
    cx.fillRect(0, 0, w, h);
    cx.globalAlpha = 1;
    cx.globalCompositeOperation = 'source-over';
    const out = new THREE.CanvasTexture(cv);
    out.wrapS = out.wrapT = THREE.RepeatWrapping;
    out.colorSpace = tex.colorSpace;
    out.anisotropy = tex.anisotropy;
    return out;
  };

  const [aspD, aspN, aspA, sandD0, sandN, sandR] = await Promise.all([
    softLoad('./assets/asp_d.webp', true), softLoad('./assets/asp_n.webp', false), softLoad('./assets/asp_a.webp', false),
    softLoad('./assets/sand_d.webp', true), softLoad('./assets/sand_n.webp', false), softLoad('./assets/sand_r.webp', false),
  ]);
  const sandD = retone(sandD0, 1, 1, '#efe4cd');
  // break the asphalt repeat: lay rotated, scaled copies of the photo into one larger sheet
  const compositeSheet = (tex, size, copies, seed) => {
    const cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    const cx = cv.getContext('2d');
    cx.drawImage(tex.image, 0, 0, size, size);
    for (let i = 0; i < copies; i++) {
      const w = size * (0.4 + hash(seed + i * 3.1) * 0.8);
      const h = size * (0.4 + hash(seed + i * 5.7) * 0.8);
      const ox = hash(seed + i * 9.1) * size, oy = hash(seed + i * 11.3) * size;
      cx.save();
      cx.globalAlpha = 0.22 + hash(seed + i * 7.3) * 0.26;
      cx.translate(ox, oy);
      cx.rotate(hash(seed + i * 13.7) * 6.283);
      for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) cx.drawImage(tex.image, dx - w / 2, dy - h / 2, w, h);
      cx.restore();
    }
    for (let i = 0; i < 22; i++) {
      const x = hash(seed + i * 17.3) * size, y = hash(seed + i * 19.1) * size;
      const r = size * (0.08 + hash(seed + i * 21.7) * 0.22);
      const g = cx.createRadialGradient(x, y, 0, x, y, r);
      const dark = hash(seed + i * 23.9) > 0.5;
      g.addColorStop(0, dark ? 'rgba(38,36,34,0.20)' : 'rgba(226,222,214,0.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      cx.fillStyle = g;
      cx.beginPath(); cx.arc(x, y, r, 0, 6.283); cx.fill();
    }
    const out = new THREE.CanvasTexture(cv);
    out.wrapS = out.wrapT = THREE.RepeatWrapping;
    out.colorSpace = tex.colorSpace;
    out.anisotropy = tex.anisotropy;
    return out;
  };
  const aspSheet = compositeSheet(aspD, 1024, 6, 3.7);
  const aspRough = compositeSheet(aspA, 512, 4, 8.3);
  const aspD2 = retone(aspSheet, 1, 1, '#eae5da');
  step(); step(); step(); step(); step(); step(); step();

  mark('sky');
  // ---- sky, sun, haze: four baked presets, one live ----------------------
  //
  // Every sky canvas and every environment map is built here, at load, so a switch costs a
  // texture swap and a handful of uniforms - no rebuild in the middle of driving. The
  // cross-fade samples both skies on the dome only: one extra texture fetch on the sky
  // pixels, no extra draw calls, no extra triangles.
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  // how much daylight each baked sky actually carries: the mean luminance of its upper
  // half, read back off the canvas. This is the perceptual number the interior lights and
  // anything else asking "how dark is it" get, normalised so noon is exactly 1.
  const canvasLuma = (cv) => {
    const w = 64, h = 32;
    const sc2 = document.createElement('canvas');
    sc2.width = w; sc2.height = h;
    const cx2 = sc2.getContext('2d');
    cx2.drawImage(cv, 0, 0, w, h);
    const d = cx2.getImageData(0, 0, w, h >> 1).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) {
      const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
      sum += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
    }
    return sum / (d.length / 4);
  };

  const skyTexes = [], envTexes = [], skyLuma = [];
  // ONE ENVIRONMENT MAP AT LOAD, THE REST IN IDLE TIME. Four PMREM bakes were 5,849 ms of the
  // cold boot on a software rasteriser and a real cost on a phone: `fromEquirectangular` is a
  // full prefilter chain per preset. The player needs exactly one of them to drive, so bake the
  // preset the game starts on, and bake the other three in idle slices AFTER the game is
  // playable. Baking them lazily on the time-of-day switch instead would put seconds of work in
  // the middle of a button press, which reads as a bug.
  const ACTIVE_PRESET = 1;                     // the preset aimSun() below starts the game on
  for (let i = 0; i < TIME_PRESETS.length; i++) { skyTexes.push(null); skyLuma.push(null); envTexes.push(null); }
  // ONE PRESET AT LOAD, THE OTHER THREE IN IDLE TIME - canvas AND environment map together, so a
  // switch never has to build anything and the boot only pays for what the player is looking at.
  const bakeEnv = (i) => {
    if (skyTexes[i] === null) {
      const tex = makeSkyTexture(false, TIME_PRESETS[i]);
      skyTexes[i] = tex;
      skyLuma[i] = canvasLuma(tex.image);
    }
    if (envTexes[i]) return envTexes[i];
    const envCanvas = makeSkyTexture(true, TIME_PRESETS[i]);
    envTexes[i] = pmrem.fromEquirectangular(envCanvas).texture;
    envCanvas.dispose();
    return envTexes[i];
  };
  // a switch to a preset that is not baked yet must not put a null in a uniform: fall back to
  // whatever is baked and let the idle pass fill it in
  const skyOf = (i) => skyTexes[i] || skyTexes[ACTIVE_PRESET];
  const __env0 = performance.now();
  bakeEnv(ACTIVE_PRESET);
  if (typeof window !== 'undefined' && window.__BOOT) window.__BOOT.envBakeMs = +(performance.now() - __env0).toFixed(0);
  // the rest, after the player can drive
  const bakeRest = () => {
    let i = 0;
    const step = () => {
      // NEVER BAKE WHILE THE PLAYER IS MOVING. A 600 ms slice during driving is a dropped frame,
      // and nobody opens the time-of-day control at 80 km/h. Hard skip, re-queue, no throttle.
      const sp = (typeof window !== 'undefined' && window.__truck) ? Math.abs(window.__truck.speed || 0) : 0;
      if (sp > 5) {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(step, { timeout: 8000 });
        else setTimeout(step, 800);
        return;
      }
      while (i < TIME_PRESETS.length) {
        if (i !== ACTIVE_PRESET && !envTexes[i]) { bakeEnv(i); i++; break; }
        i++;
      }
      if (i < TIME_PRESETS.length) {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(step, { timeout: 4000 });
        else setTimeout(step, 400);
      }
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(step, { timeout: 4000 });
    else setTimeout(step, 400);
  };
  if (typeof window !== 'undefined') window.__bakeRestEnv = bakeRest;
  const NOON_LUMA = skyLuma[ACTIVE_PRESET] || 1;

  const sunDir = new THREE.Vector3(0, 1, 0);
  const aimSun = (p) => {
    sunDir.set(Math.cos(p.sunEl) * Math.cos(p.sunAz), Math.sin(p.sunEl),
               Math.cos(p.sunEl) * Math.sin(p.sunAz)).normalize();
  };
  aimSun(TIME_PRESETS[1]);

  scene.fog = new THREE.FogExp2(TIME_PRESETS[1].haze, TIME_PRESETS[1].fogD);

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      skyMap: { value: skyOf(ACTIVE_PRESET) },
      skyMap2: { value: skyOf(ACTIVE_PRESET) },
      mixF: { value: 0 },
      hazeCol: { value: new THREE.Color(TIME_PRESETS[1].haze) },
      sunDir: { value: sunDir },
      discCol: { value: new THREE.Color().setRGB(1.0, 0.90, 0.72) },
      discGain: { value: 2.4 },
      haloCol: { value: new THREE.Color().setRGB(1.0, 0.84, 0.58) },
      haloGain: { value: 0.42 },
      washCol: { value: new THREE.Color().setRGB(1.0, 0.76, 0.46) },
      washGain: { value: 0.20 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D skyMap;
      uniform sampler2D skyMap2;
      uniform float mixF;
      uniform vec3 hazeCol;
      uniform vec3 sunDir;
      uniform vec3 discCol;
      uniform float discGain;
      uniform vec3 haloCol;
      uniform float haloGain;
      uniform vec3 washCol;
      uniform float washGain;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float u = atan(d.z, d.x) * 0.15915494 + 0.5;
        float v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5;
        vec3 col = mix(texture2D(skyMap, vec2(u, v)).rgb,
                       texture2D(skyMap2, vec2(u, v)).rgb, mixF);
        // Reach the haze colour exactly AT the horizon, not five degrees under it: the fogged
        // ground sits in hazeCol from the horizon down, so if the sky is still its own gradient
        // colour on the horizon row the two butt together and draw a hard line across the view.
        float t = smoothstep(0.530, 0.500, v);
        col = mix(col, hazeCol, t);
        float sd = max(dot(d, sunDir), 0.0);
        col += discCol * pow(sd, 260.0) * discGain;     // disc: the sun, or the moon
        col += haloCol * pow(sd, 34.0) * haloGain;      // halo
        col += washCol * pow(sd, 5.0) * washGain;       // wide warm wash
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(3000, 40, 20), skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -1;
  scene.add(skyDome);

  const sun = new THREE.DirectionalLight(0xffd9a4, 3.5);
  sun.position.copy(sunDir).multiplyScalar(140);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -95; sc.right = 95; sc.top = 95; sc.bottom = -95; sc.near = 10; sc.far = 520;
  sun.shadow.bias = -0.0009;
  sun.shadow.normalBias = 1.4;
  sun.shadow.radius = 2;
  scene.add(sun);
  scene.add(sun.target);

  // a little cool fill from the sky side so shadows are not black
  const hemi = new THREE.HemisphereLight(0x9dc0e4, 0xb08a5c, 0.55);
  scene.add(hemi);

  // ---- headlights --------------------------------------------------------
  //
  // The interface, from truck.js: window.__truck.headlights =
  //   { left, right, dir, angle, fullAngle, range, intensity, set(on), setBrake(on) }
  // in truck-local metres, with angle a HALF angle (0.2967 rad = 17 degrees, so the cone is
  // 34 degrees across). It is read every frame; nothing here is baked from it.
  //
  // Two separate jobs, because the lamps only do one of them. The lamp's own glow at
  // intensity 26 with decay 2 is a near-field pool about 10 m out and gone by 48. The long
  // throw is these: our own spotlights with a cookie, aimed down the road, which is what the
  // driver actually sees by at 80 km/h.
  //
  // Both lights are created here at zero intensity and never added or removed: a light
  // appearing at run time changes the light count every material's shader was compiled with,
  // which recompiles every program in the scene in one frame.
  //
  // A light's layers are only tested against the camera in three, never per object, so a
  // light cannot be kept off one object by putting it on a layer. What keeps these off the
  // truck is geometry: the cone opens forward from the bumper, so nothing of the truck is
  // inside it. (Measured: the lamps lit nothing at all while they were on their own layer.)
  const HL = {
    halfAngle: 0.36,          // wider than the interface's 0.2967: a lit pool that only
                              // covers half the road has a traceable edge, a wide dim one does not
    throwM: 130,              // how far down the road we light it
    intensity: 20000,         // our road light, not the lamp's 26. 1500 was measured flat:
                              // 1.24 lux at 10 m, 0.16 at 20 m, and QA's night road read 10.9/10.3/11.9
                              // - no gradient at all, which is what too few candela looks like.
    // 2.0, the physically correct inverse-square falloff, matching the live build. At 1.0 a
    // surface 40 m away got 1500/40 = 37.5 against 0.94 at 2.0, which is why a pale car under
    // the headlights was a white rectangle and why the spotlight's own distance cut landed hard.
    decay: 2.0,
    lamp: { x: 1.06, y: 0.83, z: 2.45 },   // from our own bumper at 2.55 and half width 1.28
  };

  // The cookie: what the light actually paints on the road. A plain spotlight paints an
  // ellipse with a hard edge, which reads as a decal lying on the asphalt. This is soft at
  // the rim, brightest toward the bottom of the cone (the ground just ahead of the bumper)
  // and streaked, so it breaks up on the surface instead of lying flat on it.
  function makeBeamCookie() {
    const S = 128;
    const cv = document.createElement('canvas');
    cv.width = S; cv.height = S;
    const c = cv.getContext('2d');
    const img = c.createImageData(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const u = ((x + 0.5) / S) * 2 - 1, v = ((y + 0.5) / S) * 2 - 1;
        // v runs from the bumper (v = -1) up the road to the aim point (v = 0). The profile
        // is what makes the pool brightest just ahead of the bumper and soft-edged at both
        // ends, instead of an ellipse with a cut rim.
        const w = -v;      // the ground side of the projection: +1 at the bumper, 0 at the aim
        // No boundary anywhere: the sides fall away from the middle of the beam over most of
        // the width, the near end ramps up over the first couple of metres, and the far end is
        // left to the light's own distance window, which fades over tens of metres.
        const side = Math.pow(1 - smoothstep(Math.abs(u), 0.05, 1.0), 1.35);
        const along = smoothstep(w, -1.0, -0.88);
        const fall = clamp(1.0 - 0.62 * smoothstep(w, -0.95, 0.0), 0.38, 1.0);
        const streak = 0.82 + 0.18 * Math.sin(u * 8.0 + v * 2.4) * Math.cos(v * 6.0 - u * 1.7);
        const grain = 0.88 + 0.12 * hash2(x * 1.7, y * 2.3);
        const a = clamp(side * along * fall * streak * grain, 0, 1);
        const i = (y * S + x) * 4;
        const g = Math.round(a * 255);
        img.data[i] = g; img.data[i + 1] = g; img.data[i + 2] = g; img.data[i + 3] = 255;
      }
    }
    c.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = false;
    return t;
  }
  const beamCookie = makeBeamCookie();

  const hlL = new THREE.SpotLight(0xfff0d4, 0, HL.throwM, HL.halfAngle, 0.55, HL.decay);
  const hlR = new THREE.SpotLight(0xfff0d4, 0, HL.throwM, HL.halfAngle, 0.55, HL.decay);
  for (const sp of [hlL, hlR]) {
    sp.castShadow = false;                 // two more shadow maps is the one cost we cannot take
    sp.map = beamCookie;
    scene.add(sp, sp.target);
  }

  // A shell cone was built here first and taken out: at this exposure its silhouette reads as
  // a grey wedge hanging in the air, which is the tell the brief warned about. The beam body
  // comes from the pool the cookie paints on the road instead, which is what the driver sees
  // anyway, and it costs no draw calls at all.


  // ---- the preset blend --------------------------------------------------
  const FADE_M = 70;               // metres of travel the sky takes to cross over
  const FADE_S = 0.6;              // ...or seconds, when a control asks for it
  const cA = new THREE.Color(), cB = new THREE.Color(), cOut = new THREE.Color();
  const lerp = (a, b, t) => a + (b - a) * t;

  let fromI = 1, toI = 1, mix = 1;
  let fadeMode = 0;                // 0 settled, 1 timed (a control), 2 distance
  let fadeT0 = 0, boundaryM = 0, shadowFor = -1, holdStep = -1;
  let nightW = 0;
  let daylightNow = 1;      // 0 night, 1 midday, perceptual: read off the baked sky
  let reflectorMat = null;         // set by the furniture block below
  const reflDay = new THREE.Color(0x3a0a04), reflNight = new THREE.Color(0xff3c18);

  const applyShadow = (pr) => {
    sun.shadow.bias = pr.shadowBias;
    sun.shadow.normalBias = pr.normalBias;
    const o = pr.ortho;
    if (sc.right !== o) {
      sc.left = -o; sc.right = o; sc.top = o; sc.bottom = -o;
      sc.updateProjectionMatrix();
    }
    if (sun.shadow.map) sun.shadow.needsUpdate = true;
  };

  // filled in by the far-ridge block below; applyBlend may run before or after that, so it is
  // declared here and the block seeds its own colour when it is built
  const ridgeMats = [];

  function applyBlend(m) {
    const a = TIME_PRESETS[fromI], b = TIME_PRESETS[toI];
    const t = smoothstep(m, 0, 1);
    const u = skyMat.uniforms;
    u.skyMap.value = skyOf(fromI);
    u.skyMap2.value = skyOf(toI);
    u.mixF.value = t;
    // haze, fog and the sky's own horizon are one value by design: swap them together or
    // the horizon seams
    cOut.set(a.haze).lerp(cB.set(b.haze), t);
    scene.fog.color.copy(cOut);
    u.hazeCol.value.copy(cOut);
    scene.fog.density = lerp(a.fogD, b.fogD, t);
    // The far ridge ring is unlit, so no light in the scene touches it: it kept its baked
    // daylight colours through the night, which is the pale cream band across the horizon that
    // reads as a mountain range still lit by the sun. It rides the preset's own night scalar -
    // 1 at dawn, noon and dusk (so those three are untouched, and the dawn horizon seam stays
    // where the audit wants it) down to 0.07 at night, where the ring is a faint silhouette.
    if (ridgeMats.length) {
      // an explicit tint per preset, not a value derived from anything: dawn and noon are 1.00
      // by their own literal, so the dawn horizon seam cannot move by accident; dusk is 0.62,
      // which brings the ring to the dusk sky's own luminance; night is 0.07.
      const k = lerp(a.ridge === undefined ? 1 : a.ridge, b.ridge === undefined ? 1 : b.ridge, t);
      for (const m of ridgeMats) m.color.setScalar(k);
    }
    // light
    sun.color.copy(cA.set(a.sunCol).lerp(cB.set(b.sunCol), t));
    sun.intensity = lerp(a.sunI, b.sunI, t);
    sunDir.set(Math.cos(lerp(a.sunEl, b.sunEl, t)) * Math.cos(lerp(a.sunAz, b.sunAz, t)),
               Math.sin(lerp(a.sunEl, b.sunEl, t)),
               Math.cos(lerp(a.sunEl, b.sunEl, t)) * Math.sin(lerp(a.sunAz, b.sunAz, t))).normalize();
    hemi.color.copy(cA.set(a.hemiSky).lerp(cB.set(b.hemiSky), t));
    hemi.groundColor.copy(cA.set(a.hemiGround).lerp(cB.set(b.hemiGround), t));
    hemi.intensity = lerp(a.hemiI, b.hemiI, t);
    scene.environmentIntensity = lerp(a.envI, b.envI, t);
    renderer.toneMappingExposure = lerp(a.exposure, b.exposure, t);
    // disc and halo
    u.discCol.value.setRGB(lerp(a.disc[0], b.disc[0], t), lerp(a.disc[1], b.disc[1], t), lerp(a.disc[2], b.disc[2], t));
    u.haloCol.value.setRGB(lerp(a.halo[0], b.halo[0], t), lerp(a.halo[1], b.halo[1], t), lerp(a.halo[2], b.halo[2], t));
    u.washCol.value.setRGB(lerp(a.wash[0], b.wash[0], t), lerp(a.wash[1], b.wash[1], t), lerp(a.wash[2], b.wash[2], t));
    u.discGain.value = lerp(a.discGain, b.discGain, t);
    u.haloGain.value = lerp(a.haloGain, b.haloGain, t);
    u.washGain.value = lerp(a.washGain, b.washGain, t);
    nightW = lerp(a.night, b.night, t);
    // the canvas is a proxy for the rendered sky; this exponent brings it onto the ratio
    // measured off the rendered frames, refitted after the clouds changed: dusk 0.434 of
    // noon, dawn 0.73, night 0.013. His dusk frame is 0.44 of noon, which is the number the
    // cabin lights are matched to.
    daylightNow = clamp(Math.pow(clamp(lerp(skyLuma[fromI], skyLuma[toI], t) / NOON_LUMA, 0, 1), 1.07), 0, 1);
    if (landmarkMat) landmarkMat.color.setScalar(landmarkTint(daylightNow));
    // the two expensive swaps happen at the midpoint, where the light change covers them
    const at = t >= 0.5 ? toI : fromI;
    if (envTexes[at] && scene.environment !== envTexes[at]) scene.environment = envTexes[at];
    if (shadowFor !== at) { applyShadow(TIME_PRESETS[at]); shadowFor = at; }
  }

  function beginFade(i, mode) {
    if (i === toI && mix < 1) return;
    if (i === toI && mix >= 1) return;
    fromI = mix >= 0.5 ? toI : fromI;
    if (mix >= 0.5) mix = 0;
    toI = i;
    fadeMode = mode;
    fadeT0 = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    if (mode === 2) mix = 0;
    applyBlend(mix);
  }

  // the route's length is not known until the road exists further down this function, so
  // the step is read through a function rather than captured here
  const stepMNow = () => (centre[centre.length - 1].dist || ROAD_LEN) / (TIME_PRESETS.length - 1);
  let startIndex = 1;              // noon at 0 m: the opening frame is unchanged
  let travelled = 0, lastAlong = 0;   // distance driven, carried across laps

  const timeOfDay = {
    presets: TIME_PRESETS.map((x) => x.id),
    get stepM() { return stepMNow(); },
    get index() { return toI; },
    get settled() { return mix >= 1; },
    get mix() { return mix; },
    get night() { return nightW; },
    get startIndex() { return startIndex; },
    get travelled() { return travelled; },
    set startIndex(v) { startIndex = clamp(Math.round(v), 0, TIME_PRESETS.length - 1); travelled = 0; },
    // the preset the cycle is on after this many metres, without touching the state: the
    // audit drives a whole lap through this to prove the day comes round
    indexAt(metres) { return (((startIndex + Math.floor(metres / stepMNow())) % TIME_PRESETS.length) + TIME_PRESETS.length) % TIME_PRESETS.length; },
    // a control: fade over FADE_S seconds, or snap
    set(i, opts) {
      const k = typeof i === 'string' ? PRESET_INDEX[i] : i;
      if (!(k >= 0 && k < TIME_PRESETS.length)) return;
      // A PRESET IS A STATE THE PLAYER CHOSE. The idle pass that bakes the other three presets
      // hard-skips above 5 m/s and never runs while the page is busy, so selecting night on a
      // parked truck left it at index 3, night 0, settled false twenty seconds later - and the
      // headlights are driven off nightW, so the lamps were off in the night view. Bake it here.
      if (!envTexes[k]) {
        try { bakeEnv(k); } catch (e) { console.warn('preset bake failed: ' + (e && e.message)); }
      }
      holdStep = Math.floor(travelled / stepMNow());
      if (opts && opts.instant) {
        fromI = toI = k; mix = 1; fadeMode = 0; shadowFor = -1; applyBlend(1);
      } else beginFade(k, 1);
    },
    // the road drives it: the preset steps with trip progress, not on a timer
    updateAlong(along) {
      if (!isFinite(along)) return;
      const st = stepMNow();
      const N = TIME_PRESETS.length;
      const routeLen = st * (N - 1);
      // distance travelled, accumulated across laps: a new lap carries the day forward
      // instead of snapping it back, so the presets keep coming round - noon, dusk, night,
      // dawn, noon - and none of them can become a place the day gets stuck.
      let delta = along - lastAlong;
      if (delta < -200) delta = Math.max(0, routeLen - lastAlong) + along;   // a new lap
      if (delta > 0) travelled += delta;
      lastAlong = along;
      const stepIdx = Math.floor(travelled / st);
      const k = ((startIndex + stepIdx) % N + N) % N;
      // a preset picked by hand holds until the road crosses into the next step, otherwise
      // the distance rule would take it back the same frame and the control would do nothing
      if (holdStep === stepIdx) {
        if (fadeMode === 2) fadeMode = 0;
      } else {
        holdStep = -1;
        if (k !== toI) {
          boundaryM = (k - startIndex) * st;
          beginFade(k, 2);
        }
      }
      if (fadeMode === 2) {
        mix = clamp((travelled - boundaryM) / FADE_M, 0, 1);
        if (mix >= 1) fadeMode = 0;
        applyBlend(mix);
      }
    },
    reset() { travelled = 0; lastAlong = 0; fromI = toI = startIndex; mix = 1; fadeMode = 0; shadowFor = -1; applyBlend(1); },
  };
  applyBlend(1);
  step();
  step();

  mark('ground');
  // ---- ground: non-uniform grid, dense along the road ---------------------
  const ground = (() => {
    const xs = [0];
    const fill = (from, to, s) => { for (let x = from + s; x <= to + 1e-6; x += s) xs.push(x); };
    fill(0, 30, 10);
    fill(30, 70, 4);
    fill(70, 130, 8);
    fill(130, 260, 16);
    fill(260, 600, 40);
    fill(600, 1300, 140);
    fill(1300, 2600, 240);
    const cols = [];
    for (let i = xs.length - 1; i >= 1; i--) cols.push(-xs[i]);
    for (let i = 0; i < xs.length; i++) cols.push(xs[i]);

    const zs = [];
    for (let z = -320; z < 620; z += 10) zs.push(z);
    for (let z = 620; z < 1400; z += 25) zs.push(z);
    for (let z = 1400; z <= 3000; z += 60) zs.push(z);

    const NC = cols.length, NR = zs.length;
    const pos = new Float32Array(NC * NR * 3);
    const col = new Float32Array(NC * NR * 3);
    const uv = new Float32Array(NC * NR * 2);
    const c = new THREE.Color();
    let p = 0, q = 0, r = 0;
    const __g0 = performance.now();
    for (let j = 0; j < NR; j++) {
      const z = zs[j];
      for (let i = 0; i < NC; i++) {
        const x = cols[i];
        const h = terrainH(x, z);
        pos[p] = x; pos[p + 1] = h; pos[p + 2] = z;
        groundColor(x, z, h, c);
        col[p] = c.r; col[p + 1] = c.g; col[p + 2] = c.b;
        uv[q] = x / TILE_SAND; uv[q + 1] = z / TILE_SAND;
        p += 3; q += 2;
      }
    }
    const __g1 = performance.now();
    const idx = [];
    for (let j = 0; j < NR - 1; j++) {
      for (let i = 0; i < NC - 1; i++) {
        const a = j * NC + i, b = a + 1, d = a + NC, e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    }
    const __g2 = performance.now();
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: sandD, normalMap: sandN,
      vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.18,
    });
    const __g3 = performance.now();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.name = 'terrain_ground';
    group.add(mesh);
    // WHICH PART OF THE GROUND IS SLOW: the vertex loop, the index build, the normals, or the
    // material and mesh. Three numbers, printed once, so the 385-microseconds-per-vertex claim
    // gets an owner instead of a hypothesis.
    {
      const d = { verts: NC * NR, cols: NC, rows: NR,
        vertexLoop: Math.round(__g1 - __g0), indexBuild: Math.round(__g2 - __g1),
        normals: Math.round(__g3 - __g2), meshAndMat: Math.round(performance.now() - __g3) };
      if (typeof window !== 'undefined' && window.__BOOT) window.__BOOT.groundDetail = d;
      console.log('GROUND detail ' + JSON.stringify(d) + ' | per vertex '
        + ((d.vertexLoop * 1000) / d.verts).toFixed(1) + ' us');
    }
    return mesh;
  })();
  // bracket the progress tick separately: the stage marks bracket this line too, and if the
  // 5.9 s is here it is the DOM write, not the geometry.
  {
    const __s0 = performance.now();
    step();
    const __s1 = performance.now();
    if (typeof window !== 'undefined' && window.__BOOT) {
      window.__BOOT.stepMs = +((window.__BOOT.stepMs || 0) + (__s1 - __s0)).toFixed(1);
      window.__BOOT.stepLast = +(__s1 - __s0).toFixed(1);
    }
  }

  mark('far_ridges');
  // ---- far ridges: unlit, haze-faded silhouettes that break the horizon ----
  {
    const parts = [];
    const makeRidge = (radius, amp, baseY, seed, tint) => {
      const N = 220;
      const pos = new Float32Array(N * 2 * 3);
      const col = new Float32Array(N * 2 * 3);
      const idx = [];
      const cTop = new THREE.Color(tint);
      const cBot = new THREE.Color(tint).lerp(new THREE.Color(HAZE_HEX), 0.55);
      const vnoise = (t, sd) => {
        const i0 = Math.floor(t), f = t - i0;
        const a0 = hash2(i0, sd), b0 = hash2(i0 + 1, sd);
        const u = f * f * (3 - 2 * f);
        return a0 + (b0 - a0) * u;
      };
      const fbm = (t, sd) => 0.58 * vnoise(t, sd) + 0.28 * vnoise(t * 2.17, sd + 1.7) + 0.14 * vnoise(t * 4.41, sd + 3.1);
      const hArr = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const x = Math.cos(a) * radius;
        const z = Math.sin(a) * radius + ROAD_LEN * 0.5;
        // three scales of noise, with long flat stretches between the peaks
        // 1.35 / 3.9 / 9.7 cycles around the ring held one hump across a 62-degree view,
        // which is a flat line by construction. 7 / 17 / 40 gives the silhouette peaks.
        const big = fbm(a * 7.0 + seed, seed);
        const med = fbm(a * 17.0 + seed * 2.3, seed + 5.9);
        const fine = fbm(a * 40.0 + seed * 4.1, seed + 11.3);
        let prof = Math.max(0, big - 0.34) * 1.9 + med * 0.22 + fine * 0.04;
        if (big < 0.30) prof *= 0.12;                       // flat sections
        prof *= 0.85 + 0.3 * hash2(i * 7, seed);
        hArr[i] = baseY + amp * Math.max(0.05, Math.min(1.1, prof));
        pos[i * 6 + 0] = x; pos[i * 6 + 1] = -60; pos[i * 6 + 2] = z;
        pos[i * 6 + 3] = x; pos[i * 6 + 4] = hArr[i]; pos[i * 6 + 5] = z;
        col[i * 6 + 0] = cBot.r; col[i * 6 + 1] = cBot.g; col[i * 6 + 2] = cBot.b;
        col[i * 6 + 3] = cTop.r; col[i * 6 + 4] = cTop.g; col[i * 6 + 5] = cTop.b;
        const j = (i + 1) % N;
        idx.push(i * 2, i * 2 + 1, j * 2, j * 2, i * 2 + 1, j * 2 + 1);
      }
      for (let pass = 0; pass < 2; pass++) {
        const cp = hArr.slice();
        for (let i = 0; i < N; i++) {
          const a0 = cp[(i - 1 + N) % N], b0 = cp[i], c0 = cp[(i + 1) % N];
          hArr[i] = (a0 + 2 * b0 + c0) * 0.25;
        }
      }
      for (let i = 0; i < N; i++) pos[i * 6 + 4] = hArr[i];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx);
      parts.push(geo);
    };
    // three layers: near, mid, far - each fainter than the last
    // radii in to 1200/1800/2500 and amplitudes to 55/90/130 m so a peak subtends 2.5-3
    // degrees instead of filling the lower sky as a fogged curtain. Radii stay above 1011 m
    // so no layer crosses the road.
    makeRidge(1200, 55, 4, 1.7, 0x3f3a2f);
    makeRidge(1800, 90, 6, 4.3, 0x5a5344);
    makeRidge(2500, 130, 8, 8.1, 0x77705f);
    const merged = mergeGeos(parts.map((geo) => ({ geo, matrix: null })));
    merged.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.95, metalness: 0.0, fog: true });
    ridgeMats.push(mat);
    const m = new THREE.Mesh(merged, mat);
    m.frustumCulled = false;
    m.name = 'ridges_far';
    group.add(m);
  }
  step();

  mark('road');
  // ---- road, shoulders, markings -----------------------------------------
  // ?track=1 swaps the straight desert road for the 8 km test track: same asphalt,
  // same width, no scenery of its own. Everything below reads `centre`, so the ribbon,
  // the verges and the markings all follow the new line.
  const roadLen = (typeof window !== 'undefined' && window.__TRACK) ? 8120 : ROAD_LEN + 120;
  const centre = (typeof window !== 'undefined' && window.__TRACK)
    ? trackCentreline(10)
    : pathCentreline(10);
  // On the straight road the offroad test is |x| > the verge. On the track that is
  // meaningless: after the first 90 degree corner the truck is driving at x = 120 m and
  // would be on sand for the rest of the lap. The track therefore hands the truck a
  // distance-to-centre-line function and the physics asks that instead.
  const centreQuery = (typeof window !== 'undefined' && window.__TRACK)
    ? makeTrackQuery(10)
    : ((x, z) => pathNearest(x, z));
  // SIGNED ROAD FRAME, VALID EVERYWHERE - including off-road, which is where a test needs it most.
  // pathNearest() returns an UNSIGNED distance and roadDeg reads 0 whenever the truck is off the
  // road, so a lane-keeping test had nothing to steer on: 139 of 139 samples offroad and 1.3 km
  // driven straight into the desert. This returns the signed lateral offset and the road's own
  // heading at the nearest centreline point, with no road/off-road distinction at all.
  const roadFrame = (x, z) => {
    const P = pathPts();
    let best = Infinity, bi = 0, bt = 0;
    for (let i = 0; i < P.length - 1; i++) {
      const ax = P[i].x, az = P[i].z, bx = P[i + 1].x, bz = P[i + 1].z;
      const ex = bx - ax, ez = bz - az;
      const L2 = ex * ex + ez * ez || 1;
      let t = ((x - ax) * ex + (z - az) * ez) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const nx = ax + ex * t, nz = az + ez * t;
      const d2 = (x - nx) * (x - nx) + (z - nz) * (z - nz);
      if (d2 < best) { best = d2; bi = i; bt = t; }
    }
    const p = P[bi], q = P[Math.min(P.length - 1, bi + 1)];
    const ex = q.x - p.x, ez = q.z - p.z, L = Math.hypot(ex, ez) || 1;
    const tx = ex / L, tz = ez / L;
    const nx = p.x + ex * bt, nz = p.z + ez * bt;
    // positive is the driver's LEFT, matching pathPlace()'s lateral sign
    const laneOffset = -((x - nx) * tz - (z - nz) * tx);
    return {
      laneOffset,                                   // signed metres from the centreline
      roadHeading: Math.atan2(tx, tz),              // radians, the road's own direction
      alongM: p.dist + (q.dist - p.dist) * bt,
      dist: Math.sqrt(best),
    };
  };
  if (typeof window !== 'undefined') window.__roadFrame = roadFrame;
  const roadWidth = ROAD_W;
  for (const t of [aspD2, aspRough]) t.repeat.set(1, 1);
  aspN.repeat.set(1, 1);

  const roadMat = new THREE.MeshStandardMaterial({
    map: aspD2, normalMap: aspN, roughnessMap: aspRough,
    // 0.88 made the asphalt as matte as the sand beside it, so the road returned the same value
    // as the verge and had no specular lobe of its own. 0.65 gives it one: at dusk the road-near
    // patch goes 46.8 -> 50.3 and the road-far p95 46.2 -> 50.2, with the sky and the ground
    // unmoved (sky 65.0 and desert 44.5 are identical at both values).
    roughness: 0.65, metalness: 0.0, envMapIntensity: 0.12, color: 0xd6d3ce,
    vertexColors: true,
  });
  roadMat.normalScale.set(0.55, 0.55);
  const roadGeo = roadRibbon(centre, -roadWidth / 2, roadWidth / 2, TILE_ROAD, TILE_ROAD, 0.02);
  {
    const pos = roadGeo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const v = 1 + 0.13 * Math.sin(z * 0.021 + x * 0.11) * Math.cos(z * 0.007 - 0.6)
                  + 0.05 * Math.sin(z * 0.13 + x * 0.9);
      col[i * 3] = v; col[i * 3 + 1] = v; col[i * 3 + 2] = v;
    }
    roadGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = true;
  road.name = 'road_surface';
  group.add(road);

  // gravel verge, a touch darker and rougher than the sand, with a worn edge
  const vergeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: sandD, normalMap: sandN, roughnessMap: sandR,
    roughness: 1, metalness: 0, color: 0xffffff, envMapIntensity: 0.15,
  });
  {
    const vw = SHOULDER_W * 1.7;
    const strips = [];
    for (const s of [-1, 1]) {
      const inner = s * (roadWidth / 2), outer = s * (roadWidth / 2 + vw);
      strips.push({ geo: roadRibbon(centre, inner, outer, 7, 7, 0.014), matrix: null });
    }
    const vg = mergeGeos(strips);
    {
      const pos = vg.attributes.position;
      const col = new Float32Array(pos.count * 3);
      // gravel shoulder: a mid tone at the asphalt, sand at the outer edge, with the
      // boundary ragged in COLOUR (two noise terms) and per-vertex tone inside the band
      const cIn = new THREE.Color(0xb5a184), cMid = new THREE.Color(0xcbb99a), cSand = new THREE.Color(0xdccaa6), cTmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const xx = pos.getX(i), zz = pos.getZ(i);
        const d = Math.abs(xx);
        const w = SHOULDER_W * 1.7;
        const tt = Math.min(1, Math.max(0, (d - ROAD_W / 2) / w));
        const rag = Math.sin(zz * 0.9) * 0.35 + Math.sin(zz * 2.7 + 1.3) * 0.2;
        if (tt > 0.72) {
          pos.setX(i, Math.sign(xx) * (d + rag * w * 0.22));
        }
        cTmp.copy(cIn).lerp(cMid, Math.min(1, tt / 0.5));
        // ragged colour boundary: the gravel does not stop on a line
        const edge = (tt - (0.52 + rag * 0.18)) / 0.3;
        if (edge > 0) cTmp.lerp(cSand, Math.min(1, edge));
        // tone noise inside the band so it is not one flat colour
        const n1 = Math.sin(xx * 2.9 + zz * 2.1) * Math.cos(zz * 1.7 - xx * 1.3);
        const n2 = Math.sin(zz * 0.41 + xx * 0.27) * Math.cos(zz * 0.13);
        cTmp.multiplyScalar(1 + n1 * 0.07 + n2 * 0.09);
        col[i * 3] = cTmp.r; col[i * 3 + 1] = cTmp.g; col[i * 3 + 2] = cTmp.b;
      }
      vg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const verge = new THREE.Mesh(vg, vergeMat);
    verge.receiveShadow = true;
    verge.name = 'verge_shoulder';
    group.add(verge);
  }

  const markTex = makeMarkTexture(aniso);
  markTex.repeat.set(1, 1);
  const marks = new THREE.Mesh(
    roadRibbon(centre, -roadWidth / 2, roadWidth / 2, roadWidth, 32, 0.028),
    new THREE.MeshStandardMaterial({
      map: markTex, transparent: true, roughness: 0.8, metalness: 0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    })
  );
  marks.renderOrder = 1;
  marks.name = 'road_marks';
  group.add(marks);
  step();

  mark('scrub');
  // ---- scrub, tufts, rocks ------------------------------------------------
  const contactSpots = [];
  const m4 = new THREE.Matrix4();
  const q4 = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();

  {
    // low bushes
    const bushGeo = new THREE.IcosahedronGeometry(0.62, 0);
    bushGeo.scale(1, 0.62, 1);
    const bushMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, flatShading: true, vertexColors: false });
    const N = 420;
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, N);
    bushes.receiveShadow = true;
    const tint = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const side = hash(i * 2.3) > 0.5 ? 1 : -1;
      const x = side * (ROAD_W / 2 + SHOULDER_W + 1.0 + Math.pow(hash(i * 5.9), 1.6) * 90);
      const z = -60 + hash(i * 3.7) * (ROAD_LEN + 140);
      const s = 0.45 + Math.pow(hash(i * 7.1), 1.4) * 1.5;
      const P = pathPlace(z, x);
      v3.set(P.x, terrainH(P.x, P.z) + s * 0.16, P.z);
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(i * 13.7) * 6.283);
      s3.set(s, s * (0.55 + hash(i * 11.3) * 0.6), s);
      m4.compose(v3, q4, s3);
      bushes.setMatrixAt(i, m4);
      contactSpots.push({ x: P.x, z: P.z, r: s * 1.15 });
      tint.setHSL(0.13 + hash(i * 17.3) * 0.05, 0.20 + hash(i * 19.1) * 0.16, 0.24 + hash(i * 23.7) * 0.12);
      bushes.setColorAt(i, tint);
    }
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    bushes.name = 'scrub_bushes';
    group.add(bushes);
  }

  {
    // dry grass tufts on crossed cards, close to the road where they read
    const tuftTex = makeTuftTexture();
    const cards = [];
    for (let k = 0; k < 2; k++) {
      const g = new THREE.PlaneGeometry(1, 1);
      const mm = new THREE.Matrix4().makeRotationY((k / 2) * Math.PI);
      mm.setPosition(0, 0.5, 0);
      cards.push({ geo: g, matrix: mm });
    }
    const tuftGeo = mergeGeos(cards);
    const tuftMat = new THREE.MeshStandardMaterial({
      map: tuftTex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide,
      roughness: 1, metalness: 0, depthWrite: true,
    });
    const N = 960;
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, N);
    const tint = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const c = i % 210;                                 // 210 clumps, ~5 tufts each
      const side = hash(c * 1.7 + 3.1) > 0.5 ? 1 : -1;
      const cx = side * (ROAD_W / 2 + SHOULDER_W + 0.8 + Math.pow(hash(c * 4.9), 1.25) * 40);
      const cz = -40 + Math.pow(hash(c * 6.1), 1.6) * (ROAD_LEN + 80);   // the whole route, not the first 700 m
      const x = cx + (hash(i * 3.7) - 0.5) * 7.5;
      const z = cz + (hash(i * 5.9) - 0.5) * 7.5;
      const s = 0.35 + Math.pow(hash(i * 8.3), 1.5) * 1.1;
      const P = pathPlace(z, x);
      v3.set(P.x, terrainH(P.x, P.z), P.z);
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(i * 12.1) * 6.283);
      s3.set(s * (0.8 + hash(i * 14.3) * 0.6), s, s);
      m4.compose(v3, q4, s3);
      tufts.setMatrixAt(i, m4);
      tint.setHSL(0.13, 0.10 + hash(i * 21.1) * 0.12, 0.42 + hash(i * 27.7) * 0.16);
      tufts.setColorAt(i, tint);
    }
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    tufts.name = 'grass_tufts';
    group.add(tufts);
  }

  {
    // small stones along the verge
    const pebbleGeo = new THREE.IcosahedronGeometry(0.34, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({ color: 0x7d6d52, roughness: 1, metalness: 0, flatShading: true });
    const N = 820;
    const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, N);
    const tint = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const side = hash(i * 2.9) > 0.5 ? 1 : -1;
      // the 0 to 6 m band beside the shoulder is the strip he sees under his own window, so
      // the stones are biased hard toward it: most land within 4 m of the asphalt edge
      const x = side * (ROAD_W / 2 + 0.15 + Math.pow(hash(i * 5.1), 3.4) * 14);
      const z = -60 + Math.pow(hash(i * 7.7), 1.8) * (ROAD_LEN + 120);   // the whole route, not the first 520 m
      const s = 0.22 + Math.pow(hash(i * 9.3), 2.2) * 1.5;
      const P = pathPlace(z, x);
      v3.set(P.x, terrainH(P.x, P.z) + s * 0.10, P.z);
      q4.setFromEuler(new THREE.Euler(hash(i * 11.1) * 0.7, hash(i * 13.9) * 6.283, hash(i * 15.7) * 0.7));
      s3.set(s, s * 0.75, s);
      m4.compose(v3, q4, s3);
      pebbles.setMatrixAt(i, m4);
      tint.setHSL(0.09 + hash(i * 31.3) * 0.04, 0.12 + hash(i * 33.1) * 0.1, 0.24 + hash(i * 37.7) * 0.16);
      pebbles.setColorAt(i, tint);
    }
    pebbles.instanceMatrix.needsUpdate = true;
    if (pebbles.instanceColor) pebbles.instanceColor.needsUpdate = true;
    pebbles.name = 'ground_pebbles';
    group.add(pebbles);
  }

  {
    // boulder outcrops further out - the rock the desert is made of
    const rockGeo = new THREE.IcosahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a795c, roughness: 0.98, metalness: 0, flatShading: true });
    const N = 140;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, N);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    const tint = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const side = hash(i * 3.3 + 0.7) > 0.5 ? 1 : -1;
      const x = side * (13 + Math.pow(hash(i * 5.7), 2.4) * 260);
      const z = -100 + hash(i * 8.1) * (ROAD_LEN + 220);
      const s = 0.45 + Math.pow(hash(i * 9.9), 3.0) * 2.2;
      const P = pathPlace(z, x);
      v3.set(P.x, terrainH(P.x, P.z) - s * 0.34, P.z);
      q4.setFromEuler(new THREE.Euler(hash(i * 12.7) * 0.6, hash(i * 14.1) * 6.283, hash(i * 16.3) * 0.6));
      s3.set(s * (0.8 + hash(i * 18.1) * 0.5), s * (0.5 + hash(i * 20.3) * 0.5), s * (0.8 + hash(i * 22.9) * 0.5));
      m4.compose(v3, q4, s3);
      rocks.setMatrixAt(i, m4);
      contactSpots.push({ x: P.x, z: P.z, r: s * 1.35 });
      tint.setHSL(0.085 + hash(i * 41.3) * 0.03, 0.16 + hash(i * 43.1) * 0.09, 0.15 + hash(i * 47.9) * 0.09);
      rocks.setColorAt(i, tint);
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    rocks.name = 'ground_rocks';
    group.add(rocks);
  }
  step();

  mark('roadside_furniture');
  // ---- roadside furniture -------------------------------------------------
  // The plan decides where everything stands; the blocks below only turn lists into
  // instances. Every item takes its height from the ground the world draws, never from
  // y = 0, so a grade or a ridge later does not need this block rewritten.
  const plan = furniturePlan(centre);
  const standY = (x, z) => terrainH(x, z);

  // ---- delineator posts: white post + red reflector ------------------------
  {
    const postGeo = new THREE.BoxGeometry(0.11, 0.95, 0.11);
    postGeo.translate(0, 0.475, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.75 });
    const reflGeo = new THREE.BoxGeometry(0.13, 0.15, 0.13);
    reflGeo.translate(0, 0.86, 0);
    const reflMat = new THREE.MeshStandardMaterial({ color: 0xc0331f, roughness: 0.45, emissive: 0x3a0a04 });
    reflectorMat = reflMat;      // the night preset raises these so they read from the cab
    const posts = new THREE.InstancedMesh(postGeo, postMat, plan.posts.length);
    const refl = new THREE.InstancedMesh(reflGeo, reflMat, plan.posts.length);
    posts.castShadow = true;
    let i = 0;
    for (const p of plan.posts) {
      const pp = pathPlace(p.along, p.lateral);
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pp.yaw);
      m4.compose(v3.set(pp.x, standY(pp.x, pp.z), pp.z), q4, s3.set(1, 1, 1));
      posts.setMatrixAt(i, m4);
      refl.setMatrixAt(i, m4);
      i++;
    }
    posts.count = i; refl.count = i;
    posts.instanceMatrix.needsUpdate = true;
    refl.instanceMatrix.needsUpdate = true;
    posts.name = 'sign_posts';
    refl.name = 'sign_reflectors';
    group.add(posts, refl);
  }

  // ---- distance markers: kilometre stone and hectometre post, right side ---
  // The road had none, so a driver had nothing to read distance from.
  {
    // A kilometre stone has to be read from the driver's seat at 80 km/h, not from above:
    // 0.9 m tall, white, with a dark band near the top so it separates from sand at distance.
    const stoneGeo = mergeGeos([box(0.45, 1.05, 0.28, 0, 0.525, 0), box(0.49, 0.18, 0.32, 0, 0.92, 0)]);
    {
      // white body, dark red cap: the two colours read against sand at different distances,
      // and the cap is the part that still registers when the body is only a few pixels
      const pos = stoneGeo.attributes.position;
      const col = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const cap = pos.getY(i) > 0.83;
        col[i * 3] = cap ? 0.30 : 0.82;
        col[i * 3 + 1] = cap ? 0.045 : 0.82;
        col[i * 3 + 2] = cap ? 0.03 : 0.80;
      }
      stoneGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.8 });
    const stones = new THREE.InstancedMesh(stoneGeo, stoneMat, plan.stones.length);
    stones.castShadow = true;
    plan.stones.forEach((p, i) => {
      const pp = pathPlace(p.along, p.lateral);
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pp.yaw);
      m4.compose(v3.set(pp.x, standY(pp.x, pp.z), pp.z), q4, s3.set(1, 1, 1));
      stones.setMatrixAt(i, m4);
    });
    stones.instanceMatrix.needsUpdate = true;

    const hectoGeo = mergeGeos([box(0.11, 0.62, 0.11, 0, 0.31, 0), box(0.13, 0.1, 0.13, 0, 0.5, 0)]);
    const hectoMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.8 });
    const hectos = new THREE.InstancedMesh(hectoGeo, hectoMat, plan.hectos.length);
    plan.hectos.forEach((p, i) => {
      const pp = pathPlace(p.along, p.lateral);
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pp.yaw);
      m4.compose(v3.set(pp.x, standY(pp.x, pp.z), pp.z), q4, s3.set(1, 1, 1));
      hectos.setMatrixAt(i, m4);
    });
    hectos.instanceMatrix.needsUpdate = true;
    stones.name = 'stone_markers';
    hectos.name = 'hectometre_posts';
    group.add(stones, hectos);
  }

  mark('landmarks');
  // ---- landmarks: two buttes on the horizon -------------------------------
  if (LANDMARKS.on) {
    const parts = [];
    for (let k = 0; k < LANDMARKS.at.length; k++) {
      const d = centre[centre.length - 1].dist * LANDMARKS.at[k];
      const pl = pathPlace(d, LANDMARKS.lateral[k]);
      const H = LANDMARKS.height[k], R = LANDMARKS.radius[k], N = LANDMARKS.sides;
      // a butte, not a cone: a wide talus at the bottom, near-vertical sides, a flat cap, and
      // the radius broken up by noise so the silhouette is a rock and not a revolve
      const tiers = [[0.00, 1.00], [0.16, 0.92], [0.42, 0.62], [0.80, 0.50], [1.00, 0.44]];
      const pos = [], col = [], idx = [];
      const c = new THREE.Color();
      for (let t = 0; t < tiers.length; t++) {
        const [hf, rf] = tiers[t];
        for (let i = 0; i < N; i++) {
          const a = (i / N) * Math.PI * 2;
          const wob = 0.78 + 0.44 * hash2(k * 31.7 + i * 3.1, t * 7.3);
          const rr = R * rf * wob;
          const x = pl.x + Math.cos(a) * rr, z = pl.z + Math.sin(a) * rr;
          const y = terrainH(x, z) + H * hf;
          pos.push(x, y, z);
          groundColor(x, z, H * hf, c);              // the terrain's own colour at this spot, so
                                                     // the haze and the fog agree with the land
          c.multiplyScalar(0.88 + 0.18 * hf);        // lifted a fraction with height in its own
                                                     // hue, never toward white: a rock is the same
                                                     // material as the desert it stands in
          if (hf < 0.2) c.lerp(C_DARK, 0.22);        // and darker where it meets the ground
          col.push(c.r, c.g, c.b);
        }
      }
      for (let t = 0; t + 1 < tiers.length; t++) {
        for (let i = 0; i < N; i++) {
          const a0 = t * N + i, a1 = t * N + (i + 1) % N;
          const b0 = (t + 1) * N + i, b1 = (t + 1) * N + (i + 1) % N;
          idx.push(a0, b0, a1, a1, b0, b1);
        }
      }
      // the cap, as a fan from the top ring's first vertex
      const top = (tiers.length - 1) * N;
      for (let i = 1; i + 1 < N; i++) idx.push(top, top + i, top + i + 1);
      parts.push({ pos, col, idx, base: 0 });
    }
    // merged into one geometry so two landmarks cost one draw call, not two
    let vCount = 0, iCount = 0;
    for (const p2 of parts) { p2.base = vCount; vCount += p2.pos.length / 3; iCount += p2.idx.length; }
    const P2 = new Float32Array(vCount * 3), C2 = new Float32Array(vCount * 3);
    const I2 = new Uint32Array(iCount);
    let vo = 0, io = 0;
    for (const p2 of parts) {
      P2.set(p2.pos, vo * 3); C2.set(p2.col, vo * 3);
      for (const v of p2.idx) I2[io++] = v + p2.base;
      vo += p2.pos.length / 3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P2, 3));
    g.setAttribute('color', new THREE.BufferAttribute(C2, 3));
    g.setIndex(new THREE.BufferAttribute(I2, 1));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.14, flatShading: true,
    }));
    m.frustumCulled = false;         // it is on the horizon in every direction that matters
    landmarkMat = m.material;
    landmarkMat.color.setScalar(landmarkTint(daylightNow));
    m.name = 'landmarks';
    group.add(m);
    if (typeof window !== 'undefined') window.__landmarks = { on: true, count: parts.length, tris: iCount / 3 };
  }

  mark('rock_cuttings');
  // ---- rock cuttings: the road passes through a rise -----------------------
  if (CUTTINGS.on) {
    const routeLen = centre[centre.length - 1].dist;
    const edge0 = ROAD_W / 2 + SHOULDER_W + 1.0;
    const prof = (D) => [
      [0.0, -0.30, 0.80],        // the ditch at the foot of the face
      [0.9, 0.25, 0.70],         // the face itself, in its own shadow
      [2.2, 0.95, 0.78],         // still the face, near the top
      [4.6, 1.00, 1.08],         // the crest, catching the light
      [D * 0.45, 0.82, 1.00],    // the back slope
      [D, 0.10, 0.98],           // meeting the plain again
    ];
    const parts = [];
    const c = new THREE.Color();
    for (let k = 0; k < CUTTINGS.at.length; k++) {
      const d0 = routeLen * CUTTINGS.at[k];
      const L = CUTTINGS.length[k], H = CUTTINGS.height[k], D = CUTTINGS.depth[k], sg = CUTTINGS.side[k];
      const P6 = prof(D);
      // the station spacing is irregular on purpose: on a regular 2.5 m grid the crest reads
      // as a row of triangular teeth, because every jitter lands on the same beat. Uneven
      // stations plus a long-wavelength term on the height break the rhythm.
      const st = [0];
      while (st[st.length - 1] < L) {
        st.push(Math.min(L, st[st.length - 1] + 1.5 + 2.8 * hash(k * 7.1 + st.length * 3.7)));
      }
      const stations = st.length - 1;
      const pos = [], col = [], idx = [], rows = [];
      for (let si = 0; si <= stations; si++) {
        const u = st[si] / L;
        const taper = Math.pow(Math.sin(Math.PI * u), 0.6);          // rises, holds, falls away
        const slow = 1 + 0.22 * Math.sin(u * 9.1 + k * 2.3) + 0.12 * Math.sin(u * 21.7 + k);
        const h = H * taper * slow * (0.90 + 0.20 * hash(k * 17.3 + si * 2.7));
        const row = [];
        for (let p = 0; p < P6.length; p++) {
          const off = P6[p][0], hf = P6[p][1], sh = P6[p][2];
          const jitter = (p > 0 && p < 4) ? 3.2 : 0.4;               // broken rock, not a ruled surface
          const lat = sg * (edge0 + off + (hash(k * 31.1 + si * 3.3 + p * 7.7) - 0.5) * jitter);
          const P = pathPlace(d0 + u * L, lat);
          row.push(pos.length / 3);
          pos.push(P.x, terrainH(P.x, P.z) + h * hf, P.z);
          groundColor(P.x, P.z, h * hf, c);
          c.multiplyScalar(sh);
          // horizontal strata: the one thing that makes a cut face read as rock rather than
          // as a sand embankment, and it costs nothing but a hash per vertex
          c.multiplyScalar(0.86 + 0.30 * hash(Math.floor((h * hf) / 1.7) * 5.3 + k * 3.1 + si * 0.7));
          col.push(c.r, c.g, c.b);
        }
        rows.push(row);
      }
      for (let si = 0; si < stations; si++) {
        for (let p = 0; p + 1 < P6.length; p++) {
          const a0 = rows[si][p], a1 = rows[si][p + 1], b0 = rows[si + 1][p], b1 = rows[si + 1][p + 1];
          idx.push(a0, b0, a1, a1, b0, b1);
        }
      }
      parts.push({ pos, col, idx });
    }
    let vCount = 0, iCount = 0;
    for (const p2 of parts) { p2.base = vCount; vCount += p2.pos.length / 3; iCount += p2.idx.length; }
    const P2 = new Float32Array(vCount * 3), C2 = new Float32Array(vCount * 3);
    const I2 = new Uint32Array(iCount);
    let vo = 0, io = 0;
    for (const p2 of parts) {
      P2.set(p2.pos, vo * 3); C2.set(p2.col, vo * 3);
      for (const v of p2.idx) I2[io++] = v + p2.base;
      vo += p2.pos.length / 3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P2, 3));
    g.setAttribute('color', new THREE.BufferAttribute(C2, 3));
    g.setIndex(new THREE.BufferAttribute(I2, 1));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.14,
      flatShading: true, side: THREE.DoubleSide,
    }));
    m.frustumCulled = false;
    m.name = 'cuttings';
    group.add(m);
    if (typeof window !== 'undefined') window.__cuttings = { on: true, count: parts.length, tris: iCount / 3 };
  }

  mark('guardrail_runs');
  // ---- guardrail runs: W-beam on posts ------------------------------------
  // the runs are exported so the truck can collide with them: four barriers, not
  // one per post and not one per rock.
  const barriers = [];
  {
    const railGeo = new THREE.BoxGeometry(0.07, 0.34, 8.1);
    railGeo.translate(0, 0.68, 0);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xbcc0c0, roughness: 0.42, metalness: 0.72 });
    const postGeo = new THREE.BoxGeometry(0.1, 0.85, 0.14);
    postGeo.translate(0, 0.42, 0);
    const gpMat = new THREE.MeshStandardMaterial({ color: 0x8f9496, roughness: 0.65, metalness: 0.5 });
    // a reflector face on every post, on the road side: two triangles each, and it is how the
    // edge of the road is read in the dark. Same material as the delineators, so it glows with
    // the night preset.
    const railReflGeo = new THREE.PlaneGeometry(0.15, 0.11);

    // the runs come from the plan: the drop-side runs the references show, with every end
    // snapped clear of a bend, and any tight bend that had no rail given one
    const runs = plan.runs;
    // The rails follow the path, so a run is a chain of 8 m segments, each carrying its own
    // outward normal. The collision code already understands that shape (it is how the test
    // track's curves work), so one list serves both the mesh and the physics.
    const STEP = 8, off = FURNITURE.railLat;
    const segs = [];
    for (const r of runs) {
      // the last segment is cut to land exactly on the run's end, so a run stops where the
      // plan says it stops and not up to 8 m short of it
      for (let d = r.from; d < r.to - 1e-6; d += STEP) {
        const d2 = Math.min(d + STEP, r.to);
        const a = pathPlace(d, r.side * off), b = pathPlace(d2, r.side * off);
        const ex = b.x - a.x, ez = b.z - a.z;
        const L = Math.hypot(ex, ez) || 1;
        // OUTWARD normal: away from the road, on the side the rail is actually on. The rail sits
        // at lateral side*off along the path's own (-uz, ux), so outward is side*(-uz, ux), and
        // with (ux,uz) = (ex,ez)/L that is (-side*ez/L, side*ex/L). This was inverted for the
        // whole life of the rail, which is what made the truck's resolver push the wrong way.
        segs.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z,
                    nx: -r.side * (ez / L), nz: r.side * (ex / L),
                    mx: (a.x + b.x) / 2, mz: (a.z + b.z) / 2, side: r.side, yaw: Math.atan2(ex, ez) });
      }
    }
    barriers.push(...segs);
    const total = segs.length;
    const rails = new THREE.InstancedMesh(railGeo, railMat, total);
    const gposts = new THREE.InstancedMesh(postGeo, gpMat, total);
    const rrefl = new THREE.InstancedMesh(railReflGeo, reflectorMat, total);
    rails.receiveShadow = true;
    let i = 0;
    for (const g of segs) {
      const gy = standY(g.mx, g.mz);
      const yj = gy - 0.1 + hash(g.mz * 0.37) * 0.06;
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), g.yaw);
      m4.compose(v3.set(g.mx, gy, g.mz), q4, s3.set(1, 1, 1));
      rails.setMatrixAt(i, m4);
      m4.compose(v3.set(g.mx, yj, g.mz), q4, s3.set(1, 1, 1));
      gposts.setMatrixAt(i, m4);
      // the plate sits on the road side of the post, facing the traffic. `nx,nz` is the
      // OUTWARD normal, so the plate takes the opposite of it - this is the consumer that was
      // relying on the old inverted sign, and it is fixed in the same patch as the sign.
      const ix = -g.nx, iz = -g.nz;
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.atan2(ix, iz));
      // on the face of the beam, not the post: a plate behind the W-beam is a plate the
      // driver never sees, which is what the first attempt did
      m4.compose(v3.set(g.mx + ix * 0.07, gy + 0.70, g.mz + iz * 0.07), q4, s3.set(1, 1, 1));
      rrefl.setMatrixAt(i, m4);
      i++;
    }
    rails.count = i; gposts.count = i; rrefl.count = i;
    rails.instanceMatrix.needsUpdate = true;
    gposts.instanceMatrix.needsUpdate = true;
    rrefl.instanceMatrix.needsUpdate = true;
    rails.name = 'guardrail_left';
    gposts.name = 'guardrail_left_posts';
    rrefl.name = 'guardrail_left_reflectors';
    group.add(rails, gposts, rrefl);
  }

  // ---- guardrail on the track's curves ------------------------------------
  // The straight road's runs are four axis-aligned barriers, which the collision code could
  // treat as "x constant between two z values". A curved track cannot be expressed that way,
  // so on ?track=1 the rail is a chain of short segments, each carrying its own outward
  // normal, and the physics pushes along that normal instead of along x.
  if (typeof window !== 'undefined' && window.__TRACK) {
    const railGeo = new THREE.BoxGeometry(0.07, 0.34, 10.4);
    railGeo.translate(0, 0.68, 0);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xbcc0c0, roughness: 0.42, metalness: 0.72 });
    const postGeo = new THREE.BoxGeometry(0.1, 0.85, 0.14);
    postGeo.translate(0, 0.42, 0);
    const gpMat = new THREE.MeshStandardMaterial({ color: 0x8f9496, roughness: 0.65, metalness: 0.5 });
    const STEP = 10;                                   // metres per rail segment
    const off = ROAD_W / 2 + 1.15;                     // the same offset as the desert road
    const segs = [];
    for (let i = 0; i + 1 < centre.length; i++) {
      const a = centre[i], b = centre[i + 1];
      if (b.dist - a.dist > STEP * 1.6) continue;      // the gap between elements
      // left of the centre line is (uz, -ux); the right edge is the mirror of it
      for (const side of [1, -1]) {
        const ax = a.x + side * a.uz * off, az = a.z - side * a.ux * off;
        const bx = b.x + side * b.uz * off, bz = b.z - side * b.ux * off;
        const ex = bx - ax, ez = bz - az;
        const L = Math.hypot(ex, ez) || 1;
        segs.push({ ax, az, bx, bz, nx: -side * (ez / L), nz: side * (ex / L),
                    mx: (ax + bx) / 2, mz: (az + bz) / 2, side });
      }
    }
    barriers.push(...segs);
    const total = segs.length;
    const rails = new THREE.InstancedMesh(railGeo, railMat, total);
    const gposts = new THREE.InstancedMesh(postGeo, gpMat, total);
    // the same reflector plate as the desert road: a route with them and a route without is a
    // bug waiting to be reported
    const trefl = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.15, 0.11), reflectorMat, total);
    rails.receiveShadow = true;
    const m4t = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const sc1 = new THREE.Vector3(1, 1, 1), vp = new THREE.Vector3();
    for (let i = 0; i < total; i++) {
      const g = segs[i];
      const ang = Math.atan2(g.bx - g.ax, g.bz - g.az);
      q.setFromAxisAngle(up, ang);
      vp.set(g.mx, 0, g.mz);
      m4t.compose(vp, q, sc1);
      rails.setMatrixAt(i, m4t);
      m4t.compose(vp, q, sc1);
      gposts.setMatrixAt(i, m4t);
      q.setFromAxisAngle(up, Math.atan2(-g.nx, -g.nz));   // inward: the plate faces the traffic
      vp.set(g.mx - g.nx * 0.07, 0.70, g.mz - g.nz * 0.07);
      m4t.compose(vp, q, sc1);
      trefl.setMatrixAt(i, m4t);
    }
    rails.instanceMatrix.needsUpdate = true;
    gposts.instanceMatrix.needsUpdate = true;
    trefl.instanceMatrix.needsUpdate = true;
    rails.name = 'guardrail_right';
    gposts.name = 'guardrail_right_posts';
    trefl.name = 'guardrail_right_reflectors';
    group.add(rails, gposts, trefl);

    // ---- brake zone marker ------------------------------------------------
    // Built as explicit quads from the centre line, not as a rotated PlaneGeometry: the plane
    // needed rotation.x = -90 and rotation.z = heading, and three.js composes those in Euler
    // order, which put the band edge-on and made it invisible in three chase frames. A quad
    // with its four corners computed from the centre line cannot be oriented wrongly.
    const bandAt = (d, halfLen, width, colour, opacity) => {
      const p = centre.reduce((best, q) => (Math.abs(q.dist - d) < Math.abs(best.dist - d) ? q : best), centre[0]);
      const nx = p.uz, nz = -p.ux;                     // left of the centre line
      const tx = p.ux * halfLen, tz = p.uz * halfLen;  // along it
      const hw = width / 2;
      const g = new THREE.BufferGeometry();
      const v = new Float32Array([
        p.x + nx * hw, 0, p.z + nz * hw,
        p.x - nx * hw, 0, p.z - nz * hw,
        p.x + nx * hw + tx, 0, p.z + nz * hw + tz,
        p.x - nx * hw + tx, 0, p.z - nz * hw + tz,
      ]);
      g.setAttribute('position', new THREE.BufferAttribute(v, 3));
      g.setIndex([0, 1, 2, 2, 1, 3]);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        color: colour, transparent: true, opacity,
        side: THREE.DoubleSide, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      }));
      m.position.y = 0.06;                             // above the ribbon's 0.02
      m.name = 'decal_patches';
      group.add(m);
      return m;
    };
    bandAt(7400, 0.6, ROAD_W, 0xe8dcc0, 0.9);
    for (let k = 0; k < 3; k++) bandAt(7414 + k * 14, 0.35, ROAD_W * 0.55, 0xd8c9a6, 0.55 - k * 0.1);
  }

  mark('wooden_pole_line');
  // ---- wooden pole line with wires (near, gives the eye speed) ------------
  // 18.7 m from the centreline, not 13.7. The pole was never sliced by the near plane (the
  // nearest it comes to the camera is 11.1 m against a 0.4 m near plane); what he saw was a 10 m
  // pole at 13.7 m leaving a 100-degree frame at 16.9 m, magnified by the projection and cut
  // down the middle by the right edge. Moving the line out takes that crossing to 23.1 m, 37%
  // further, about 26% smaller on screen. Wires and contact shadows read the same constant.
  const poleX = -(ROAD_W / 2 + 14.5);
  {
    const poleGeo = mergeGeos([
      cyl(0.115, 0.2, 9.6, 7, 0, 4.8, 0),
      box(2.2, 0.1, 0.12, 0, 8.55, 0),
      box(0.09, 0.22, 0.09, -0.95, 8.72, 0),
      box(0.09, 0.22, 0.09, 0.95, 8.72, 0),
      box(0.09, 0.22, 0.09, 0, 8.72, 0),
    ]);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b5a45, roughness: 0.9 });
    const nPole = Math.floor(ROAD_LEN / 65) + 3;
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, nPole);
    poles.castShadow = true;
    const poleZ = [], poleS = [];
    let pz = -40;
    for (let i = 0; i < nPole; i++) {
      poleZ.push(pz);
      poleS.push(0.92 + hash(i * 4.7) * 0.16);           // poles are not all the same height
      pz += 52 + hash(i * 7.3) * 30;                      // nor evenly spaced
    }
    for (let i = 0; i < nPole; i++) {
      const pp = pathPlace(poleZ[i], poleX);
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pp.yaw + (hash(i * 9.1) - 0.5) * 0.16);
      m4.compose(new THREE.Vector3(pp.x, 0, pp.z), q4, new THREE.Vector3(1, poleS[i], 1));
      poles.setMatrixAt(i, m4);
      contactSpots.push({ x: pp.x, z: pp.z, r: 0.85 });
    }
    poles.instanceMatrix.needsUpdate = true;
    poles.name = 'telegraph_poles';
    group.add(poles);

    const wirePts = [];
    const sagAt2 = (t, h0, h1) => h0 + (h1 - h0) * t - 0.5 * Math.sin(Math.PI * t);
    for (let i = 0; i < nPole - 1; i++) {
      const z0 = poleZ[i], z1 = poleZ[i + 1];
      const h0 = 8.62 * poleS[i], h1 = 8.62 * poleS[i + 1];
      for (const woff of [-0.8, 0.8]) {
        const segs = 6;
        for (let k = 0; k < segs; k++) {
          const t0 = k / segs, t1 = (k + 1) / segs;
          const q0 = pathPlace(z0 + (z1 - z0) * t0, poleX + woff);
          const q1 = pathPlace(z0 + (z1 - z0) * t1, poleX + woff);
          wirePts.push(q0.x, sagAt2(t0, h0, h1), q0.z);
          wirePts.push(q1.x, sagAt2(t1, h0, h1), q1.z);
        }
      }
    }
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
    group.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x4a4239, transparent: true, opacity: 0.5, fog: true })));
  }

  mark('lattice_transmission_pylons');
  // ---- lattice transmission pylons, further out on the far side -----------
  {
    const parts = [];
    const H = 30, b = 3.1, t = 1.05;
    const corner = (y) => {
      const k = 1 - (y / H) * (1 - t / b);
      return [[-b * k, y, -b * k], [b * k, y, -b * k], [b * k, y, b * k], [-b * k, y, b * k]];
    };
    const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
    // legs
    const base = corner(0), top = corner(H);
    for (let i = 0; i < 4; i++) parts.push(bar(V(base[i]), V(top[i]), 0.17));
    // bracing
    const levels = [0, 10, 18, 24, 30];
    for (let l = 0; l < levels.length - 1; l++) {
      const a = corner(levels[l]), c = corner(levels[l + 1]);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        parts.push(bar(V(a[i]), V(c[j]), 0.075));
        parts.push(bar(V(a[j]), V(c[i]), 0.075));
        parts.push(bar(V(a[i]), V(a[j]), 0.075));
      }
    }
    // crossarms
    for (const [y, w] of [[22.5, 9.5], [25.8, 7.4], [29.0, 5.2]]) {
      parts.push(box(w, 0.24, 0.3, 0, y, 0));
      for (const s of [-1, 1]) {
        parts.push(box(0.16, 0.5, 0.16, s * (w / 2 - 0.35), y - 0.3, 0));
        parts.push(bar(new THREE.Vector3(0, y - 5.5, 0), new THREE.Vector3(s * (w / 2 - 0.35), y - 0.35, 0), 0.07));
      }
    }
    const pylonGeo = mergeGeos(parts);
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x8b8880, roughness: 0.85, metalness: 0.35 });
    const N = 6;
    const pylons = new THREE.InstancedMesh(pylonGeo, pylonMat, N);
    pylons.castShadow = true;
    const px = -(ROAD_W / 2 + 62);
    const pylonZ = [];
    let qz = -80;
    for (let i = 0; i < N; i++) { pylonZ.push(qz); qz += 230 + hash(i * 3.9) * 130; }
    for (let i = 0; i < N; i++) {
      const sc = 0.94 + hash(i * 6.1) * 0.12;
      const pp = pathPlace(pylonZ[i], px);
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), pp.yaw);
      m4.compose(new THREE.Vector3(pp.x, 0, pp.z), q4, new THREE.Vector3(1, sc, 1));
      pylons.setMatrixAt(i, m4);
    }
    pylons.instanceMatrix.needsUpdate = true;
    pylons.name = 'power_pylons';
    group.add(pylons);

    // conductors between the towers, sagging
    const pts = [];
    const sagAt = (y0, span, tt) => y0 - Math.sin(Math.PI * tt) * (span * 0.022);
    for (let i = 0; i < N - 1; i++) {
      const z0 = pylonZ[i], z1 = pylonZ[i + 1];
      const span = z1 - z0;
      for (const [off, y] of [[-3.9, 22.4], [3.9, 22.4], [0, 28.9]]) {
        const segs = 8;
        for (let k = 0; k < segs; k++) {
          const a0 = k / segs, a1 = (k + 1) / segs;
          const c0 = pathPlace(z0 + span * a0, px + off);
          const c1 = pathPlace(z0 + span * a1, px + off);
          pts.push(c0.x, sagAt(y, span, a0), c0.z);
          pts.push(c1.x, sagAt(y, span, a1), c1.z);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x4d4740, transparent: true, opacity: 0.42, fog: true })));
  }
  step();

  mark('distance');
  // ---- distance: sheds, silos, a water tower, wind turbines ---------------
  {
    const parts = [];
    const cluster = (cx, cz, n, seed) => {
      for (let i = 0; i < n; i++) {
        const w = 8 + hash(seed + i * 3.1) * 16;
        const d = 8 + hash(seed + i * 5.3) * 14;
        const h = 3.5 + hash(seed + i * 7.7) * 5;
        const lx = cx + (hash(seed + i * 9.1) - 0.5) * 90;
        const lz = cz + (hash(seed + i * 11.3) - 0.5) * 90;
        const PP = pathPlace(lz, lx);
        const x = PP.x, z = PP.z;
        parts.push(box(w, h, d, x, h / 2, z, hash(seed + i * 13.7) * 0.6));
      }
    };
    cluster(180, 520, 7, 1.3);
    cluster(-260, 1180, 9, 4.7);
    cluster(320, 1720, 6, 9.1);
    const shedGeo = mergeGeos(parts);
    const shedMat = new THREE.MeshStandardMaterial({ color: 0xb9b3a4, roughness: 0.95, metalness: 0.05 });
    const sheds = new THREE.Mesh(shedGeo, shedMat);
    sheds.castShadow = true;
    sheds.name = 'farm_sheds';
    group.add(sheds);

    // silos beside the biggest cluster
    const siloParts = [];
    for (let i = 0; i < 4; i++) {
      const sp = pathPlace(1150, -300 + i * 11);
      siloParts.push(cyl(3.2, 3.2, 16, 10, sp.x, 8, sp.z));
      siloParts.push(cyl(0.1, 3.2, 3.4, 10, sp.x, 17.7, sp.z));
    }
    const siloGeo = mergeGeos(siloParts);
    const silos = new THREE.Mesh(siloGeo, new THREE.MeshStandardMaterial({ color: 0xc9c4b6, roughness: 0.9 }));
    silos.castShadow = true;
    silos.name = 'farm_silos';
    group.add(silos);

    // wind turbines - tall, thin, and they read instantly at distance
    const turb = [];
    turb.push(cyl(0.9, 1.8, 52, 8, 0, 26, 0));
    turb.push(box(3.2, 2.2, 2.2, 0, 52.6, 0));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const g = new THREE.BoxGeometry(1.0, 26, 0.35);
      const mm = new THREE.Matrix4().makeRotationZ(a);
      const off = new THREE.Vector3(Math.sin(a) * 13, 52.6 + Math.cos(a) * 13, 0);
      mm.setPosition(off.x, off.y, off.z);
      turb.push({ geo: g, matrix: mm });
    }
    const turbGeo = mergeGeos(turb);
    const turbMat = new THREE.MeshStandardMaterial({ color: 0xdcdcd6, roughness: 0.8 });
    const turbines = new THREE.InstancedMesh(turbGeo, turbMat, 3);
    const spots = [[-620, 380, 0.4], [-760, 1420, 2.1], [700, 960, 1.2]];
    for (let i = 0; i < 3; i++) {
      const [x, z, ry] = spots[i];
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      m4.compose(new THREE.Vector3(x, terrainH(x, z), z), q4, new THREE.Vector3(1, 1, 1));
      turbines.setMatrixAt(i, m4);
    }
    turbines.instanceMatrix.needsUpdate = true;
    turbines.name = 'wind_turbines';
    group.add(turbines);
  }

  mark('kilometre_markers');
  // ---- kilometre markers --------------------------------------------------
  {
    const parts = [box(0.06, 1.0, 0.06, 0, 0.5, 0)];
    const board = new THREE.BoxGeometry(0.62, 0.42, 0.05);
    const mm = new THREE.Matrix4().setPosition(0, 1.2, 0);
    parts.push({ geo: board, matrix: mm });
    const geo = mergeGeos(parts);
    const mat = new THREE.MeshStandardMaterial({ color: 0xf0ece1, roughness: 0.7 });
    const N = 4;
    const marks2 = new THREE.InstancedMesh(geo, mat, N);
    for (let i = 0; i < N; i++) {
      {
        const mp = pathPlace(500 + i * 500, ROAD_W / 2 + 2.6);
        m4.compose(v3.set(mp.x, 0, mp.z), q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), mp.yaw), s3.set(1, 1, 1));
      }
      marks2.setMatrixAt(i, m4);
    }
    marks2.instanceMatrix.needsUpdate = true;
    marks2.name = 'road_marks_extra';
    group.add(marks2);
  }

  mark('end_of_the_road');
  // ---- end of the road ----------------------------------------------------
  {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 32;
    const cx = cv.getContext('2d');
    for (let i = 0; i < 16; i++) {
      cx.fillStyle = i % 2 ? '#e6e0d2' : '#b8331f';
      cx.fillRect(i * 16, 0, 16, 32);
    }
    const stripe = new THREE.CanvasTexture(cv);
    stripe.colorSpace = THREE.SRGBColorSpace;
    const barrier = new THREE.Mesh(
      new THREE.BoxGeometry(ROAD_W + 1.5, 0.34, 0.22),
      new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.6 })
    );
    const endP = pathPlace(ROAD_LEN, 0);
    barrier.position.set(endP.x, 0.95, endP.z);
    barrier.rotation.y = endP.yaw;
    barrier.castShadow = true;
    barrier.name = 'barrier_sign';
    group.add(barrier);
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1, 0.16), new THREE.MeshStandardMaterial({ color: 0x555049, roughness: 0.8 }));
      const lp = pathPlace(ROAD_LEN, s * (ROAD_W / 2 + 0.4));
      leg.position.set(lp.x, 0.5, lp.z);
      leg.rotation.y = lp.yaw;
      leg.name = 'barrier_leg';
      group.add(leg);
    }
  }
  step();

  const sunWorld = new THREE.Vector3();

  mark('traffic');
  // ---- traffic: same-direction vehicles, placed by route distance ----------
  // One InstancedMesh per class, so the whole stream costs two draw calls. A vehicle sits on
  // the route at a distance and a lateral offset, turned to the path's own heading, and the
  // only place it can appear or vanish is the route seam 2 km away, which is past the fog.
  // Nothing closes inside the clear gap of the vehicle ahead, so a fast car cannot drive
  // through a slow rig; the player's truck is the same kind of obstacle once it is on the
  // road. Shading comes from vertex colours baked per box, tinted per instance. The rear
  // lamps are the delineator reflector's own material language: same lens colour, same
  // day-to-night emissive ramp, and the same 3.3x step when the vehicle is held at a stop.
  let traffic = null;
  if (TRAFFIC.on) {
    const mkBox = (w, h, l, y, z, shade, x) => {
      const g = new THREE.BoxGeometry(w, h, l);
      g.translate(x || 0, y, z || 0);
      const n = g.attributes.position.count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = shade; col[i * 3 + 1] = shade; col[i * 3 + 2] = shade; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return { geo: g, matrix: null };
    };
    // A tapered cabin: eight corners, a narrower and shorter top than bottom, so the windscreen
    // rakes back and the rear window rakes forward in two flat cuts instead of a slab with a
    // window painted on it. Flat normals per face, vertex colour per piece, ten triangles.
    const mkWedge = (wB, lB, wT, lT, h, y, zB, zT, shade, frontShade) => {
      const g = new THREE.BufferGeometry();
      const hb = wB / 2, ht = wT / 2, y0 = y, y1 = y + h;
      const b0 = zB / 2, b1 = zB / 2 - lB, t0 = zT / 2, t1 = zT / 2 - lT;
      const V = [
        [-hb, y0, b0], [hb, y0, b0], [hb, y0, b1], [-hb, y0, b1],       // bottom, front then back
        [-ht, y1, t0], [ht, y1, t0], [ht, y1, t1], [-ht, y1, t1],       // top
      ];
      const faces = [
        [0, 1, 5], [0, 5, 4],     // front (windscreen)
        [1, 2, 6], [1, 6, 5],     // right
        [2, 3, 7], [2, 7, 6],     // back (rear window)
        [3, 0, 4], [3, 4, 7],     // left
        [4, 5, 6], [4, 6, 7],     // roof
      ];
      const pos = [], nor = [], col = [], uv = [];
      for (let fi = 0; fi < faces.length; fi++) {
        const f = faces[fi];
        // the front face is the glazing: darker than the paint, so a car coming at you shows a
        // dark raked screen between its headlamps instead of a flat slab of body colour
        const sh = (fi < 2 && frontShade != null) ? frontShade : shade;
        const a = V[f[0]], b = V[f[1]], c = V[f[2]];
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        const L = Math.hypot(nx, ny, nz) || 1; nx /= L; ny /= L; nz /= L;
        for (const vi of f) {
          pos.push(V[vi][0], V[vi][1], V[vi][2]);
          nor.push(nx, ny, nz);
          col.push(sh, sh, sh);
          uv.push(0, 0);
        }
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      return { geo: g, matrix: null };
    };
    // a car: four wheels, shadowed chassis, body, raked cabin, roof. 96 triangles.
    const carGeo = mergeGeos([
      mkBox(0.26, 0.62, 0.62, 0.32, 1.32, 0.10, -0.86), mkBox(0.26, 0.62, 0.62, 0.32, 1.32, 0.10, 0.86),
      mkBox(0.26, 0.62, 0.62, 0.32, -1.32, 0.10, -0.86), mkBox(0.26, 0.62, 0.62, 0.32, -1.32, 0.10, 0.86),
      mkBox(1.60, 0.30, 3.90, 0.52, 0, 0.15),
      mkBox(1.80, 0.62, 4.40, 0.82, 0, 1.00),
      mkWedge(1.68, 2.90, 1.38, 1.55, 0.52, 1.13, 1.35, 0.75, 0.20, 0.09),   // cabin: raked front and back, dark screen
      mkBox(1.40, 0.10, 1.60, 1.66, -0.35, 0.90),                     // roof, narrower than the body
    ]);
    // a rig: six wheels, chassis, cab, screen, trailer. 116 triangles. The cab is a European
    // cabover: the front face rakes back 0.42 m over its height, the roof is 0.17 m narrower
    // than the body, and the windscreen lies on that rake instead of standing proud of it.
    const truckGeo = mergeGeos([
      mkBox(0.30, 0.70, 0.70, 0.35, 0.55, 0.10, -1.02), mkBox(0.30, 0.70, 0.70, 0.35, 0.55, 0.10, 1.02),
      mkBox(0.30, 0.70, 0.70, 0.35, -9.0, 0.10, -1.02), mkBox(0.30, 0.70, 0.70, 0.35, -9.0, 0.10, 1.02),
      mkBox(0.30, 0.70, 0.70, 0.35, -10.5, 0.10, -1.02), mkBox(0.30, 0.70, 0.70, 0.35, -10.5, 0.10, 1.02),
      mkBox(2.20, 0.40, 11.6, 0.56, -4.2, 0.14),
      mkWedge(2.45, 2.35, 2.28, 1.93, 2.30, 0.51, 2.35, 1.51, 1.00),         // cabover cab, body colour throughout
      mkWedge(2.30, 0.12, 2.26, 0.12, 0.72, 2.02, 1.838, 1.576, 0.16),       // windscreen on the rake
      mkBox(2.50, 2.72, 9.90, 1.99, -7.4, 0.94),
    ]);
    const carMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.15 });
    const truckMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.04 });
    const nCars = TRAFFIC.cars + TRAFFIC.onCars, nRigs = TRAFFIC.trucks + TRAFFIC.onRigs;
    const cars = new THREE.InstancedMesh(carGeo, carMat, nCars);
    const rigs = new THREE.InstancedMesh(truckGeo, truckMat, nRigs);
    cars.castShadow = rigs.castShadow = true;
    cars.frustumCulled = rigs.frustumCulled = false;
    // the lamps: one lens box, sized per vehicle by the instance matrix
    const lampGeo = new THREE.BoxGeometry(1, 1, 1);
    // Deep red lens, not the amber-leaning red of the rail reflector: at night the two families
    // of small light sit on the same lines and hue is the only cue that survives distance.
    const LAMP_LENS = 0x8c1008, LAMP_DAY = 0x2a0603, LAMP_NIGHT = 0xff1408;
    const LAMP_DAY_COL = new THREE.Color(LAMP_DAY), LAMP_NIGHT_COL = new THREE.Color(LAMP_NIGHT);
    const lampMat = new THREE.MeshStandardMaterial({ color: LAMP_LENS, roughness: 0.45, emissive: LAMP_DAY });
    const brakeMat = lampMat.clone();
    brakeMat.emissiveIntensity = 3.3;
    // A headlamp is the other half of the same idea: a white lens that carries its own light,
    // on the far carriageway where the vehicle is seen from the front and the screen and the
    // lamp are all there is to see. It gets its own material because emissive is per material,
    // and its own mesh because a warm white lens cannot share a box with a deep red one.
    const HEAD_LENS = 0xd9d3c2, HEAD_DAY = 0x241f16, HEAD_NIGHT = 0xfff0cc;
    const HEAD_DAY_COL = new THREE.Color(HEAD_DAY), HEAD_NIGHT_COL = new THREE.Color(HEAD_NIGHT);
    const headMat = new THREE.MeshStandardMaterial({ color: HEAD_LENS, roughness: 0.30, emissive: HEAD_DAY });
    const nLamps = (nCars + nRigs) * 2;
    const lamps = new THREE.InstancedMesh(lampGeo, lampMat, nLamps);
    const brakes = new THREE.InstancedMesh(lampGeo, brakeMat, nLamps);
    const heads = new THREE.InstancedMesh(lampGeo, headMat, nLamps);
    lamps.frustumCulled = brakes.frustumCulled = heads.frustumCulled = false;
    brakes.count = 0; heads.count = 0;
    // The flare. A headlamp that does not flare is a headlamp nobody believes, and a square box
    // scaled up is a square: one soft disc is drawn once into a canvas and reused as a billboard
    // on every lamp, additive so it adds light rather than painting over the scene.
    let halos = null, haloMat = null, tailHalos = null, tailHaloMat = null;
    if (TRAFFIC.headlamp) {
      const cv = document.createElement('canvas'); cv.width = cv.height = 64;
      const cx2 = cv.getContext('2d');
      const grd = cx2.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0.00, 'rgba(255,250,238,1)');
      grd.addColorStop(0.14, 'rgba(255,242,212,0.92)');
      grd.addColorStop(0.34, 'rgba(255,226,172,0.46)');
      grd.addColorStop(0.62, 'rgba(255,206,134,0.13)');
      grd.addColorStop(1.00, 'rgba(255,196,110,0)');
      cx2.fillStyle = grd; cx2.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(cv);
      haloMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      halos = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), haloMat, nLamps);
      halos.frustumCulled = false;
      halos.count = 0;
      // The same disc in red, for the tail lamps. A bare emissive quad clamps to orange-white at
      // 14 m and falls under the noise floor by 60 m, so the deep red has no payoff at either
      // end; the flare is what carries the pair from 60 to 150 m, and keeping it a separate
      // material is what lets it stay red while the lens goes dim.
      const cv2 = document.createElement('canvas'); cv2.width = cv2.height = 64;
      const cx3 = cv2.getContext('2d');
      const grd2 = cx3.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd2.addColorStop(0.00, 'rgba(255,26,14,1)');
      grd2.addColorStop(0.16, 'rgba(226,12,8,0.90)');
      grd2.addColorStop(0.38, 'rgba(178,6,5,0.40)');
      grd2.addColorStop(0.66, 'rgba(128,3,3,0.11)');
      grd2.addColorStop(1.00, 'rgba(96,2,2,0)');
      cx3.fillStyle = grd2; cx3.fillRect(0, 0, 64, 64);
      tailHaloMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv2), transparent: true,
        opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      tailHalos = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), tailHaloMat, nLamps);
      tailHalos.frustumCulled = false;
      tailHalos.count = 0;
    }
    const bodies = [];
    const routeLen = centre[centre.length - 1].dist;
    let slot = 0;
    // No fleet runs pink cars. The body colour comes from the colours a road actually carries,
    // drawn by hash, instead of a sweep of the whole hue circle: the old sweep put a magenta at
    // h=0.897 s=0.453 l=0.428 - rgb 158,60,121 - which under a warm sun is the dusty pink you saw
    // at 12 m. Saturation is capped at 0.55 and no hue lands in the magenta band.
    const FLEET = [
      [0.00, 0.00, 0.80],   // white
      [0.00, 0.00, 0.62],   // silver
      [0.00, 0.00, 0.34],   // grey
      [0.00, 0.00, 0.12],   // near black
      [0.58, 0.42, 0.28],   // dark blue
      [0.99, 0.55, 0.26],   // dark red
      [0.09, 0.24, 0.54],   // sand
      [0.30, 0.22, 0.28],   // dark green
    ];
    const mk = (mesh, i, kind, vRange, dir, k, n) => {
      const c = new THREE.Color();
      if (kind === 'car') {
        const f = FLEET[Math.min(FLEET.length - 1, Math.floor(hash(i * 7.7 + 0.3) * FLEET.length))];
        c.setHSL(f[0] + (hash(i * 9.1) - 0.5) * 0.02, f[1], f[2] + (hash(i * 11.7) - 0.5) * 0.07);
      } else {
        c.setHSL(0.05 + hash(i * 3.1) * 0.10, 0.04 + hash(i * 5.3) * 0.18, 0.62 + hash(i * 13.1) * 0.24);
      }
      mesh.setColorAt(i, c);
      const rig = kind === 'truck';
      bodies.push({
        mesh, i, kind,
        // +1 is the near lane, driving away from us; -1 is the far lane, coming at us. The two
        // are the same vehicle seen from opposite ends, so the front gets its own lamp geometry.
        dir,
        // one lamp slot per vehicle across both classes: the lamp mesh is shared, so a per-class
        // index would have a rig's lamps land on top of a car's
        lampSlot: bodies.length,
        // front and back are metres from the vehicle's own origin, so the clear gap below is
        // measured bumper to bumper and a car can queue behind a rig without overlapping it
        front: rig ? 1.2 : 2.2,
        back: rig ? 12.35 : 2.2,
        lampX: rig ? 0.98 : 0.72,
        lampY: rig ? 0.90 : 0.86,
        lampZ: rig ? -12.42 : -2.26,   // just proud of the rear face, never inside it
        lampW: rig ? 0.40 : 0.34,
        lampH: rig ? 0.19 : 0.16,
        headX: rig ? 0.90 : 0.66,
        headY: rig ? 0.84 : 0.72,
        headZ: rig ? 1.26 : 2.26,      // just proud of the front face
        headW: rig ? 0.34 : 0.32,
        headH: rig ? 0.16 : 0.14,
        s: (k + 0.5) / n * routeLen + (hash(i * 17.9) - 0.5) * 34,
        v: vRange[0] + hash(i * 19.3) * (vRange[1] - vRange[0]),
        va: 0, gap: Infinity, need: 0,
        lat: dir * TRAFFIC.lane * (1 + (hash(i * 23.1) - 0.5) * 0.14),
        hp: [new THREE.Vector3(), new THREE.Vector3()],
        lp: [new THREE.Vector3(), new THREE.Vector3()],
      });
      slot++;
    };
    for (let i = 0; i < TRAFFIC.cars; i++) mk(cars, i, 'car', TRAFFIC.carSpeed, 1, i, TRAFFIC.cars);
    for (let i = 0; i < TRAFFIC.trucks; i++) mk(rigs, i, 'truck', TRAFFIC.truckSpeed, 1, i, TRAFFIC.trucks);
    for (let i = 0; i < TRAFFIC.onCars; i++) mk(cars, TRAFFIC.cars + i, 'car', TRAFFIC.onSpeed, -1, i, TRAFFIC.onCars);
    for (let i = 0; i < TRAFFIC.onRigs; i++) mk(rigs, TRAFFIC.trucks + i, 'truck', TRAFFIC.onSpeed, -1, i, TRAFFIC.onRigs);
    cars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    rigs.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    lamps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    brakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    heads.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    cars.instanceColor.needsUpdate = true;
    rigs.instanceColor.needsUpdate = true;
    cars.name = 'traffic_cars';
    rigs.name = 'traffic_rigs';
    lamps.name = 'traffic_lamps';
    brakes.name = 'traffic_brakes';
    heads.name = 'traffic_heads';
    group.add(cars, rigs, lamps, brakes, heads);
    if (halos) { halos.instanceMatrix.setUsage(THREE.DynamicDrawUsage); halos.name = 'traffic_head_halos'; group.add(halos); }
    if (tailHalos) { tailHalos.instanceMatrix.setUsage(THREE.DynamicDrawUsage); tailHalos.name = 'traffic_tail_halos'; group.add(tailHalos); }
    const mv = new THREE.Vector3(), mq = new THREE.Quaternion(), ms = new THREE.Vector3(1, 1, 1);
    const lp = new THREE.Vector3(), lq = new THREE.Quaternion(), ls = new THREE.Vector3();
    const hq = new THREE.Quaternion(), hs = new THREE.Vector3(), haloM = new THREE.Matrix4();
    const upY = new THREE.Vector3(0, 1, 0);
    let lastT = 0;
    // The seam at the end of the route is the one place a vehicle can appear or vanish, and it
    // is only 55 percent fogged at noon, so the fog cannot be relied on to hide it. Each vehicle
    // shrinks to nothing over the last TRAFFIC.fadeM of the lap and grows back over the first,
    // which is preset-independent: there is nothing left to see at any hour.
    const fadeK = (s) => Math.min(smoothstep(s, 0, TRAFFIC.fadeM),
                                   1 - smoothstep(s, routeLen - TRAFFIC.fadeM, routeLen));
    const write = (b, brakeSlot) => {
      const P = pathPlace(b.s, b.lat);
      mv.set(P.x, terrainH(P.x, P.z) + 0.02, P.z);
      mq.setFromAxisAngle(upY, P.yaw + (b.dir < 0 ? Math.PI : 0));
      const k = fadeK(b.s);
      ms.set(k, k, k);
      m4.compose(mv, mq, ms);
      b.mesh.setMatrixAt(b.i, m4);
      const lit = b.dir > 0, coming = b.dir < 0;
      for (let j = 0; j < 2; j++) {
        const sx = j ? 1 : -1;
        lq.copy(mq);
        // rear lamps on a vehicle going away from us. The width scale was the loop index and
        // not the fade, which left one lamp of the pair at zero size and let both of them stand
        // at full size while the vehicle itself shrank at the seam. Both are fixed here.
        lp.set(sx * b.lampX, b.lampY, b.lampZ).applyQuaternion(mq).add(mv);
        ls.set(lit ? b.lampW * k : 0, lit ? b.lampH * k : 0, lit ? 0.07 : 0);
        m4.compose(lp, lq, ls);
        lamps.setMatrixAt(b.lampSlot * 2 + j, m4);
        if (lit) b.lp[j].copy(lp);   // world position, so the flare can find the lamp
        if (brakeSlot != null) {
          lp.set(sx * b.lampX, b.lampY, b.lampZ - 0.04).applyQuaternion(mq).add(mv);
          ls.set(b.lampW * 1.06 * k, b.lampH * 1.06 * k, 0.07);
          m4.compose(lp, lq, ls);
          brakes.setMatrixAt(brakeSlot * 2 + j, m4);
        }
        // headlamps on a vehicle coming at us, kept in world space so the flare can find them
        lp.set(sx * b.headX, b.headY, b.headZ).applyQuaternion(mq).add(mv);
        ls.set(coming ? b.headW * k : 0, coming ? b.headH * k : 0, coming ? 0.07 : 0);
        m4.compose(lp, lq, ls);
        heads.setMatrixAt(b.lampSlot * 2 + j, m4);
        if (coming) b.hp[j].copy(lp);
      }
    };
    traffic = {
      count: bodies.length,
      // cars, rigs, rear lenses, brake lenses, head lenses, flare
      calls: (TRAFFIC.headlamp ? 6 : 5) + (TRAFFIC.tailFlare ? 1 : 0),
      meshes: [cars, rigs, lamps, brakes, heads, halos, tailHalos].filter(Boolean),
      // advance every vehicle by the frame's own delta, then write its matrix and its lamps.
      // `playerDist` is the truck's own distance along the route: a vehicle behind it holds
      // back instead of driving through it, and shows its brake lamps while it is held.
      step(nowSec, playerDist, playerOnRoad, camPos) {
        const dt = lastT ? Math.min(0.25, nowSec - lastT) : 0;
        lastT = nowSec;
        // Distance along each vehicle's own direction of travel, so one queue rule serves both
        // carriageways: in the far lane the vehicle ahead is the one further back along s, and
        // the player is never in the way because the player is not on that carriageway.
        const along = (x) => (x.dir > 0 ? x.s : routeLen - x.s);
        for (const b of bodies) {
          const ub = along(b);
          let gap = Infinity, need = 0, vAhead = Infinity;
          for (const o of bodies) {
            if (o === b || o.dir !== b.dir) continue;
            let d = along(o) - ub;
            if (d < 0) d += routeLen;
            const n = o.back + b.front + TRAFFIC.gap;
            if (d - n < gap - need) { gap = d; need = n; vAhead = o.v; }
          }
          if (b.dir > 0 && playerOnRoad && isFinite(playerDist)) {
            let d = playerDist - b.s;
            if (d < 0) d += routeLen;
            const n = 12.0 + b.front + TRAFFIC.gap;    // the player's rig is about as long as ours
            if (d - n < gap - need) { gap = d; need = n; vAhead = 0; }
          }
          b.va = gap < need ? 0 : (gap < need + 26 ? Math.min(b.v, vAhead) : b.v);
          b.gap = gap; b.need = need;
        }
        let brakeN = 0;
        for (const b of bodies) {
          let adv = b.va * dt;
          // a long frame must not carry a vehicle through the gap it is closing on
          if (adv > 0 && b.gap - adv < b.need) adv = Math.max(0, b.gap - b.need);
          b.s += b.dir * adv;
          // modulo, not a conditional add: a body whose s goes more than one route length out
          // of range would keep the excess under the old wrap and sit off the loop for good,
          // which is the shape QA saw as bodies parked at the origin with s near -9000
          b.s = ((b.s % routeLen) + routeLen) % routeLen;
          write(b, b.va === 0 && b.dir > 0 && brakeN < bodies.length ? brakeN++ : null);
        }
        cars.instanceMatrix.needsUpdate = true;
        rigs.instanceMatrix.needsUpdate = true;
        lamps.instanceMatrix.needsUpdate = true;
        brakes.instanceMatrix.needsUpdate = true;
        heads.instanceMatrix.needsUpdate = true;
        brakes.count = brakeN * 2;
        heads.count = nLamps;      // every slot, because a scale of zero is how a slot is unused
        // The flare. A lamp does not need a texture to read at 2 px, but a lamp coming at you
        // does: it opens up as the night comes in and grows as it closes, so a car a kilometre
        // off is a point and a car 30 m off is a light you have to look away from.
        const dark = 1 - clamp((daylightNow - 0.20) / 0.50, 0, 1);   // 0 noon, 0.53 dusk, 1 night
        if (halos) {
          let hn = 0;
          const lit = dark > 0.02 && camPos;
          if (lit) {
            for (const b of bodies) {
              if (b.dir > 0) continue;
              const k = fadeK(b.s);
              if (k <= 0.02) continue;
              for (let j = 0; j < 2; j++) {
                const p = b.hp[j];
                const dist = p.distanceTo(camPos);
                if (dist > 320) continue;
                const near = 1 - Math.min(1, dist / 320);
                const size = (0.85 + 2.35 * near * near) * k;
                haloM.lookAt(camPos, p, upY);   // the plane's +z must face the camera
                hq.setFromRotationMatrix(haloM);
                hs.set(size, size, 1);
                m4.compose(p, hq, hs);
                halos.setMatrixAt(hn++, m4);
              }
            }
          }
          halos.count = hn;
          halos.instanceMatrix.needsUpdate = true;
          haloMat.opacity = 0.92 * dark;
        }
        // The tail flare runs on the tail lamps' own ramp, not on `dark`, so the flare and the
        // lamp can never disagree about whether the light is on. Size is chosen at the far end:
        // 1.0 m at 260 m is about four pixels on the phone's 844 wide frame at 68 degrees, which
        // is the smallest a pair of lamps can be and still read as two, and it opens to 2.2 m
        // by 14 m so a close car is a light rather than a dot.
        if (tailHalos && TRAFFIC.tailFlare) {
          let tn = 0;
          const lit = nightW > 0.02 && camPos;
          if (lit) {
            for (const b of bodies) {
              if (b.dir < 0) continue;
              const k = fadeK(b.s);
              if (k <= 0.02) continue;
              for (let j = 0; j < 2; j++) {
                const p = b.lp[j];
                const dist = p.distanceTo(camPos);
                if (dist > 260) continue;
                // A flare is the optics' point spread, not a physical object, so its apparent
                // size stays roughly constant with distance: 0.010 m per metre of distance is
                // about four pixels at any range. That is what makes a lamp at 150 m a red point
                // instead of nothing, without turning a lamp at 14 m into a blob that washes the
                // lens it belongs to.
                const size = Math.max(0.25, Math.min(2.60, 0.010 * dist)) * k;
                haloM.lookAt(camPos, p, upY);
                hq.setFromRotationMatrix(haloM);
                hs.set(size, size, 1);
                m4.compose(p, hq, hs);
                tailHalos.setMatrixAt(tn++, m4);
              }
            }
          }
          tailHalos.count = tn;
          tailHalos.instanceMatrix.needsUpdate = true;
          tailHaloMat.opacity = 0.78 * nightW;
        }
        // the delineator reflector's own ramp, but a lamp is not a reflector: it carries its
        // own light, so it climbs above the reflector's level as the night comes in
        lampMat.emissive.copy(LAMP_DAY_COL).lerp(LAMP_NIGHT_COL, nightW);
        // 1.40 at night, not 2.60: at 2.60 the lens clamped to (253,83,37), which is the rail
        // reflector's own (253,84,38) to within one unit per channel, so the deep red bought
        // nothing at close range. The flare carries the range now, so the lens only has to be
        // red and readable.
        lampMat.emissiveIntensity = 0.62 + nightW * 0.43;
        brakeMat.emissive.copy(lampMat.emissive);
        brakeMat.emissiveIntensity = lampMat.emissiveIntensity * 3.3;
        headMat.emissive.copy(HEAD_DAY_COL).lerp(HEAD_NIGHT_COL, dark);
        headMat.emissiveIntensity = 0.5 + dark * 2.9;
      },
      bodies,
    };
    for (const b of bodies) { b.va = b.v; write(b, null); }   // first frame, so a frozen harness sees them
    lamps.instanceMatrix.needsUpdate = true;
    heads.instanceMatrix.needsUpdate = true;
    heads.count = nLamps;
    lampMat.emissive.copy(LAMP_DAY_COL).lerp(LAMP_NIGHT_COL, nightW);
    lampMat.emissiveIntensity = 1 + nightW * 1.6;
    brakeMat.emissive.copy(lampMat.emissive);
    brakeMat.emissiveIntensity = lampMat.emissiveIntensity * 3.3;
    const dark0 = 1 - clamp((daylightNow - 0.20) / 0.50, 0, 1);
    headMat.emissive.copy(HEAD_DAY_COL).lerp(HEAD_NIGHT_COL, dark0);
    headMat.emissiveIntensity = 0.5 + dark0 * 2.9;
  }

  // ---- wheel marks ---------------------------------------------------------
  const wheelMarks = buildMarks();
  wheelMarks.layers.asphalt.mesh.name = 'wheel_marks_asphalt';
  wheelMarks.layers.sand.mesh.name = 'wheel_marks_sand';
  group.add(wheelMarks.layers.asphalt.mesh, wheelMarks.layers.sand.mesh);

  killPropShadows(group);

  // ---- contact: a soft dark patch under each prop so it sits in the dirt ----
  if (contactSpots.length) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const cx = cv.getContext('2d');
    const g = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(58,46,30,0.55)');
    g.addColorStop(0.55, 'rgba(58,46,30,0.28)');
    g.addColorStop(1, 'rgba(58,46,30,0)');
    cx.fillStyle = g;
    cx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const quad = new THREE.PlaneGeometry(2, 2);
    quad.rotateX(-Math.PI / 2);
    const decals = new THREE.InstancedMesh(
      quad,
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.85, fog: true }),
      contactSpots.length
    );
    decals.renderOrder = 2;
    for (let i = 0; i < contactSpots.length; i++) {
      const c = contactSpots[i];
      const y = terrainH(c.x, c.z) + 0.025;
      m4.compose(new THREE.Vector3(c.x, y, c.z), new THREE.Quaternion(), new THREE.Vector3(c.r, 1, c.r));
      decals.setMatrixAt(i, m4);
    }
    decals.instanceMatrix.needsUpdate = true;
    decals.name = 'scene_decals';
    group.add(decals);
  }

  // ---- headlights: where they are, and what they paint -------------------
  const UP = new THREE.Vector3(0, 1, 0);
  const hlDir = new THREE.Vector3(0, 0, 1), hlPrev = new THREE.Vector3(), hlTmp = new THREE.Vector3();
  const hlLeft = new THREE.Vector3(), hlRight = new THREE.Vector3(), hlAxis = new THREE.Vector3();
  const hlAim = new THREE.Vector3();
  let hlFromTruck = false, hlNoseClamped = 0;

  // truck-local metres to world: the same convention truck.js uses, forward = (sin yaw,
  // 0, cos yaw), right = (cos yaw, 0, -sin yaw)
  function readHeadlights(truckPos) {
    const tk = (typeof window !== 'undefined') ? window.__truck : null;
    const h = tk && tk.headlights;
    const yaw = (tk && typeof tk.yaw === 'number') ? tk.yaw : 0;
    if (h && h.dir && h.left && h.right) {
      hlFromTruck = true;
      const get = (v, i, k) => (v[i] !== undefined ? v[i] : v[k]);
      // Our own nose, not theirs. The interface's positions come off a cab that runs to
      // z 10.13; our front bumper is at 2.55 (TRACTOR_FRONT in truck.js) and our body half
      // width is 1.28, so the lamps go 0.10 m behind the bumper face and 0.22 m inboard of
      // the flank: +-1.06, 0.83, 2.45. Direction, angle and range are still theirs.
      const raw = get(h.left, 2, 'z');
      if (Math.abs(raw - HL.lamp.z) > 0.5) hlNoseClamped = raw;
      const put = (out, sx) => {
        out.set(sx * HL.lamp.x, HL.lamp.y, HL.lamp.z).applyAxisAngle(UP, yaw).add(truckPos);
        return out;
      };
      put(hlLeft, -1); put(hlRight, 1);
      hlDir.set(get(h.dir, 0, 'x'), get(h.dir, 1, 'y'), get(h.dir, 2, 'z')).applyAxisAngle(UP, yaw).normalize();
      return h;
    }
    hlFromTruck = false;
    hlTmp.copy(truckPos).sub(hlPrev); hlTmp.y = 0;
    if (hlTmp.lengthSq() > 1e-5) hlDir.copy(hlTmp).normalize();
    hlPrev.copy(truckPos);
    hlAxis.set(hlDir.z, 0, -hlDir.x).normalize();
    hlLeft.copy(truckPos).addScaledVector(hlAxis, -1.06); hlLeft.y = truckPos.y + 0.83;
    hlRight.copy(truckPos).addScaledVector(hlAxis, 1.06); hlRight.y = truckPos.y + 0.83;
    return null;
  }

  function updateHeadlights(truckPos) {
    const h = readHeadlights(truckPos);
    const half = (h && h.angle) || HL.halfAngle;
    const lampRange = (h && h.range) || 48;
    const gain = nightW * HL.intensity;
    hlL.intensity = gain; hlR.intensity = gain;
    hlL.angle = hlR.angle = half;
    // aim down the road, not at the sky: the axis drops so the lit pool runs from the bumper
    // out to the end of the throw instead of pointing level and lighting nothing
    hlAim.copy(truckPos).addScaledVector(hlDir, HL.throwM * 0.75);
    hlAim.y = truckPos.y + 0.05;
    for (let i = 0; i < 2; i++) {
      const sp = i ? hlR : hlL, pos = i ? hlRight : hlLeft;
      sp.position.copy(pos);
      sp.target.position.copy(hlAim);
      sp.target.updateMatrixWorld();
      sp.distance = Math.max(HL.throwM, lampRange);
    }
    if (reflectorMat) reflectorMat.emissive.copy(reflDay).lerp(reflNight, nightW);
  }

  // measurement hook for QA: base-geometry triangles per mesh, shadow casters, world total.
  // call window.__worldStats() in the page console; __worldGroup is the group itself.
  if (typeof window !== 'undefined') {
    window.__worldGroup = group;
    window.__worldRoad = () => ({ segments: ROAD_SEGMENTS, width: roadWidth, centre,
      length: centre[centre.length - 1].dist });
    window.__worldMarks = wheelMarks;      // QA hook: the mark system, for the harness
    // QA hook: the furniture plan for either route, so test/furniture-audit.js can check the
    // layout without a camera and without the meshes
    window.__furnitureCentre = (route) => (route === 'track' ? trackCentreline(10) : pathCentreline(10));
    window.__furniturePlan = (route) => furniturePlan(window.__furnitureCentre(route));
    window.__furniturePlanHere = () => plan;
    window.__timeOfDay = () => ({ presets: timeOfDay.presets, index: toI, mix, nightW,
      stepM: stepMNow(), startIndex, travelled, fadeMode, sunElevation: daylightNow,
      headlights: hlFromTruck ? 'truck' : 'stand-in' });
    window.__setTimePreset = (i, instant) => timeOfDay.set(i, { instant: !!instant });
    window.__timeOfDayApi = timeOfDay;
    window.__hlIntensity = (v) => { HL.intensity = v; };      // QA: 0 measures night with no lamps
    window.__lightStats = () => ({
      sunI: sun.intensity, sunCol: '#' + sun.color.getHexString(),
      sunEl: Math.asin(clamp(sunDir.y, -1, 1)), fog: '#' + scene.fog.color.getHexString(),
      fogD: scene.fog.density, hemiI: hemi.intensity, exposure: renderer.toneMappingExposure,
      envIsTarget: !!envTexes[toI] && scene.environment === envTexes[toI], nightW,
      headlights: [hlL.intensity, hlR.intensity], hlNoseClamped,
      sunElevation: daylightNow, skyLuma: skyLuma.slice(),
    });
    window.__worldStats = () => {
      const rows = []; let total = 0, casters = 0;
      group.traverse((o) => {
        const g = o.geometry;
        if (!g || !g.attributes || !g.attributes.position) return;
        const base = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        const n = o.isInstancedMesh ? base * o.count : base;
        total += n; if (o.castShadow) casters++;
        rows.push({
          kind: o.isInstancedMesh ? 'instanced' : 'mesh',
          instances: o.isInstancedMesh ? o.count : 1,
          perInstance: Math.round(base),
          triangles: Math.round(n),
        });
      });
      rows.sort((a, b) => b.triangles - a.triangles);
      return { worldTriangles: Math.round(total), shadowCasters: casters, meshes: rows };
    };
  }


  // ---- skid marks ---------------------------------------------------------
  // The mark system above is complete - ring-buffered quads, two surfaces, a taper at each end
  // of a run - and nothing ever called it, so no mark has ever been drawn. It reads the truck
  // itself, which means the integrator needs no new call and truck.js is untouched: the marks
  // follow whatever the physics already says, at the wheels that are actually there.
  const _mp = new THREE.Vector3();
  function marksFromTruck(truckPos, q) {
    const tk = (typeof window !== 'undefined') ? window.__truck : null;
    if (!tk || !tk.wheels || !tk.wheels.length || !tk.pos) return;
    const spd = Math.abs(tk.speed || 0);
    const acc = tk.accel || 0;
    const lat = q && typeof q.d === 'number' && isFinite(q.d) ? q.d : 99;
    const onRoad = lat <= roadWidth / 2 + 0.5;
    const surface = onRoad ? 'asphalt' : 'sand';
    // what makes a mark: the tyre sliding sideways, a locked wheel under a hard stop, or a drive
    // wheel spinning up - and on sand a spinning wheel digs at a quarter of the acceleration a
    // locked one needs on asphalt
    const slide = Math.max(0, Math.min(1, tk.slide || 0));
    // a loaded 40 t truck at 0.24 g is stopping hard; below that the tyres are rolling
    const brakeLock = Math.max(0, Math.min(1, (-acc - 2.4) / 3.2));
    // The driveline does not simulate wheelspin (no wheel inertia), so a spinning wheel cannot
    // be read from the physics. On sand it is read from the truck working hard at low speed
    // instead, which is what actually digs a furrow: a loaded rig pulling away on a loose
    // surface leaves a mark whether or not the tyre is actually slipping.
    const spinUp = onRoad
      ? Math.max(0, Math.min(1, (acc - 1.0) / 1.6)) * 0.35
      : Math.max(0, Math.min(1, (acc - 0.25) / 0.9)) * (spd < 9 ? 1 : 0.25);
    let slip = Math.max(slide, brakeLock, spinUp);
    if (spd < 0.6) slip *= 0.3;              // a stationary truck does not draw
    if (slip < 0.06) return;
    const strength = Math.min(1, 0.35 + 0.65 * slip);
    const fx = Math.sin(tk.yaw || 0), fz = Math.cos(tk.yaw || 0);
    let drew = false;
    for (let i = 0; i < tk.wheels.length; i++) {
      const w = tk.wheels[i];
      if (!w || !w.node) continue;
      w.node.getWorldPosition(_mp);
      // the steered axle scrubs, it does not lay rubber; everything behind the front axle marks
      if ((_mp.x - tk.pos.x) * fx + (_mp.z - tk.pos.z) * fz > 0.4) continue;
      wheelMarks.emit({ id: 'w' + i, x: _mp.x, z: _mp.z, yaw: tk.yaw || 0,
        halfWidth: 0.16, slip, strength, surface });
      drew = true;
    }
    if (drew) wheelMarks.flush();
    marksDebug = { slip: +slip.toFixed(3), acc: +acc.toFixed(2), surface, marked: drew };
  }
  let marksDebug = null;

  const api = {
    sun, sunDir, horizon: HAZE,
    road: { segments: ROAD_SEGMENTS, width: roadWidth, centre },
    furniture: plan,
    barriers,
    centreQuery,
    roadFrame,          // (x, z) -> { laneOffset, roadHeading, alongM, dist }, valid off-road too
    marks: wheelMarks,
    get marksDebug() { return marksDebug; },
    traffic,
    // RESTORED, NOT ADDED: the lane's world.js dropped this line and it is the contract the HUD's
    // route map reads the route through. The build gate fails without it (build.sh greps for this
    // exact comment), which is how it was caught rather than shipped - the third time a lane file
    // cumulative on an older base has silently reverted it.
    pathPlace,          // (along, lateral) -> { x, z, yaw }; the HUD map reads the route through this
    update(truckPos, camPos) {
      // progress along the route, derived here so the integrator keeps calling the update it
      // already calls; a control can also drive it through timeOfDay.set()
      const q = centreQuery(truckPos.x, truckPos.z);
      if (q && isFinite(q.dist)) timeOfDay.updateAlong(q.dist);
      if (fadeMode === 1) {
        const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
        mix = clamp((now - fadeT0) / FADE_S, 0, 1);
        if (mix >= 1) fadeMode = 0;
        applyBlend(mix);
      }
      sunWorld.copy(truckPos).addScaledVector(sunDir, 140);
      sun.position.copy(sunWorld);
      sun.target.position.copy(truckPos);
      sun.target.updateMatrixWorld();
      if (camPos) skyDome.position.copy(camPos);
      updateHeadlights(truckPos);
      if (traffic) traffic.step((typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000,
        q && isFinite(q.dist) ? q.dist : null, !!(q && typeof q.d === 'number' && q.d < 3.6),
        camPos || null);
      marksFromTruck(truckPos, q);
    },
    timeOfDay,
    // 0 is night, 1 is midday, and dusk falls where the picture says it does. Not the
    // sun's own angle: a low sun still lights a desert hard, and the eye reads his dusk
    // frames as roughly a third of noon, not as a tenth. The interior lights want that.
    get sunElevation() { return daylightNow; },
    get daylight() { return daylightNow; },
    lights: { sun, hemi },
    dispose() {
      pmrem.dispose();
      for (const t of skyTexes) t.dispose();
      for (const t of envTexes) if (t) t.dispose();
      ground.geometry.dispose();
    },
  };
  if (typeof window !== 'undefined') { window.__world = api; window.__traffic = traffic ? { on: true, count: traffic.count, calls: traffic.calls } : { on: false }; }
  return api;
}
