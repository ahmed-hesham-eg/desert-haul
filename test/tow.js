import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
function run(label, steer, secs, thr=1) {
  const t = new Truck();
  let worst = 0, rows = [];
  for (let i = 0; i < 60*secs; i++) {
    t.update(dt, { throttle: thr, brake: 0, steer, dir: 1 });
    const art = Math.abs(((t.yaw - t.trailerYaw + Math.PI*3) % (Math.PI*2)) - Math.PI);
    worst = Math.max(worst, art);
    if (i % 120 === 0) rows.push(`${(i/60).toFixed(0)}s v=${t.speed.toFixed(1)} yaw=${t.yaw.toFixed(2)} trYaw=${t.trailerYaw.toFixed(2)} art=${(art*57.3).toFixed(1)}deg steer=${t.steer.toFixed(3)} x=${t.pos.x.toFixed(1)}`);
  }
  console.log('== ' + label + ' worst articulation ' + (worst*57.3).toFixed(1) + ' deg');
  console.log(rows.join(' | '));
}
run('straight', 0, 10);
run('half left', 0.5, 10);
run('full left', 1, 10);
