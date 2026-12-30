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
  // The pivot's own origin is NOT the wheel's centre, so a fixed radius from it cuts the
  // rim in half (measured: the crown sat past 0.30 m while the rest sat at 0.26 m). Fit the
  // rim's own circle first and measure from its centre.
  const PLANE_M = opts.planeM || 0.09;     // rim thickness either side of the wheel plane
  const BAND = opts.band || 1.45;          // rim outer skin: 1.45 x the fitted rim radius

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
  const inv = new THREE.Matrix4().copy(spin.matrixWorld).invert();
  const parentInv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
  const v = new THREE.Vector3();

  const meshes = [];
  spin.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes.position) meshes.push(o); });

  // ---- fit the rim's own circle ----
  // Fit in each mesh's OWN local frame, where the model author laid the rim out on a plane,
  // and keep the cleanest fit. The pivot frame is not the wheel plane (the pivot axis came
  // from the first mesh, which is the column), so fitting there smears the ring: measured
  // residual 40-70 percent. In mesh space the same ring fits at a few percent.
  const fitCircle = (list) => {
    let n = list.length, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0, sxz = 0, syz = 0, sz = 0;
    for (const p of list) {
      const z = p.x * p.x + p.y * p.y;
      sx += p.x; sy += p.y; sxx += p.x * p.x; syy += p.y * p.y; sxy += p.x * p.y;
      sxz += p.x * z; syz += p.y * z; sz += z;
    }
    const M = [[sxx, sxy, sx], [sxy, syy, sy], [sx, sy, n]], rhs = [sxz, syz, sz];
    const det = M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1])
      - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0])
      + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
    if (Math.abs(det) < 1e-14) return null;
    const co = [
      [M[1][1] * M[2][2] - M[1][2] * M[2][1], M[0][2] * M[2][1] - M[0][1] * M[2][2], M[0][1] * M[1][2] - M[0][2] * M[1][1]],
      [M[1][2] * M[2][0] - M[1][0] * M[2][2], M[0][0] * M[2][2] - M[0][2] * M[2][0], M[0][2] * M[1][0] - M[0][0] * M[1][2]],
      [M[1][0] * M[2][1] - M[1][1] * M[2][0], M[0][1] * M[2][0] - M[0][0] * M[2][1], M[0][0] * M[1][1] - M[0][1] * M[1][0]]
    ];
    const sol = co.map((row) => row.reduce((t, val, i) => t + val * rhs[i], 0) / det);
    const cx = sol[0] / 2, cy = sol[1] / 2;
    const r = Math.sqrt(Math.max(1e-12, sol[2] + cx * cx + cy * cy));
    return { cx, cy, r };
  };
  const fitInLocal = (mesh, m2s) => {
    const pos = mesh.geometry.attributes.position;
    const all = [];
    for (let i = 0; i < pos.count; i++) all.push({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) });
    let fit = fitCircle(all);
    if (!fit) return null;
    for (let it = 0; it < 5; it++) {
      const sel = all.filter((p) => Math.abs(Math.hypot(p.x - fit.cx, p.y - fit.cy) - fit.r) < fit.r * (it < 2 ? 0.3 : 0.12));
      if (sel.length < 24) break;
      const nx = fitCircle(sel);
      if (!nx) break;
      fit = nx;
    }
    const sel = all.filter((p) => Math.abs(Math.hypot(p.x - fit.cx, p.y - fit.cy) - fit.r) < fit.r * 0.12);
    let res2 = 0;
    for (const p of sel) { const d = Math.hypot(p.x - fit.cx, p.y - fit.cy) - fit.r; res2 += d * d; }
    let zs = 0; for (const p of sel) zs += p.z;
    // the ring's own centroid, in the pivot's space: a symmetric ring's centroid IS its centre,
    // and unlike the fitted plane this needs no assumption about which way the wheel faces
    const c3 = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    for (const p of sel) { tmp.set(p.x, p.y, p.z).applyMatrix4(m2s); c3.add(tmp); }
    if (sel.length) c3.multiplyScalar(1 / sel.length);
    return { cx: fit.cx, cy: fit.cy, r: fit.r, n: sel.length, z: sel.length ? zs / sel.length : 0,
      centrePivot: c3, residual: sel.length ? Math.sqrt(res2 / sel.length) : 1e9 };
  };
  const meshFits = [];
  for (const mesh of meshes) {
    if (Array.isArray(mesh.material)) continue;
    const m2s = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    const f = fitInLocal(mesh, m2s);
    if (!f) continue;
    meshFits.push({ mesh, f, m2s, pct: 100 * f.residual / f.r });
  }
  // The rim is the smaller of the rings the model contains (the housing forms a wider one),
  // so take the tightest clean fit. Object_6 fits at 0.239 m and the model lane, working
  // from the source, independently measured 3.071 units = 0.238 m.
  const good = meshFits.filter((m) => m.f.n >= 200 && m.pct <= 15)
    .sort((a, b) => (a.f.r * a.m2s.getMaxScaleOnAxis()) - (b.f.r * b.m2s.getMaxScaleOnAxis()))[0];
  if (!good) return { ok: false, why: 'no usable circle fit' };

  // the fitted circle, in the pivot's own space
  const cW = good.f.centrePivot.clone();
  const nW = new THREE.Vector3(0, 0, 1).transformDirection(good.m2s).normalize();
  const fit = { cx: cW.x, cy: cW.y, r: good.f.r * good.m2s.getMaxScaleOnAxis() };  // pivot units
  const limZ = PLANE_M / unit;                  // pivot units
  const limR = fit.r * BAND;

  // ---- pass 1: plan ----
  const plan = [];
  const histMap = {};
  for (const mesh of meshes) {
    if (Array.isArray(mesh.material)) { plan.push({ mesh, skip: 'multi-material' }); continue; }
    const g = mesh.geometry;
    const pos = g.attributes.position;
    const m2s = new THREE.Matrix4().multiplyMatrices(inv, mesh.matrixWorld);
    let maxD = 0, maxZ = 0;
    const rel = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m2s);
      rel.subVectors(v, cW);
      const ax = Math.abs(rel.dot(nW));
      maxD = Math.max(maxD, Math.max(0, rel.length() ** 2 - ax * ax) ** 0.5);
      maxZ = Math.max(maxZ, ax);
    }
    const index = g.index;
    const triCount = index ? index.count / 3 : pos.count / 3;
    const keep = [], move = [];
    let rimKept = 0, rimMoved = 0;
    for (let t = 0; t < triCount; t++) {
      let d = 0, z = 0, isRim = true;
      for (let k = 0; k < 3; k++) {
        const i = index ? index.getX(t * 3 + k) : t * 3 + k;
        v.fromBufferAttribute(pos, i).applyMatrix4(m2s);
        rel.subVectors(v, cW);
        const dd = rel.length();                 // true 3D distance from the fitted hub centre
        d += dd; z += Math.abs(rel.dot(nW));
        if (!(dd >= fit.r * 0.85 && dd <= fit.r * BAND)) isRim = false;
      }
      d /= 3; z /= 3;
      const turns = d <= limR;
      (turns ? keep : move).push(t);
      if (isRim) { if (turns) rimKept++; else rimMoved++; }
    }
    for (let t = 0; t < triCount; t++) {
      let d = 0, z = 0;
      for (let k = 0; k < 3; k++) {
        const i = index ? index.getX(t * 3 + k) : t * 3 + k;
        v.fromBufferAttribute(pos, i).applyMatrix4(m2s);
        rel.subVectors(v, cW);
        const ax = Math.abs(rel.dot(nW));
        d += Math.max(0, rel.length() ** 2 - ax * ax) ** 0.5; z += ax;
      }
      d = (d / 3) * unit; z = (z / 3) * unit;
      const key = (Math.floor(d / 0.02) * 0.02).toFixed(2);
      const h = histMap[key] || (histMap[key] = { n: 0, z: 0, zmax: 0 });
      h.n++; h.z += z; h.zmax = Math.max(h.zmax, z);
    }
    plan.push({ mesh, keep, move, rimKept, rimMoved, triCount, maxD_m: +(maxD * unit).toFixed(3), maxZ_m: +(maxZ * unit).toFixed(3) });
  }

  const turning = plan.filter((p) => !p.skip).reduce((n, p) => n + p.keep.length, 0);
  const rimKeptAll = plan.reduce((n, p) => n + (p.rimKept || 0), 0);
  const rimMovedAll = plan.reduce((n, p) => n + (p.rimMoved || 0), 0);
  const report = {
    ok: true, unit: +unit.toFixed(5), hist: null,
    fit: { cx_m: +(fit.cx * unit).toFixed(4), cy_m: +(fit.cy * unit).toFixed(4), r_m: +(fit.r * unit).toFixed(4), limR_m: +(limR * unit).toFixed(4),
      normal: nW.toArray().map((x) => +x.toFixed(3)), residual_pct: +good.pct.toFixed(2),
      from: good.mesh.name || '(anon)', fits: meshFits.map((m) => ({ name: m.mesh.name || '(anon)', r_m: +(m.f.r * m.m2s.getMaxScaleOnAxis() * unit).toFixed(3), n: m.f.n, pct: +m.pct.toFixed(2) })) },
    limR_m: +(limR * unit).toFixed(4), limZ_m: PLANE_M,
    turningTris: turning, rimKept: rimKeptAll, rimMoved: rimMovedAll,
    meshes: plan.map((p) => ({ name: p.mesh.name || '(anon)', skip: p.skip || null, kept: p.keep ? p.keep.length : 0,
      moved: p.move ? p.move.length : 0, rimKept: p.rimKept || 0, rimMoved: p.rimMoved || 0,
      maxD_m: p.maxD_m, maxZ_m: p.maxZ_m }))
  };
  report.hist = Object.entries(histMap).sort((a, b) => +a[0] - +b[0])
    .map(([k, h]) => [ +k, h.n, +(h.z / h.n).toFixed(3), +h.zmax.toFixed(3) ]);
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
