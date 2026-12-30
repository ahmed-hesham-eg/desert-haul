// The 8 km test track. Same asphalt as the desert road, no new materials and no scenery
// of its own: it exists so the physics can be measured on corners of known radius.
//
import { ROAD_W, SHOULDER_W } from './road.js';

// Layout (8000 m, dead flat):
//   800   start straight   - get up to speed
//   188.5 wide  R120  90   - taken at about 90 km/h
//   700   straight
//   15.7  tight R10   90   - full lock, turning radius
//   600   straight
//   70.7  medium R45  90
//   5025  long straight    - top speed
//   600   braking zone     - top speed to a standstill
// the test track is the same asphalt as the desert road: one definition, in road.js
const WIDTH = ROAD_W;
const SHOULDER = SHOULDER_W;

const ELEMENTS = [
  { type: 'straight', len: 800, label: 'start' },
  { type: 'arc', r: 120, deg: 90, label: 'wide' },
  { type: 'straight', len: 700, label: 'link1' },
  { type: 'arc', r: 10, deg: 90, label: 'tight' },
  { type: 'straight', len: 600, label: 'link2' },
  { type: 'arc', r: 45, deg: 90, label: 'medium' },
  { type: 'straight', len: 5025, label: 'long' },
  { type: 'straight', len: 600, label: 'braking' },
];

export const TRACK_WIDTH = WIDTH;
export const TRACK_SHOULDER = SHOULDER;
export const TRACK_ELEMENTS = ELEMENTS;

export function trackLength() {
  return ELEMENTS.reduce((n, e) => n + (e.type === 'straight' ? e.len : e.r * e.deg * Math.PI / 180), 0);
}

// Centreline in the shape roadRibbon() wants: { x, z, ux, uz, dist, width }.
// heading 0 is +Z; left is (cos h, -sin h).
export function trackCentreline(step = 10) {
  let x = 0, z = 0, h = 0, dist = 0;
  const pts = [{ x, z, ux: Math.sin(h), uz: Math.cos(h), dist: 0, width: WIDTH }];
  for (const el of ELEMENTS) {
    if (el.type === 'straight') {
      const n = Math.max(1, Math.round(el.len / step));
      for (let i = 1; i <= n; i++) {
        const d = el.len * i / n;
        pts.push({ x: x + Math.sin(h) * d, z: z + Math.cos(h) * d,
          ux: Math.sin(h), uz: Math.cos(h), dist: dist + d, width: WIDTH });
      }
      x += Math.sin(h) * el.len; z += Math.cos(h) * el.len; dist += el.len;
    } else {
      const rad = el.deg * Math.PI / 180, r = el.r;
      const n = Math.max(2, Math.round((r * rad) / step));
      const cx = x + r * Math.cos(h), cz = z - r * Math.sin(h);   // centre to the left
      for (let i = 1; i <= n; i++) {
        const a = rad * i / n;
        pts.push({ x: cx - r * Math.cos(h + a), z: cz + r * Math.sin(h + a),
          ux: Math.sin(h + a), uz: Math.cos(h + a), dist: dist + r * a, width: WIDTH });
      }
      x = cx - r * Math.cos(h + rad); z = cz + r * Math.sin(h + rad);
      dist += r * rad; h += rad;
    }
  }
  return pts;
}

// Distance from a world point to the track centreline, for the offroad test. Coarse then
// fine over the sampled polyline: exact enough for a road edge, cheap enough per frame.
export function makeTrackQuery(step = 10) {
  const pts = trackCentreline(step);
  return function distanceToCentre(px, pz) {
    let best = Infinity, bi = 0;
    for (let i = 0; i < pts.length; i++) {
      const dx = px - pts[i].x, dz = pz - pts[i].z;
      const d = dx * dx + dz * dz;
      if (d < best) { best = d; bi = i; }
    }
    const p = pts[bi], q = pts[Math.min(pts.length - 1, bi + 1)];
    const ex = q.x - p.x, ez = q.z - p.z;
    const L = ex * ex + ez * ez || 1;
    let t = ((px - p.x) * ex + (pz - p.z) * ez) / L;
    t = Math.max(0, Math.min(1, t));
    const nx = p.x + ex * t, nz = p.z + ez * t;
    return { d: Math.hypot(px - nx, pz - nz), dist: p.dist + (q.dist - p.dist) * t };
  };
}
