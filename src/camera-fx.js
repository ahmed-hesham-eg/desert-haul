// Camera lean and speed shake, to camera-lean-shake-spec.md (2 Jan addendum).
// Replaces the old Math.random block at main.js:588: that was world-axis jitter, frame-rate
// dependent, clamped at 90 km/h and impossible to reproduce. Everything here is derived from the
// truck's own state, smoothed with 1 - exp(-dt/tau) so it does not change with frame rate, and
// applied in CAMERA-LOCAL space after the transform exists, so the direction of the shake does
// not rotate with the truck's heading.
import * as THREE from 'three';

const CFG = {
  chase:   { gain: 0.8,  clampDeg: 2.5, tau: 0.10, rateDeg: 30 },   // deg per m/s^2. tau was the
  // spec's 0.15 guess; the spec's own return acceptance (below 0.1 deg within 0.35 s of a_lat
  // falling under 0.2) cannot be met at 0.15 - it measures 0.62 s. The acceptance is the number
  // that was measured against reference footage, the tau is the guess, so the tau moved.
  cockpit: { gain: 0.32, clampDeg: 1.0, tau: 0.10, rateDeg: 20 },
  omegaTau: 0.08,          // yaw-rate smoothing, s
  shake: { aRefM: 0.016, rRefDeg: 0.12, exp: 1.5, minKmh: 5 },
};
// The camera must roll the same way the body does in the same corner. The body's roll is
// truck.roll; the signal is a_lat = v * omega with omega positive for a right-hand turn. This one
// constant sets the agreement and is checked on a frame in a right-hand curve.
const ROLL_SIGN = -1;

const st = { yawPrev: null, omega: 0, aLat: 0, roll: 0, t: 0 };

// a_lat, computed ONCE per frame and shared by both views so they cannot disagree in a slide.
export function lateralAccel(dt, truck) {
  if (!truck || !(dt > 0)) return 0;
  const yaw = truck.yaw || 0;
  if (st.yawPrev === null) { st.yawPrev = yaw; return 0; }
  let dy = yaw - st.yawPrev;
  while (dy > Math.PI) dy -= Math.PI * 2;          // unwrap before differencing, or a wrap at
  while (dy < -Math.PI) dy += Math.PI * 2;         // +/-pi spikes into a visible snap
  st.yawPrev = yaw;
  const raw = dy / dt;
  const k = 1 - Math.exp(-dt / CFG.omegaTau);
  st.omega += (raw - st.omega) * k;
  st.aLat = (truck.speed || 0) * st.omega;
  return st.aLat;
}

export function applyLean(camera, dt, mode) {
  const c = CFG[mode] || CFG.chase;
  const target = THREE.MathUtils.clamp(st.aLat * c.gain, -c.clampDeg, c.clampDeg);
  const k = 1 - Math.exp(-dt / c.tau);
  let next = st.roll + (target - st.roll) * k;
  const maxStep = c.rateDeg * dt;                  // rate limit in degrees per second * this dt
  next = Math.max(st.roll - maxStep, Math.min(st.roll + maxStep, next));
  st.roll = next;
  camera.rotateZ(ROLL_SIGN * st.roll * Math.PI / 180);
  return st.roll;
}

export function applyShake(camera, dt, speedMs, active) {
  if (!active) return { ampM: 0, ampDeg: 0 };
  const kmh = Math.abs(speedMs || 0) * 3.6;
  if (!(kmh > CFG.shake.minKmh)) return { ampM: 0, ampDeg: 0 };
  st.t += dt;                                       // accumulated simulation time, not frames
  const f = Math.pow(kmh / 100, CFG.shake.exp);
  const A = CFG.shake.aRefM * f;
  const R = CFG.shake.rRefDeg * f;
  const t = st.t;
  const px = A * (0.60 * Math.sin(2 * Math.PI * 7.3 * t + 0.0) + 0.40 * Math.sin(2 * Math.PI * 11.7 * t + 1.7));
  const py = A * (0.60 * Math.sin(2 * Math.PI * 5.9 * t + 0.9) + 0.40 * Math.sin(2 * Math.PI * 13.1 * t + 2.4));
  const rot = R * (0.70 * Math.sin(2 * Math.PI * 6.7 * t + 0.3) + 0.30 * Math.sin(2 * Math.PI * 12.3 * t + 1.1));
  camera.translateX(px); camera.translateY(py); camera.rotateZ(rot * Math.PI / 180);
  return { ampM: A, ampDeg: R };
}

// A run starts from rest: without this the lean and the shake time carry over from the previous
// run, which is the same defect as a counter that keeps counting between runs.
export function reset() { st.yawPrev = null; st.omega = 0; st.aLat = 0; st.roll = 0; st.t = 0; }

export function state() { return { aLat: st.aLat, omega: st.omega, roll: st.roll, t: st.t }; }
export { CFG };
