import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
function run(label, dir, throttle, secs, brake=0) {
  const t = new Truck();
  t.shiftT = 0;
  const out = [];
  for (let i = 0; i < 60*secs; i++) {
    t.update(dt, { throttle, brake, steer: 0, dir });
    if (i % 60 === 0) out.push(`${(i/60).toFixed(0)}s v=${t.speed.toFixed(2)} kmh=${(t.speed*3.6).toFixed(0)} rpm=${t.rpm.toFixed(0)} g=${t.gear}`);
  }
  out.push(`END v=${t.speed.toFixed(2)} kmh=${(t.speed*3.6).toFixed(0)} rpm=${t.rpm.toFixed(0)} g=${t.gear} z=${t.pos.z.toFixed(1)}`);
  console.log('== ' + label + ' (dir=' + dir + ' thr=' + throttle + ')');
  console.log(out.join(' | '));
}
run('N idle', 0, 0, 3);
run('N rev', 0, 1, 3);
run('D pull away', 1, 1, 30);
run('D part throttle', 1, 0.5, 20);
run('R reverse', -1, 1, 8);
run('D then brake', 1, 1, 6);
