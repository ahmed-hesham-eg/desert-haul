import './shim.js';
import { Truck, gearLabel } from '../src/truck.js';
const dt=1/60;
const t=new Truck(); t.setEngine('stock'); t.reset();
// get rolling forward first
for (let i=0;i<60*30;i++){ t.update(dt,{throttle:1,brake:0,steer:0,dir:1}); if (Math.abs(t.speed)*3.6>15.3) break; }
console.log('rolling at', (t.speed*3.6).toFixed(1), 'km/h  roadZ', t.roadZ.toFixed(1), 'engaged dir', t.dl.dir);
const z0=t.roadZ, v0=t.speed;
for (let i=0;i<60*4;i++){ t.update(dt,{throttle:1,brake:0,steer:0,dir:-1}); }
console.log('after 4 s of R + throttle: speed', (t.speed*3.6).toFixed(1), 'km/h  roadZ', t.roadZ.toFixed(1), '(moved', (t.roadZ-z0).toFixed(1), 'm forward)');
console.log('dl.dir', t.dl.dir, 'refuse', t.dl.refuse, 'HUD label now', t.gearName, 'refused?', t.dl.refuse);
