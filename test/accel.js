import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
function to60(mass) {
  const t = new Truck(); t.pos.set(0,0,10); t.mass = mass;
  let n = 0;
  while (n < 60 * 90 && t.speed * 3.6 < 60) { t.update(dt, { throttle: 1, brake: 0, steer: 0, dir: 1 }); n++; }
  return { mass, secs: +(n/60).toFixed(1), reached: +(t.speed*3.6).toFixed(1), gear: t.gear };
}
console.log('ACCEL ' + JSON.stringify([to60(36000), to60(16000)]));
