import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
function run(mass) {
  const t = new Truck(); t.pos.set(0,0,10); t.mass = mass;
  let n = 0, to120 = null, to119 = null;
  while (n < 60*300) {
    t.update(dt, { throttle: 1, brake: 0, steer: 0, dir: 1 }); n++;
    const kmh = t.speed*3.6;
    if (!to119 && kmh >= 119) to119 = +(n/60).toFixed(1);
    if (!to120 && kmh >= 119.9) { to120 = +(n/60).toFixed(1); break; }
  }
  return { mass, to119, to120, top: +(t.speed*3.6).toFixed(1), gear: t.gear, rpm: Math.round(t.rpm) };
}
// cruise stability at the governor: hold full throttle 30 s at top speed and count gear changes
const c = new Truck(); c.pos.set(0,0,10); c.mass = 36000;
let n = 0, shifts = 0, lastGear = 1, minR = 9999, maxR = 0, minS = 999, maxS = 0;
while (n < 60*120) {
  c.update(dt, { throttle: 1, brake: 0, steer: 0, dir: 1 }); n++;
  if (n/60 > 80) { if (c.gear !== lastGear) shifts++; lastGear = c.gear;
    minR = Math.min(minR, c.rpm); maxR = Math.max(maxR, c.rpm);
    minS = Math.min(minS, c.speed*3.6); maxS = Math.max(maxS, c.speed*3.6); }
}
console.log('TOP120 ' + JSON.stringify([run(36000), run(16000)]));
console.log('CRUISE ' + JSON.stringify({ shifts, gear: c.gear, rpmMin: Math.round(minR), rpmMax: Math.round(maxR), kmhMin: +minS.toFixed(1), kmhMax: +maxS.toFixed(1) }));
