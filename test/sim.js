import { Truck } from '../src/truck.js';
const t = new Truck();
const input = { throttle: 1, brake: 0, steer: 0 };
for (let i = 0; i < 60 * 25; i++) {
  t.update(1 / 60, input);
  if (i % 60 === 0) console.log((i / 60).toFixed(0) + 's', 'v=' + t.speed.toFixed(2), 'rpm=' + t.rpm.toFixed(0), 'g=' + t.gear, 'x=' + t.pos.x.toFixed(2), 'z=' + t.pos.z.toFixed(1), 'shift=' + t.shiftT.toFixed(2));
}
console.log('final km/h', (t.speed * 3.6).toFixed(1));
