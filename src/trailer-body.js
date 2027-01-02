// THE TRAILER AS ITS OWN BODY.
//
// Today the trailer's heading is integrated from the tractor's speed and the articulation angle,
// and PUSH_GAIN is 0: the trailer cannot push the tractor at all. That is a kinematic trailer - a
// train car. This module gives the trailer a state of its own (yaw rate with inertia, a velocity at
// the fifth wheel, and a lateral tyre force from a slip angle) and returns the force and moment the
// tractor feels at the hitch, so the coupling is two-way.
//
// Conventions are the game's own, copied deliberately: yaw 0 faces +Z, forward = (sin y, cos y),
// right = (cos y, -sin y). Angles in radians, distances in metres, forces in newtons, mass in kg.
//
// Single-track model about the fifth wheel. The hitch is the pivot: the trailer's axle velocity is
// the hitch velocity plus the rotation of the rigid body about it, the axle's slip angle comes from
// the lateral part of that velocity, the tyre answers with a force, and the force gives a yaw
// acceleration about the hitch. The same force, opposite, is what the tractor gets back.

export const TRAILER_CFG = {
  // axle group centre behind the hitch. MEASURED on the drawn rig: axles at -7.206, -8.516 and
  // -9.826 from the drive axle with the hitch at +0.444, so the group centre is 8.960 m back.
  lenM: 8.960,
  // cornering stiffness per axle group, newtons per radian of slip. Chosen so a 40 t rig at
  // 25 m/s in a 200 m curve sits at a few degrees of slip, not at the force limit.
  cAlpha: 260000,
  // fraction of m*L^2 that is the yaw inertia about the hitch. A loaded box is not a point mass;
  // 0.55 is the usual figure for a rigid body whose mass is spread along its length.
  inertiaK: 0.55,
  // friction limit as a fraction of the vertical load, before the tyres let go
  mu: 0.75,
  // how fast the slip angle is allowed to build, seconds. Stops a step input from asking for a
  // force the tyre could not have produced yet.
  slipTau: 0.08,
  // the articulation limit, the same 85 degrees the build already clamps to
  maxHingeRad: 85 * Math.PI / 180,
  g: 9.81,
};

export function createTrailerState(yaw) {
  return { yaw: yaw || 0, yawRate: 0, slip: 0, forceN: 0, momentNm: 0, hinge: 0, saturated: false };
}

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// One step. `in` carries what the tractor knows:
//   tractorYaw, hitchVx, hitchVz  - the hitch point's velocity in world axes
//   massKg                        - the trailer's own mass
//   braking                       - 0..1, reduces the friction available to the tyres
//   dt
export function stepTrailer(st, dt, inp, cfg) {
  const c = cfg || TRAILER_CFG;
  if (!st || !(dt > 0)) return st;
  const mass = Math.max(1, inp.massKg || 1);
  const yaw = st.yaw;
  const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const r = { x: Math.cos(yaw), z: -Math.sin(yaw) };

  // axle velocity = hitch velocity + the body's rotation about the hitch
  const vLong = (inp.hitchVx || 0) * f.x + (inp.hitchVz || 0) * f.z;
  const vLatHitch = (inp.hitchVx || 0) * r.x + (inp.hitchVz || 0) * r.z;
  const vLatAxle = vLatHitch - st.yawRate * c.lenM;

  // slip angle, first-order so a step cannot ask for an instant force
  const slipTarget = Math.atan2(vLatAxle, Math.max(0.5, Math.abs(vLong)));
  const k = 1 - Math.exp(-dt / c.slipTau);
  st.slip += (slipTarget - st.slip) * k;

  // linear tyre, limited by the friction the load can make - and less of it under braking,
  // because a tyre that is being asked to stop cannot also hold the trailer straight
  const normal = mass * c.g;
  const limit = c.mu * (1 - 0.55 * Math.min(1, Math.max(0, inp.braking || 0))) * normal;
  let force = -c.cAlpha * st.slip;
  st.saturated = Math.abs(force) > limit;
  if (st.saturated) force = Math.sign(force) * limit;
  st.forceN = force;

  // yaw about the hitch: the axle force acts at the far end of the arm
  const inertia = c.inertiaK * mass * c.lenM * c.lenM;
  const yawAcc = (-force * c.lenM) / inertia;
  st.yawRate += yawAcc * dt;
  st.yaw = wrap(st.yaw + st.yawRate * dt);

  // articulation: the angle between the trailer and the tractor, clamped at the fifth wheel
  const raw = wrap(st.yaw - (inp.tractorYaw || 0));
  st.hinge = Math.max(-c.maxHingeRad, Math.min(c.maxHingeRad, raw));
  st.yaw = wrap((inp.tractorYaw || 0) + st.hinge);
  if (Math.abs(raw) > c.maxHingeRad) st.yawRate = 0;   // against the stop: no further rotation

  // what the tractor feels: the same force, opposite, and its moment about the hitch
  st.momentNm = force * c.lenM;
  return st;
}

// The force the tractor gets back at the fifth wheel, in its own frame:
// lateral (positive to the tractor's right) and longitudinal (positive forwards).
export function hitchFeedback(st, inp) {
  const yaw = st.yaw;
  const f = { x: Math.sin(yaw), z: Math.cos(yaw) };
  const r = { x: Math.cos(yaw), z: -Math.sin(yaw) };
  const fx = -st.forceN * r.x;
  const fz = -st.forceN * r.z;
  const ty = inp.tractorYaw || 0;
  const tf = { x: Math.sin(ty), z: Math.cos(ty) };
  const tr = { x: Math.cos(ty), z: -Math.sin(ty) };
  return { lat: fx * tr.x + fz * tr.z, long: fx * tf.x + fz * tf.z, moment: st.momentNm };
}
