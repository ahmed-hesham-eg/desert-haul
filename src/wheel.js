import * as THREE from 'three';

// Steering wheel rig.
//
// The problem this solves: a wheel model is raked back, so its node origin and
// its own axes do not line up with the wheel's plane. Rotating the node about
// any of its own axes makes the rim precess - it wobbles around the column
// instead of turning in its own plane. And because the node origin sits a
// couple of centimetres off the hub, even the right axis makes the rim orbit.
//
// So: find the wheel's true centre and its true axis from the geometry itself,
// mount a pivot on that axis at the hub, and spin only the pivot. Then the rim
// turns flat in its own plane for any model, with no hand-fitted numbers.
//
// The angle fed in is the same number the on-screen control shows, so the two
// can never disagree.

// Fit the wheel: returns { mount, spin, centre, axis } in the node's parent space.
export function installWheelSpin(wheelNode) {
  const parent = wheelNode.parent || wheelNode;

  const { centre, axis } = wheelFrame(wheelNode);
  if (!centre || !axis) return null;

  wheelNode.updateMatrix();
  const local = wheelNode.matrix.clone();          // node -> parent

  const mount = new THREE.Group();
  mount.name = 'wheelMount';
  mount.position.copy(centre.clone().applyMatrix4(local));
  mount.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), axis.clone().transformDirection(local));

  const spin = new THREE.Group();
  spin.name = 'wheelSpin';
  mount.add(spin);
  parent.add(mount);

  // keep the wheel exactly where it was: child local = inverse(mount) * child
  mount.updateMatrix();
  const keep = new THREE.Matrix4().copy(mount.matrix).invert().multiply(local);
  wheelNode.matrix.copy(keep);
  wheelNode.matrix.decompose(wheelNode.position, wheelNode.quaternion, wheelNode.scale);
  if (wheelNode.parent) wheelNode.parent.remove(wheelNode);
  spin.add(wheelNode);

  return { mount, spin, centre: mount.position.clone(), axis: mount.quaternion.clone() };
}

// Hub centre and wheel axis of a wheel mesh, in the node's own local space.
// Centre = vertex centroid (a wheel is symmetric about its hub).
// Axis   = least-spread direction of the vertices: for a wheel that is the
//          direction through the hub, because the rim is wide and the wheel
//          is thin.
function wheelFrame(node) {
  let geometry = null;
  node.traverse((o) => { if (!geometry && o.isMesh && o.geometry && o.geometry.attributes.position) geometry = o.geometry; });
  if (!geometry) return {};
  const pos = geometry.attributes.position;

  // accumulate covariance about the centroid in one pass
  const n = pos.count;
  if (n < 32) return {};
  let cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < n; i++) { cx += pos.getX(i); cy += pos.getY(i); cz += pos.getZ(i); }
  cx /= n; cy /= n; cz /= n;

  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz packed
  for (let i = 0; i < n; i++) {
    const x = pos.getX(i) - cx, y = pos.getY(i) - cy, z = pos.getZ(i) - cz;
    C[0] += x * x; C[1] += x * y; C[2] += x * z;
    C[3] += y * y; C[4] += y * z; C[5] += z * z;
  }
  // symmetric 3x3 from the packed upper triangle
  const M = [[C[0], C[1], C[2]], [C[1], C[3], C[4]], [C[2], C[4], C[5]]];

  const v1 = powerIterate(M, [1, 0, 0], 64);
  // deflate v1 out and take the next direction, so v3 = v1 x v2 is the thin one
  const l1 = quad(M, v1);
  const M2 = M.map((row, i) => row.map((val, j) => val - l1 * v1[i] * v1[j]));
  const v2 = powerIterate(M2, [0, 1, 0], 64);
  const axis = cross(v1, v2);
  const len = Math.hypot(axis[0], axis[1], axis[2]);
  if (!len) return {};

  return {
    centre: new THREE.Vector3(cx, cy, cz),
    axis: new THREE.Vector3(axis[0] / len, axis[1] / len, axis[2] / len),
  };
}

function powerIterate(M, seed, iters) {
  let v = seed.slice();
  for (let k = 0; k < iters; k++) {
    const w = [
      M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
      M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
      M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2],
    ];
    const l = Math.hypot(w[0], w[1], w[2]);
    if (l < 1e-12) return v;
    v = [w[0] / l, w[1] / l, w[2] / l];
  }
  return v;
}

function quad(M, v) {
  return v[0] * (M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2])
    + v[1] * (M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2])
    + v[2] * (M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2]);
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

// Visual travel of the wheel, each way. A full turn of travel in total.
export const WHEEL_LOCK = Math.PI;
