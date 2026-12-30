import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
const W = 8.4;
const barriers = [
  { x:  (W/2+1.15), from: 40,   to: 980,  side:  1 },
  { x:  (W/2+1.15), from: 1060, to: 1960, side:  1 },
  { x: -(W/2+1.15), from: 60,   to: 860,  side: -1 },
  { x: -(W/2+1.15), from: 940,  to: 1900, side: -1 },
];
function rig(yawDeg, kmh, steer, seconds) {
  const t = new Truck(); t.pos.set(0, 0, 100); t.mass = 36000;
  t.setBarriers(barriers);
  t.speed = kmh / 3.6; t.yaw = yawDeg * Math.PI / 180;
  let worst = 0, contacts = 0; const zStart = t.pos.z;
  const n = Math.round(seconds / dt);
  for (let i = 0; i < n; i++) {
    t.update(dt, { throttle: 1, brake: 0, steer, dir: 1 });
    const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw), rx = fz, rz = -fx;
    const pts = [
      [t.pos.x + fx * 2.55 + rx * 1.28, t.pos.z + fz * 2.55 + rz * 1.28],
      [t.pos.x + fx * 2.55 - rx * 1.28, t.pos.z + fz * 2.55 - rz * 1.28],
      [t.pos.x - fx * 3.30 + rx * 1.28, t.pos.z - fz * 3.30 + rz * 1.28],
      [t.pos.x - fx * 3.30 - rx * 1.28, t.pos.z - fz * 3.30 - rz * 1.28],
    ];
    for (const p of pts) for (const b of barriers) {
      if (p[1] < b.from || p[1] > b.to) continue;
      const over = b.side > 0 ? p[0] - b.x : b.x - p[0];
      if (over > worst) worst = over;
    }
    if (t.barrierContact) contacts++;
  }
  return { yawDeg, kmh, steer, endKmh: +(t.speed * 3.6).toFixed(1), x: +t.pos.x.toFixed(2),
           travelledZ: +(t.pos.z - zStart).toFixed(1), maxOvershootM: +worst.toFixed(3), contacts,
           endYawDeg: +(t.yaw * 180 / Math.PI).toFixed(1) };
}
const out = [rig(20,120,0,8), rig(5,120,0,8), rig(45,120,0,8), rig(0,120,1.0,8), rig(2,120,0,20)];
console.log('BARRIER ' + JSON.stringify(out));
const t2 = new Truck(); t2.pos.set(0,0,500); t2.mass = 36000; t2.setBarriers(barriers); t2.speed = 30;
const t0 = process.hrtime.bigint();
for (let i = 0; i < 20000; i++) t2.collideBarriers(dt);
const us = Number(process.hrtime.bigint() - t0) / 20000 / 1000;
console.log('COST ' + JSON.stringify({ usPerStep: +us.toFixed(3), colliders: barriers.length, cornerTestsPerStep: barriers.length * 8 }));
