import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
function accel() {
  const t = new Truck(); t.pos.set(0,0,10);
  for (let i = 0; i < 60*20; i++) t.update(dt, { throttle: 1, brake: 0, steer: 0, dir: 1 });
  return { v20s_kmh: +(t.speed*3.6).toFixed(1), wheelSlip: +(t.wheelSlip||0).toFixed(2) };
}
function brakeFrom(kmh) {
  const t = new Truck(); t.pos.set(0,0,600); t.speed = kmh/3.6;
  let n = 0; while (n < 60*30 && t.speed > 0.2) { t.update(dt, { throttle: 0, brake: 1, steer: 0, dir: 1 }); n++; }
  return { from: kmh, metres: +(600 - t.pos.z).toFixed(1), secs: +(n/60).toFixed(2) };
}
function corner(kmh, steer) {
  const t = new Truck(); t.pos.set(0,0,10); t.speed = kmh/3.6;
  let maxSlide = 0;
  for (let i = 0; i < 60*6; i++) { t.update(dt, { throttle: 0.4, brake: 0, steer, dir: 1 }); maxSlide = Math.max(maxSlide, t.slide||0); }
  return { kmh, slide: +maxSlide.toFixed(3), lat: +(t.latDemand||0).toFixed(2) };
}
console.log('ACCEL: ' + JSON.stringify(accel()));
console.log('BRAKING: ' + JSON.stringify([brakeFrom(30), brakeFrom(60), brakeFrom(88)]));
console.log('CORNERING: ' + JSON.stringify([corner(30,1), corner(60,1), corner(88,1)]));
