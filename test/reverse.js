import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
const deg = (r) => r * 57.3;
function run(label, steer, secs) {
  const t = new Truck();
  t.pos.set(0, 0, 60);
  let prev = 0, maxJump = 0, maxAbs = 0, samples = [];
  for (let i = 0; i < 60 * secs; i++) {
    t.update(dt, { throttle: 1, brake: 0, steer, dir: -1 });
    const hinge = ((t.yaw - t.trailerYaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const jump = Math.abs(Math.atan2(Math.sin(hinge - prev), Math.cos(hinge - prev)));
    if (i > 5) { maxJump = Math.max(maxJump, jump); maxAbs = Math.max(maxAbs, Math.abs(hinge)); }
    prev = hinge;
    if (i % 120 === 0) samples.push(`${(i / 60).toFixed(0)}s hinge=${deg(hinge).toFixed(2)}deg spd=${t.speed.toFixed(2)}`);
  }
  console.log(`== ${label}: max |hinge| ${deg(maxAbs).toFixed(2)} deg, max frame-to-frame change ${deg(maxJump).toFixed(4)} deg, samples ${samples.join(' | ')}`);
}
run('reverse straight 10 s', 0, 10);
run('reverse on a curve 10 s', -0.6, 10);
run('reverse on a tight curve 10 s', -1, 10);
