import * as THREE from 'three';
import { lateralAccel, applyLean, applyShake, reset, state, CFG } from '../src/camera-fx.js';

let pass = 0, fail = 0;
const ok = (name, cond, detail) => { if (cond) { pass++; console.log('  PASS  ' + name + '   ' + detail); } else { fail++; console.log('  FAIL  ' + name + '   ' + detail); } };
const cam = () => new THREE.PerspectiveCamera(58, 2.2, 0.4, 4000);

// a scripted drive: speed and yaw as functions of time, sampled at a fixed dt
function run(dt, secs, speedFn, yawRateFn) {
  reset();
  const c = cam(); let yaw = 0; const rows = [];
  const n = Math.round(secs / dt);
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    const truck = { speed: speedFn(t), yaw };
    lateralAccel(dt, truck);
    const roll = applyLean(c, dt, 'chase');
    yaw += yawRateFn(t) * dt;
    rows.push({ t, speed: truck.speed, roll });
  }
  return rows;
}

// 1. CALIBRATION POINT: 90 km/h (25 m/s) in a 200 m curve -> 2.5 +/- 0.2 deg
{
  const rows = run(1 / 60, 6, () => 25, () => 25 / 200);
  const peak = Math.max(...rows.map((r) => Math.abs(r.roll)));
  ok('calibration: 90 km/h in a 200 m curve', Math.abs(peak - 2.5) <= 0.2, 'peak ' + peak.toFixed(3) + ' deg (spec 2.5 +/- 0.2)');
  // 2. CLAMP
  const hard = run(1 / 60, 6, () => 25, () => 25 / 60);
  const hardPeak = Math.max(...hard.map((r) => Math.abs(r.roll)));
  ok('clamp holds on a 60 m curve', hardPeak <= 2.6, 'peak ' + hardPeak.toFixed(3) + ' deg (assert <= 2.6)');
}

// 3. RETURN: straighten, |roll| < 0.1 within 0.35 s
{
  reset();
  const c = cam(); let yaw = 0, dt = 1 / 60;
  for (let i = 0; i < 360; i++) { lateralAccel(dt, { speed: 25, yaw }); applyLean(c, dt, 'chase'); yaw += (25 / 200) * dt; }
  // The spec's clock starts when a_lat falls below 0.2, not when the wheel is released.
  let tLat = null, tDone = null;
  for (let i = 0; i < 180; i++) {
    const aLat = lateralAccel(dt, { speed: 25, yaw }); const roll = applyLean(c, dt, 'chase');
    const t = (i + 1) * dt;
    if (tLat === null && Math.abs(aLat) < 0.2) tLat = t;
    if (tLat !== null && tDone === null && Math.abs(roll) < 0.1) tDone = t;
  }
  const since = (tLat !== null && tDone !== null) ? (tDone - tLat) : null;
  ok('return after straightening', since !== null && since <= 0.35, 'below 0.1 deg ' + (since === null ? 'never' : since.toFixed(3) + ' s') + ' after a_lat fell under 0.2 (assert <= 0.35)');
}

// 4. CORNER EXIT WITH THE INPUT STILL HELD. The lean never reads the steering input - it reads
// yaw rate - so a truck that has straightened while the wheel is still turned must show no lean.
{
  reset();
  const c = cam(); const dt = 1 / 60; let yaw = 0;
  for (let i = 0; i < 240; i++) { lateralAccel(dt, { speed: 25, yaw }); applyLean(c, dt, 'chase'); yaw += (25 / 200) * dt; }
  let peak = 0;
  for (let i = 0; i < 90; i++) { lateralAccel(dt, { speed: 25, yaw }); const r = applyLean(c, dt, 'chase'); if (i > 30) peak = Math.max(peak, Math.abs(r)); }
  ok('corner exit, input held, yaw straight', peak < 0.2, 'roll ' + peak.toFixed(3) + ' deg with the wheel still turned (assert < 0.2)');
}

// 5. FRAME-RATE INDEPENDENCE: same drive at 30 and 60 fps
{
  const a = run(1 / 30, 6, () => 25, () => 25 / 200);
  const b = run(1 / 60, 6, () => 25, () => 25 / 200);
  const pa = Math.max(...a.map((r) => Math.abs(r.roll))), pb = Math.max(...b.map((r) => Math.abs(r.roll)));
  const diff = Math.abs(pa - pb) / Math.max(pa, pb) * 100;
  ok('frame-rate independence 30 vs 60 fps', diff <= 5, 'peak ' + pa.toFixed(3) + ' vs ' + pb.toFixed(3) + ' deg, ' + diff.toFixed(2) + ' percent (assert <= 5)');
}

