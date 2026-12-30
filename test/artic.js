import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
const deg = (r) => +(r*57.3).toFixed(2);
function run(label, fn, secs=14) {
  const t = new Truck(); t.pos.set(0,0,10);
  let maxH = 0, prev = 0, maxJump = 0, rows = [];
  for (let i = 0; i < 60*secs; i++) {
    t.update(dt, { throttle: 0.8, brake: 0, steer: fn(i/60), dir: 1 });
    const h = Math.abs(t.hinge); maxH = Math.max(maxH, h);
    const jump = Math.abs(Math.atan2(Math.sin(t.hinge-prev), Math.cos(t.hinge-prev))); maxJump = Math.max(maxJump, jump); prev = t.hinge;
    if (i % 120 === 0) rows.push(`${(i/60).toFixed(0)}s v=${t.speed.toFixed(1)} hinge=${deg(t.hinge)} yaw=${deg(t.yaw)}`);
  }
  console.log(`== ${label}: max|hinge| ${deg(maxH)} deg, max frame jump ${deg(maxJump)} deg | ${rows.join(' | ')}`);
}
run('step left', (t) => t > 3 ? 0.6 : 0);
run('slalom', (t) => Math.sin(t * 1.6) * 0.8);
run('steady full lock', () => 1);
run('reverse straight', () => 0, 8);
