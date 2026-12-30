// 0-60 for both masses on the current tree: the physics must not have moved.
import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1 / 60;
function run(mass) {
  const t = new Truck();
  t.mass = mass;
  if (t.dl) t.dl.mass = mass;
  t.reset();
  t.mass = mass;
  if (t.dl) t.dl.mass = mass;
  let time = 0, t40 = null, t60 = null;
  for (let i = 0; i < 60 * 120; i++) {
    t.update(dt, { throttle: 1, brake: 0, steer: 0 });
    time += dt;
    const kmh = Math.abs(t.speed) * 3.6;
    if (t40 === null && kmh >= 40) t40 = +time.toFixed(2);
    if (t60 === null && kmh >= 60) { t60 = +time.toFixed(2); break; }
  }
  return { mass, t40, t60, endKmh: +(Math.abs(t.speed) * 3.6).toFixed(1) };
}
console.log(JSON.stringify({ loaded: run(40000), bobtail: run(7677) }, null, 1));
