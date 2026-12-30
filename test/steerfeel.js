import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
const deg = (r) => (r * 57.3);
const t0 = new Truck();
const rows = [];
for (const inp of [0.01, 0.03, 0.05, 0.1, 0.25, 0.5, 0.75, 1.0]) {
  t0.steer = 0; t0.speed = 0;
  for (let i = 0; i < 200; i++) t0.update(dt, { throttle: 0, brake: 0, steer: inp, dir: 1 });
  rows.push(`in=${inp.toFixed(2)}->${deg(t0.steer).toFixed(1)}deg`);
}
console.log('CURVE at rest: ' + rows.join(' | '));
function lockTime(kmh) {
  const t = new Truck();
  t.speed = kmh / 3.6;
  let n = 0;
  while (n < 60 * 12) { t.update(dt, { throttle: 0, brake: 0, steer: 1, dir: 1 }); n++; if (Math.abs(t.steer - t.steerTarget) < 0.001) break; }
  return { secs: +(n / 60).toFixed(2), angle: +deg(t.steer).toFixed(1), lock: +deg(t.steerLock).toFixed(1) };
}
console.log('TIME to full lock: rest ' + JSON.stringify(lockTime(0)) + ' 50kmh ' + JSON.stringify(lockTime(50)) + ' 90kmh ' + JSON.stringify(lockTime(90)));
const t2 = new Truck();
t2.speed = 3;
for (let i = 0; i < 200; i++) t2.update(dt, { throttle: 0, brake: 0, steer: 1, dir: 1 });
const from = deg(t2.steer);
let n = 0;
while (n < 60 * 12) { t2.update(dt, { throttle: 0, brake: 0, steer: 0, dir: 1 }); n++; if (Math.abs(t2.steer) < 0.002) break; }
console.log('CENTRING from ' + from.toFixed(1) + 'deg at 11km/h: ' + (n / 60).toFixed(2) + ' s to ' + deg(t2.steer).toFixed(2) + ' deg');
const tl = new Truck();
const out = [];
for (const k of [0, 20, 40, 60, 80, 94]) { tl.speed = k / 3.6; tl.update(dt, { throttle: 0, brake: 0, steer: 0, dir: 1 }); out.push(`${k}kmh=${deg(tl.steerLock).toFixed(1)}`); }
console.log('LOCK by speed: ' + out.join(' | '));
