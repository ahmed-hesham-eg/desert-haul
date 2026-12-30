// v32 acceptance: the box drops out of a gear it cannot pull, wheelspin is real and visible,
// brakeDecel is in the 5-6 m/s^2 band, and the accepted acceleration numbers have not moved.
import './shim.js';
import { Truck, gearLabel } from '../src/truck.js';
const dt = 1 / 60;
const mk = (mass, eng) => {
  const t = new Truck();
  t.setEngine(eng);
  t.mass = mass; if (t.dl) t.dl.mass = mass;
  t.reset(); t.mass = mass; if (t.dl) t.dl.mass = mass;
  return t;
};
function accel(mass, eng) {
  const t = mk(mass, eng);
  let time = 0, t40 = null, t60 = null;
  for (let i = 0; i < 60 * 120; i++) {
    t.update(dt, { throttle: 1, brake: 0, steer: 0 });
    time += dt;
    const kmh = Math.abs(t.speed) * 3.6;
    if (t40 === null && kmh >= 40) t40 = +time.toFixed(2);
    if (t60 === null && kmh >= 60) { t60 = +time.toFixed(2); break; }
  }
  return { t40, t60, start: gearLabel(t.dl.startGear, 1) };
}
const out = {};
out.stock40t = accel(40000, 'stock');
out.heavy40t = accel(40000, 'heavy');
out.stockBobtail = accel(7677, 'stock');

// A: the tester's case through the real step path: 9th at 5.6 km/h, full throttle
{
  const t = mk(40000, 'stock');
  t.speed = 5.6 / 3.6; t.dl.v = t.speed; t.dl.gear = 9; t.dl.locked = false; t.dl.clutch = 1;
  const log = [];
  let time = 0;
  for (let i = 0; i < 60 * 20; i++) {
    t.update(dt, { throttle: 1, brake: 0, steer: 0 });
    time += dt;
    if (Math.abs(time - Math.round(time * 2) / 2) < dt / 2) log.push([+time.toFixed(1), +(Math.abs(t.speed) * 3.6).toFixed(1), Math.round(t.rpm), gearLabel(t.gear, 1)]);
  }
  out.stuck = { from: '5H', first2s: log.slice(0, 6), at20s: log[log.length - 1], shifts: t.dl.shifts };
}
// B: brake from 50 km/h, full pedal
{
  const t = mk(40000, 'stock');
  t.speed = 50 / 3.6; t.dl.v = t.speed; t.dl.gear = t.dl.gearForSpeed(t.dl.v); t.dl.locked = true;
  let time = 0, stop = null, decels = [];
  for (let i = 0; i < 60 * 20; i++) {
    t.update(dt, { throttle: 0, brake: 1, steer: 0 });
    time += dt;
    if (stop === null && Math.abs(t.speed) <= 0.15) stop = +time.toFixed(2);
    if (time > 0.4 && time < 1.0) decels.push(t.accel);
    if (stop) break;
  }
  const mean = decels.reduce((a, b) => a + b, 0) / decels.length;
  out.brake50to0 = { stopSeconds: stop, meanDecel: +(-mean).toFixed(2), peak: +(-Math.min(...decels)).toFixed(2), shifts: t.dl.shifts };
}
// C: wheelspin where the tyres can actually let go
for (const [label, mass, offroad] of [['ladenAsphalt', 40000, false], ['ladenSand', 40000, true], ['bobtailAsphalt', 7677, false]]) {
  const t = mk(mass, 'stock');
  if (offroad) { t.centreQuery = null; t.offroad = true; }
  let slipTime = 0, slipMax = 0, time = 0, spinMax = 0, firstAt = null;
  for (let i = 0; i < 60 * 12; i++) {
    if (offroad) t.offroad = true;
    t.update(dt, { throttle: 1, brake: 0, steer: 0 });
    time += dt;
    if (t.wheelSlip > 0.01) { slipTime += dt; slipMax = Math.max(slipMax, t.wheelSlip); if (firstAt === null) firstAt = +(Math.abs(t.speed) * 3.6).toFixed(1); }
    spinMax = Math.max(spinMax, Math.abs(t.driveSpin - t.wheelSpin));
  }
  out['slip_' + label] = { slipSeconds: +slipTime.toFixed(2), maxRatio: +slipMax.toFixed(2), firstAtKmh: firstAt, maxWheelOverSpinRad: +spinMax.toFixed(2), tractionMax: Math.round(t.tractionMax), mu: t.mu };
}
console.log(JSON.stringify(out, null, 1));
