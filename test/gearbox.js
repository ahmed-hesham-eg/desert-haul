import './shim.js';
import { Truck } from '../src/truck.js';
const dt = 1/60;
const kmh = (t) => +(t.speed * 3.6).toFixed(1);
function trace(label, phases, secs) {
  const t = new Truck(); t.pos.set(0,0,10);
  let g = t.gear, shifts = [];
  for (let i = 0; i < 60 * secs; i++) {
    const time = i / 60;
    const ph = phases.find((p) => time >= p.from && time < p.to) || { thr: 0, brake: 0 };
    t.update(dt, { throttle: ph.thr, brake: ph.brake || 0, steer: 0, dir: 1 });
    if (t.gear !== g) { shifts.push({ at: +time.toFixed(1), from: g, to: t.gear, kmh: kmh(t), rpm: Math.round(t.rpm) }); g = t.gear; }
  }
  const ups = shifts.filter(s => s.to > s.from), downs = shifts.filter(s => s.to < s.from);
  let hunt = 0, skips = 0;
  for (let i = 1; i < shifts.length; i++) {
    if (shifts[i].to > shifts[i].from && shifts[i-1].to < shifts[i-1].from && shifts[i].at - shifts[i-1].at < 2.5) hunt++;
    if (Math.abs(shifts[i].to - shifts[i].from) > 1) skips++;
  }
  console.log(`== ${label}: ${shifts.length} shifts (${ups.length} up, ${downs.length} down), hunting ${hunt}, multi-gear jumps ${skips}`);
  console.log('   ' + shifts.map(s => `${s.at}s ${s.from}>${s.to} @${s.kmh}km/h ${s.rpm}rpm`).join(' | '));
  return t;
}
trace('light throttle 0-50', [{from:0,to:40,thr:0.33}], 40);
trace('full throttle 0-60', [{from:0,to:40,thr:1}], 40);
trace('60 lift 20 reapply', [{from:0,to:12,thr:1},{from:12,to:26,thr:0},{from:26,to:45,thr:0.6}], 45);
const t = new Truck(); t.gear = 6; t.pos.set(0,0,10);
for (let i = 0; i < 60*90; i++) t.update(dt, { throttle: 1, brake: 0, steer: 0, dir: 1 });
console.log('== top speed: ' + kmh(t) + ' km/h at ' + Math.round(t.rpm) + ' rpm, gear ' + t.gear);
const s90 = new Truck(); s90.speed = 90/3.6; s90.gear = 6; s90.update(dt, {throttle:0.5,brake:0,steer:0,dir:1});
console.log('== rpm at 90 km/h in 6th: ' + Math.round(s90.rpm));
