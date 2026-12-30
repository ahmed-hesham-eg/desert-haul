// Jackknife control sweep: PUSH_GAIN is 0, so the trailer is held only by its tyres scrubbing.
// A sudden brake with the steering held is the case that folds a rig. For each scrub value and
// each speed, log the worst hinge, whether it reaches the 85 deg limit, and whether it recovers.
//   node test/jackknife.js
import './shim.js';
import { GEARBOX, VEHICLE } from '../src/driveline.js';

const dt = 1 / 60;
const SPEEDS = [40, 60];
// the gentle case above never approaches the limit, so a second, harder case is run: full
// steering input and hard braking together at low speed, which is how a rig actually folds.
const HARD = [{ kmh: 25, steer: 1.0 }, { kmh: 40, steer: 1.0 }];
const SCRUBS = [0, 1.6, 3, 6, 10];
const BARRIERS = [
  { x: 5.35, from: -100, to: 3000, side: 1 },
  { x: -5.35, from: -100, to: 3000, side: -1 },
];

async function run(scrub, kmh, hardSteer = 0.35) {
  globalThis.window.__TRAILER_SCRUB = scrub;
  const mod = await import(`../src/truck.js?scrub=${scrub}&v=${Date.now()}`);
  const { Truck } = mod;
  const t = new Truck();
  t.pos.set(0, 0, 100);
  t.yaw = 0; t.trailerYaw = 0; t.mass = 36000;
  t.setBarriers(BARRIERS);
  const v = kmh / 3.6;
  t.speed = v; t.dl.v = v;
  let g = 1;
  for (let k = 1; k < GEARBOX.ratios.length; k++) {
    const rpm = v * GEARBOX.ratios[k] * GEARBOX.finalDrive / VEHICLE.wheelR * 60 / (2 * Math.PI);
    if (rpm < 1400) g = k;
  }
  t.dl.gear = g; t.dl.shiftFrom = g; t.dl.shiftTo = g;
  // 2 s straight, then brake hard with the wheel held over, then 8 s of trying to recover
  let maxHinge = 0, atS = 0, hitLimit = false, maxYaw = 0;
  const n = Math.round(12 / dt);
  for (let i = 0; i < n; i++) {
    const s = i * dt;
    const braking = s >= 2 && s < 5;
    const steer = s < 2 ? 0 : (s < 5 ? hardSteer : -hardSteer);   // hold it over, then opposite lock
    t.update(dt, { throttle: braking ? 0 : 1, brake: braking ? 1 : 0, steer, dir: 1 });
    const h = Math.abs(t.hinge || 0) * 180 / Math.PI;
    if (h > maxHinge) { maxHinge = h; atS = +s.toFixed(2); }
    if (h >= 84.9) hitLimit = true;
    maxYaw = Math.max(maxYaw, Math.abs(t.yaw) * 180 / Math.PI);
  }
  return {
    scrub, kmh, steerInput: hardSteer,
    maxHingeDeg: +maxHinge.toFixed(1), atS,
    hitLimit,
    finalHingeDeg: +((t.hinge || 0) * 180 / Math.PI).toFixed(1),
    maxYawDeg: +maxYaw.toFixed(1),
    finalKmh: +(t.speed * 3.6).toFixed(1),
    recovered: Math.abs((t.hinge || 0) * 180 / Math.PI) < 20,
    railContact: !!t.barrierContact,
  };
}

const rows = [];
for (const scrub of SCRUBS) for (const kmh of SPEEDS) rows.push(await run(scrub, kmh));
for (const scrub of SCRUBS) for (const h of HARD) rows.push(await run(scrub, h.kmh, h.steer));
console.log(JSON.stringify(rows, null, 1));
