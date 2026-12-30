import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
const t = new Truck();
for (let i = 0; i < 60*8; i++) t.update(dt, { throttle: 1, brake: 0, steer: 0, dir: 1 });
const yaw0 = t.yaw, rows = [];
for (let i = 0; i < 180; i++) {
  t.update(dt, { throttle: 0, brake: 0, steer: 0, dir: 1 });
  if (i % 20 === 0) rows.push(`f${i} in=0 wheel=${t.steer.toFixed(4)} yaw=${t.yaw.toFixed(5)} hinge=${((((t.yaw - t.trailerYaw + Math.PI*3) % (Math.PI*2)) - Math.PI)*57.3).toFixed(3)}deg spd=${t.speed.toFixed(2)}`);
}
console.log('speed at start ' + t.speed.toFixed(2) + ' m/s');
console.log(rows.join('\n'));
console.log('yaw change over 3 s: ' + (((t.yaw - yaw0) * 57.3).toFixed(4)) + ' deg');
