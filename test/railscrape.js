// Rail scrape: what contact with the guardrail does to speed and heading.
// Node only (no browser): the same Truck.update the game runs, stepped at 60 Hz.
//
// For each condition: accelerate to the target speed, hold steering toward the rail so the
// truck is pinned, and log speed, yaw and railContact every step for 4 s. A control run with
// no barriers at the same steering gives the speed profile without contact, so the contact
// loss can be separated from the driveline.
import './shim.js';
import { Truck } from '../src/truck.js';
import { GEARBOX, VEHICLE } from '../src/driveline.js';

const dt = 1 / 60;
const W = 8.4;
const BARRIERS = [
  { x: (W / 2 + 1.15), from: 40, to: 980, side: 1 },
  { x: (W / 2 + 1.15), from: 1060, to: 1960, side: 1 },
  { x: -(W / 2 + 1.15), from: 60, to: 860, side: -1 },
  { x: -(W / 2 + 1.15), from: 940, to: 1900, side: -1 },
];

function run({ kmh, yawDeg, steer, barriers = true, seconds = 4, throttle = 1 }) {
  const t = new Truck();
  t.pos.set(3.0, 0, 100);
  t.mass = 36000;
  if (barriers) t.setBarriers(BARRIERS);
  t.speed = kmh / 3.6;
  // the rig has to set the driveline too: this.speed is overwritten from dl.v every step
  t.dl.v = kmh / 3.6;
  {
    const v = kmh / 3.6; let g = 1;
    for (let k = 1; k < GEARBOX.ratios.length; k++) {
      const rpm = v * GEARBOX.ratios[k] * GEARBOX.finalDrive / VEHICLE.wheelR * 60 / (2 * Math.PI);
      if (rpm < 1400) g = k;
    }
    t.dl.gear = g; t.dl.shiftFrom = g; t.dl.shiftTo = g;
  }
  t.yaw = yawDeg * Math.PI / 180;
  t.trailerYaw = t.yaw;
  const n = Math.round(seconds / dt);
  const rows = [];
  for (let i = 0; i < n; i++) {
    t.update(dt, { throttle, brake: 0, steer, dir: 1 });
    rows.push({ i, t: +(i * dt).toFixed(3), kmh: +(t.speed * 3.6).toFixed(2),
      yawDeg: +(t.yaw * 180 / Math.PI).toFixed(2), x: +t.pos.x.toFixed(2),
      contact: !!t.barrierContact, hits: t.barrierHits || 0 });
  }
  return rows;
}

// per second OF CONTACT: the truck bounces along the rail, so a plain 2 s window is mostly
// free running and hides the effect. Count only the steps that are actually in contact.
function summarise(rows) {
  const first = rows.findIndex((r) => r.contact);
  if (first < 0) return { contact: false };
  let contactSteps = 0, dv = 0, prev = rows[first].kmh;
  let firstContactEnd = -1;
  for (let i = first; i < rows.length; i++) {
    if (rows[i].contact) {
      contactSteps++;
      dv += rows[i].kmh - prev;
      if (firstContactEnd < 0 && !rows[i + 1]) firstContactEnd = i;
    }
    prev = rows[i].kmh;
  }
  const contactSec = contactSteps * dt;
  const a = rows[first];
  // the first unbroken run of contact, for the yaw-retention figure
  let end = first;
  while (end + 1 < rows.length && rows[end + 1].contact) end++;
  const runSec = (end - first) * dt;
  const yawAfter = runSec >= 0.9 ? rows[first + Math.round(1 / dt)] : null;
  return {
    contact: true, firstAt: a.t, kmhAtContact: a.kmh, yawAtContact: a.yawDeg,
    contactSec: +contactSec.toFixed(2), dutyPct: Math.round(100 * contactSteps / (rows.length - first)),
    dvPerContactSec: +(dv / contactSec).toFixed(2),
    firstRunSec: +runSec.toFixed(2),
    yawAfterFirstRun: rows[end].yawDeg,
    yawRetainedAfterRun: a.yawDeg === 0 ? null : +(rows[end].yawDeg / a.yawDeg).toFixed(2),
    yawAt1sOfContact: yawAfter ? yawAfter.yawDeg : null,
    kmhEnd: rows[rows.length - 1].kmh,
  };
}

const out = [];
for (const kmh of [40, 60]) {
  for (const yawDeg of [5, 11, 17]) {
    // steer toward the rail: positive yaw drifts to +x, and a negative input steers left,
    // so the sign is taken from the run itself rather than assumed
    const probe = run({ kmh, yawDeg, steer: 0, seconds: 0.2 });
    const dirSign = probe[probe.length - 1].x >= 0 ? 1 : -1;
    const steer = -0.12 * dirSign;
    const withRail = run({ kmh, yawDeg, steer });
    const coastRail = run({ kmh, yawDeg, steer, throttle: 0 });
    const coastFree = run({ kmh, yawDeg, steer, throttle: 0, barriers: false });
    const control = run({ kmh, yawDeg, steer, barriers: false });
    const s = summarise(withRail);
    const cs = summarise(control);
    const cAt = cs.contact ? null : { kmhEnd: control[control.length - 1].kmh, yawEndDeg: control[control.length - 1].yawDeg };
    out.push({ kmh, yawDeg, steer, withRail: s, control: cAt, coast: { rail: summarise(coastRail), free: { kmhEnd: coastFree[coastFree.length - 1].kmh, yawEnd: coastFree[coastFree.length - 1].yawDeg } } });
  }
}
console.log(JSON.stringify(out, null, 1));
