// Track-only checks: the offroad test on a curved centre line, and the curved guardrail.
// Node only. The rail chain here is built exactly as world.js builds it on ?track=1, so a
// difference between the two is a difference in the shipped geometry, not in the test.
import './shim.js';
import { Truck } from '../src/truck.js';
import { GEARBOX, VEHICLE } from '../src/driveline.js';
import { trackCentreline, makeTrackQuery } from '../src/track.js';
import { ROAD_W, OFFROAD_X } from '../src/road.js';

const dt = 1 / 60;
const centre = trackCentreline(10);
const query = makeTrackQuery(10);

function pointAt(d) {
  let best = centre[0];
  for (const p of centre) if (Math.abs(p.dist - d) < Math.abs(best.dist - d)) best = p;
  return best;
}

// the same chain world.js builds for ?track=1
const STEP = 10, off = ROAD_W / 2 + 1.15;
const segs = [];
for (let i = 0; i + 1 < centre.length; i++) {
  const a = centre[i], b = centre[i + 1];
  if (b.dist - a.dist > STEP * 1.6) continue;
  for (const side of [1, -1]) {
    const ax = a.x + side * a.uz * off, az = a.z - side * a.ux * off;
    const bx = b.x + side * b.uz * off, bz = b.z - side * b.ux * off;
    const ex = bx - ax, ez = bz - az;
    const L = Math.hypot(ex, ez) || 1;
    segs.push({ ax, az, bx, bz, nx: side * (ez / L), nz: side * (-ex / L), mx: (ax + bx) / 2, mz: (az + bz) / 2, side });
  }
}

function makeTruck(d, lateral = 0, kmh = 50) {
  const p = pointAt(d);
  const t = new Truck();
  const lx = p.uz, lz = -p.ux;                       // left of the centre line
  t.pos.set(p.x + lx * lateral, 0, p.z + lz * lateral);
  t.yaw = Math.atan2(p.ux, p.uz);
  t.trailerYaw = t.yaw;
  t.mass = 36000;
  const v = kmh / 3.6;
  t.dl.v = v; t.speed = v;
  let g = 1;
  for (let k = 1; k < GEARBOX.ratios.length; k++) {
    const rpm = v * GEARBOX.ratios[k] * GEARBOX.finalDrive / VEHICLE.wheelR * 60 / (2 * Math.PI);
    if (rpm < 1400) g = k;
  }
  t.dl.gear = g; t.dl.shiftFrom = g; t.dl.shiftTo = g;
  t.setBarriers(segs);
  t.setCentreQuery(query);
  return t;
}

// --- 1. offroad is measured from the centre line, not from x -----------------
// 2,000 m along the track the truck is nowhere near x = 0: it has been round a 90 degree
// corner. The old |x| test called that offroad for the whole lap.
const offroadRows = [];
for (const lateral of [0, 3, 5.9, 6.1, 6.3, 7.5]) {
  const t = makeTruck(2000, lateral, 30);
  t.setBarriers([]);                    // the rails sit inside the verge; test the verge itself
  t.update(dt, { throttle: 0.3, brake: 0, steer: 0, dir: 1 });
  offroadRows.push({ lateral, x: +t.pos.x.toFixed(2), z: +t.pos.z.toFixed(2),
    centreDist: +query(t.pos.x, t.pos.z).d.toFixed(2), offroad: !!t.offroad });
}

// --- 2. the curved guardrail -------------------------------------------------
function drive(d, lateral, steerSign, kmh, seconds) {
  const t = makeTruck(d, lateral, kmh);
  const n = Math.round(seconds / dt);
  let firstContact = null, contacts = 0, maxOff = 0, kmh0 = null, kmh1 = null, maxPen = 0;
  for (let i = 0; i < n; i++) {
    t.update(dt, { throttle: 1, brake: 0, steer: steerSign * 0.25, dir: 1 });
    const q = query(t.pos.x, t.pos.z);
    maxOff = Math.max(maxOff, Math.abs(q.d));
    maxPen = Math.max(maxPen, t.barrierPenetration || 0);
    if (t.barrierContact) {
      if (firstContact === null) { firstContact = +(i * dt).toFixed(2); kmh0 = +(t.speed * 3.6).toFixed(1); }
      contacts++;
    }
    if (firstContact !== null && kmh1 === null && i * dt - firstContact >= 1) kmh1 = +(t.speed * 3.6).toFixed(1);
  }
  return { fromM: d, lateral, steer: steerSign * 0.25, kmh, firstContactAt: firstContact,
    contactSec: +(contacts * dt).toFixed(2), kmhAtContact: kmh0, kmhAfter1s: kmh1,
    kmhEnd: +(t.speed * 3.6).toFixed(1), maxCentreDist: +maxOff.toFixed(2),
    maxPenetrationM: +maxPen.toFixed(3),
    onAsphalt: maxOff <= ROAD_W / 2 };
}

// into the outside rail of the R120 (the curve runs from 800 m to 988 m)
const railRows = [
  drive(700, 0, +1, 50, 6),
  drive(700, 0, -1, 50, 6),
  drive(700, 0, +1, 40, 6),
  drive(1600, 0, +1, 30, 6),      // through the R10
];

console.log(JSON.stringify({
  offroadTest: { OFFROAD_X, rows: offroadRows },
  railSegments: segs.length,
  railTest: railRows,
}, null, 1));
