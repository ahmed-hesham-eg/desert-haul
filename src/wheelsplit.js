import * as THREE from 'three';

// The steering-wheel pivot must carry the rim, and only the rim.
//
// Measured on the live build (2026-12-30): the node that gets spun holds two meshes.
// In the pivot's own frame (12.91 model units to the metre):
//   Object_6  (Default):  max radius 0.24 m, max |z| 0.28 m -> the column
//   Object_18 (Leather):  rim ring at radius 0.255-0.279 m, but reaches 0.90 m
//                         -> the rim AND a housing running off the wheel plane
// Rotating that pivot swept a 1.8 m assembly through the cab: at 180 deg the wheel's
// visible footprint went 63,467 px -> 318,481 px and covered 26,466 px of the cluster.
// So: the rim turns, everything else stays put.
//
// The cut is measured, not fitted. Plan first, verify, then mutate: if the plan would
// leave the rim behind or move part of it, nothing is touched and the caller is told.
export function splitWheelSpin(spin, opts = {}) {
  const RADIUS_M = opts.radiusM || 0.30;   // rim outer radius is 0.279 m
  const PLANE_M = opts.planeM || 0.10;     // rim thickness is a few cm
  const COLUMN_M = opts.columnM || 0.15;   // a mesh reaching this far off the plane is the column

  const parent = spin.parent || spin;
  if (!parent) return { ok: false, why: 'no parent' };

  // world matrices are stale this early in the load, so refresh from the top of the tree
  let top = spin;
  while (top.parent) top = top.parent;
  top.updateMatrixWorld(true);

  const ws = new THREE.Vector3();
  spin.getWorldScale(ws);
  const unit = ws.x || 1;                  // pivot-local units -> metres
  if (!(unit > 1e-6)) return { ok: false, why: 'degenerate scale' };
  const limR = RADIUS_M / unit;
  const limZ = PLANE_M / unit;
  const colZ = COLUMN_M / unit;

  const inv = new THREE.Matrix4().copy(spin.matrixWorld).invert();
  const parentInv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const v = new THREE.Vector3();

  const meshes = [];
  spin.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes.position) meshes.push(o); });

  // ---- pass 1: plan ----
  const plan = [];
  for (const mesh of meshes) {
    if (Array.isArray(mesh.material)) { plan.push({ mesh, skip: 'multi-material' }); continue; }
    const g = mesh.geometry;
    const pos = g.attributes.position;
    const m2s = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    let maxR = 0, maxZ = 0;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m2s);
      maxR = Math.max(maxR, Math.hypot(v.x, v.y));
      maxZ = Math.max(maxZ, Math.abs(v.z));
    }
    const wholeColumn = maxR <= limR && maxZ > colZ;
    const index = g.index;
    const triCount = index ? index.count / 3 : pos.count / 3;
    const keep = [], move = [];
    let rimKept = 0, rimMoved = 0;
    for (let t = 0; t < triCount; t++) {
      let r = 0, z = 0, isRim = true;
      for (let k = 0; k < 3; k++) {
        const i = index ? index.getX(t * 3 + k) : t * 3 + k;
        v.fromBufferAttribute(pos, i).applyMatrix4(m2s);
        const rr = Math.hypot(v.x, v.y);
        r += rr; z += Math.abs(v.z);
        if (!(rr >= limR * 0.8 && rr <= limR && Math.abs(v.z) <= limZ * 0.5)) isRim = false;
      }
      r /= 3; z /= 3;
      const turns = !wholeColumn && r <= limR && z <= limZ;
      (turns ? keep : move).push(t);
      if (isRim) { if (turns) rimKept++; else rimMoved++; }
    }
    plan.push({ mesh, keep, move, rimKept, rimMoved, triCount, maxR: +(maxR * unit).toFixed(3), maxZ: +(maxZ * unit).toFixed(3), wholeColumn });
  }

  const turning = plan.filter((p) => !p.skip).reduce((n, p) => n + p.keep.length, 0);
  const rimKeptAll = plan.reduce((n, p) => n + (p.rimKept || 0), 0);
  const rimMovedAll = plan.reduce((n, p) => n + (p.rimMoved || 0), 0);
  const report = {
    ok: true, unit: +unit.toFixed(5), limR_m: RADIUS_M, limZ_m: PLANE_M,
    turningTris: turning, rimKept: rimKeptAll, rimMoved: rimMovedAll,
    meshes: plan.map((p) => ({ name: p.mesh.name || '(anon)', skip: p.skip || null, kept: p.keep ? p.keep.length : 0,
      moved: p.move ? p.move.length : 0, rimKept: p.rimKept || 0, rimMoved: p.rimMoved || 0,
      maxR_m: p.maxR, maxZ_m: p.maxZ, wholeColumn: !!p.wholeColumn }))
  };
  // a rim that does not turn, or a rim split down the middle, means the cut is wrong
  if (rimKeptAll === 0) return Object.assign(report, { ok: false, why: 'no rim left in the pivot' });
  if (rimMovedAll > 0) return Object.assign(report, { ok: false, why: 'cut runs through the rim' });
  if (turning === 0) return Object.assign(report, { ok: false, why: 'nothing left to turn' });

  // ---- pass 2: apply ----
  for (const p of plan) {
    if (p.skip) continue;
    const mesh = p.mesh, g = mesh.geometry;
    if (!p.move.length) continue;
    const worldOf = new THREE.Matrix4().multiplyMatrices(parentInv, mesh.matrixWorld);
    if (!p.keep.length) {
      parent.add(mesh);
      worldOf.decompose(mesh.position, mesh.quaternion, mesh.scale);
      continue;
    }
    const index = g.index;
    const tri = (t, k) => (index ? index.getX(t * 3 + k) : t * 3 + k);
    // clone the geometry and re-index it: that keeps every attribute exactly as the
    // loader made it (normalised, interleaved, skinning) instead of rebuilding arrays
    const cut = (tris) => {
      const out = g.clone();
      const a = new Uint32Array(tris.length * 3);
      let o = 0;
      for (const t of tris) for (let k = 0; k < 3; k++) a[o++] = tri(t, k);
      out.setIndex(new THREE.BufferAttribute(a, 1));
      out.clearGroups();
      return out;
    };
    const outer = new THREE.Mesh(cut(p.move), mesh.material);
    outer.name = (mesh.name || 'wheel') + '_static';
    outer.castShadow = mesh.castShadow;
    outer.receiveShadow = mesh.receiveShadow;
    parent.add(outer);
    worldOf.decompose(outer.position, outer.quaternion, outer.scale);
    mesh.geometry = cut(p.keep);
  }

  spin.updateMatrixWorld(true);
  return report;
}