// 6. DETERMINISM: two identical runs, identical numbers
{
  const a = run(1 / 60, 4, () => 22, () => 22 / 180);
  const b = run(1 / 60, 4, () => 22, () => 22 / 180);
  const same = a.every((r, i) => r.roll === b[i].roll);
  ok('determinism, two runs', same, same ? 'identical to the last digit' : 'differs');
}

// 7. SHAKE AMPLITUDE at 100 km/h: 2.8 to 3.6 cm peak-to-peak over 1 s
{
  reset(); const c = cam(); const dt = 1 / 60; const xs = [], ys = [];
  for (let i = 0; i < 60; i++) { c.position.set(0, 0, 0); applyShake(c, dt, 100 / 3.6, true); xs.push(c.position.x); ys.push(c.position.y); }
  const p2p = (a) => Math.max(...a) - Math.min(...a);
  const px = p2p(xs) * 100, py = p2p(ys) * 100;
  ok('shake peak-to-peak at 100 km/h, per axis', px >= 2.8 && px <= 3.6 && py >= 2.8 && py <= 3.6, 'x ' + px.toFixed(2) + ' cm, y ' + py.toFixed(2) + ' cm (spec 2.8 to 3.6)');
}
// 8. SHAKE at 25 km/h: 0.35 to 0.45 cm
{
  reset(); const c = cam(); const dt = 1 / 60; const xs = [], ys = [];
  for (let i = 0; i < 60; i++) { c.position.set(0, 0, 0); applyShake(c, dt, 25 / 3.6, true); xs.push(c.position.x); ys.push(c.position.y); }
  const p2p = (a) => Math.max(...a) - Math.min(...a);
  const px = p2p(xs) * 100, py = p2p(ys) * 100;
  ok('shake peak-to-peak at 25 km/h, per axis', px >= 0.35 && px <= 0.45 && py >= 0.35 && py <= 0.45, 'x ' + px.toFixed(3) + ' cm, y ' + py.toFixed(3) + ' cm (spec 0.35 to 0.45)');
}
// 9. STATIONARY: no movement at 0 km/h
{
  reset(); const c = cam(); const p0 = c.position.clone();
  for (let i = 0; i < 120; i++) { c.position.copy(p0); applyShake(c, 1 / 60, 0, true); }
  ok('stationary truck does not vibrate', c.position.distanceTo(p0) < 1e-6, 'moved ' + c.position.distanceTo(p0).toExponential(2) + ' m');
}

// 1b. TWO POINTS WELL BELOW THE CLAMP. The 90 km/h point sits ON the clamp, so it cannot tell a
// correct gain from a saturated one: if speed arrived in km/h instead of m/s, a_lat would be 3.6x
// too big, every gentle bend would saturate, and every check above would still pass.
{
  const a = run(1 / 60, 8, () => 50 / 3.6, () => (50 / 3.6) / 200);   // a_lat 0.96
  const pa = Math.max(...a.map((r) => Math.abs(r.roll)));
  ok('200 m at 50 km/h, below the clamp', Math.abs(pa - 0.77) <= 0.10, 'roll ' + pa.toFixed(3) + ' deg (expected 0.77 +/- 0.10)');
  const b = run(1 / 60, 8, () => 70 / 3.6, () => (70 / 3.6) / 200);   // a_lat 1.89
  const pb = Math.max(...b.map((r) => Math.abs(r.roll)));
  ok('200 m at 70 km/h, below the clamp', Math.abs(pb - 1.51) <= 0.15, 'roll ' + pb.toFixed(3) + ' deg (expected 1.51 +/- 0.15)');
}

// 10. RESET ON RUN START: a second run must not begin already leaning. This is the defect that
// the first version of this module had - state living longer than the run.
{
  reset(); const c = cam(); let yaw = 0; const dt = 1 / 60;
  for (let i = 0; i < 240; i++) { lateralAccel(dt, { speed: 25, yaw }); applyLean(c, dt, 'chase'); yaw += (25 / 200) * dt; }
  const before = Math.abs(state().roll);
  reset();
  const s = state();
  ok('reset clears lean and shake state between runs', before > 1 && s.roll === 0 && s.aLat === 0 && s.t === 0,
    'roll before ' + before.toFixed(2) + ' deg, after reset ' + s.roll + ' deg, aLat ' + s.aLat + ', t ' + s.t);
}

console.log((fail ? 'FAILURES: ' + fail : 'ALL CAMERA-FX CHECKS PASS') + '  (' + pass + ' pass, ' + fail + ' fail)');
process.exit(fail ? 1 : 0);
