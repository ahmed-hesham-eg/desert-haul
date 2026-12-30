import { Drivetrain, GEARBOX, ENGINE, VEHICLE } from '../src/driveline.js';
import fs from 'fs';
const dl = new Drivetrain({ mass: 40000 });
const rows = [];
let t = 0; const dt = 1 / 60;
const shifts = [];
let prevGear = dl.gear;
while (t < 145) {
  dl.step(dt, { throttle: 1, brake: 0, dir: 1 });
  t += dt;
  rows.push([+t.toFixed(2), +dl.kmh.toFixed(2), Math.round(dl.rpm), dl.gear, +dl.accel.toFixed(3), +dl.shiftT.toFixed(2)]);
  if (dl.gear !== prevGear) { shifts.push({ t: +t.toFixed(2), kmh: +dl.kmh.toFixed(1), from: prevGear, to: dl.gear, rpm: Math.round(dl.rpm) }); prevGear = dl.gear; }
}
fs.writeFileSync('/tmp/trace.json', JSON.stringify(rows));
console.log('rows', rows.length, 'labels', GEARBOX.labels[rows[rows.length-1][3]], 'top kmh', rows[rows.length-1][1]);
console.log('shifts', JSON.stringify(shifts));
