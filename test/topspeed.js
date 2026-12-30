import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
function run(mass) {
  const t = new Truck(); t.pos.set(0,0,10); t.mass = mass;
  const marks = {}; let n = 0; let rpmAt = {};
  while (n < 60 * 240) {
    t.update(dt, { throttle: 1, brake: 0, steer: 0, dir: 1 }); n++;
    const kmh = t.speed * 3.6;
    for (const m of [60, 90, 120]) if (!marks[m] && kmh >= m) marks[m] = +(n/60).toFixed(1);
    for (const m of [90, 120]) if (!rpmAt[m] && kmh >= m) rpmAt[m] = { rpm: Math.round(t.rpm), gear: t.gear };
    if (marks[120] && n/60 > marks[120] + 20) break;
  }
  return { mass, to60: marks[60], to90: marks[90], to120: marks[120], top: +(t.speed*3.6).toFixed(1),
           gear: t.gear, rpm: Math.round(t.rpm), at90: rpmAt[90], at120: rpmAt[120] };
}
const out = [run(36000), run(16000)];
console.log('TOPSPEED ' + JSON.stringify(out));
// steady-state cruise rpm in top gear, no acceleration
for (const v of [80, 90, 100, 120]) {
  const t = new Truck(); t.gear = 7; t.speed = v/3.6;
  t.update(dt, { throttle: 0.25, brake: 0, steer: 0, dir: 1 });
  console.log('CRUISE ' + v + ' km/h gear ' + t.gear + ' rpm ' + Math.round(t.rpm));
}
