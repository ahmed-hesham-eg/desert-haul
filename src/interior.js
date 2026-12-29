import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const MATS = {
  dash: new THREE.MeshStandardMaterial({ color: 0x4b4f58, roughness: 0.86, metalness: 0.05 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x5d616a, roughness: 0.60, metalness: 0.18 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd3d6da, roughness: 0.24, metalness: 1.0 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x2b2d35, roughness: 0.97, metalness: 0.0 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x2e3036, roughness: 0.80, metalness: 0.05 }),
  amber: new THREE.MeshStandardMaterial({ color: 0xffb24a, emissive: 0xff8a1e, emissiveIntensity: 1.6, roughness: 0.5 }),
  red: new THREE.MeshStandardMaterial({ color: 0xd02a1c, emissive: 0x7a0f06, emissiveIntensity: 1.0, roughness: 0.6 }),
  plate: new THREE.MeshStandardMaterial({ color: 0xe9e4d6, roughness: 0.6 }),
};

function collector() {
  const buckets = new Map();
  const push = (key, geo, pos, rot) => {
    if (rot) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])));
    if (pos) geo.translate(pos[0], pos[1], pos[2]);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(geo);
  };
  const box = (key, w, h, d, pos, rot) => push(key, new THREE.BoxGeometry(w, h, d), pos, rot);
  const cyl = (key, r1, r2, h, seg, pos, rot) => push(key, new THREE.CylinderGeometry(r1, r2, h, seg), pos, rot);
  const build = (parent) => {
    for (const [key, list] of buckets) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, MATS[key]);
      mesh.castShadow = key !== 'seat' && key !== 'dash';
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    buckets.clear();
  };
  return { box, cyl, push, build };
}

function gaugeTexture() {
  const W = 512, H = 220;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#0b0c0e'; c.fillRect(0, 0, W, H);
  const dial = (cx, cy, r, label, max, step) => {
    c.save();
    c.strokeStyle = '#4a4e57'; c.lineWidth = 2;
    c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.stroke();
    c.strokeStyle = '#cfd4dc';
    for (let v = 0; v <= max; v += step) {
      const a = -Math.PI * 1.25 + (v / max) * Math.PI * 2.5;
      const big = v % (step * 2) === 0;
      c.lineWidth = big ? 3 : 1.6;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
      c.lineTo(cx + Math.cos(a) * r * 0.96, cy + Math.sin(a) * r * 0.96);
      c.stroke();
    }
    c.fillStyle = '#8b9099';
    c.font = '600 15px ui-sans-serif, system-ui, sans-serif';
    c.textAlign = 'center';
    c.fillText(label, cx, cy + r * 0.55);
    c.restore();
  };
  dial(140, 110, 84, 'RPM x100', 20, 2);
  dial(372, 110, 84, 'KM/H', 120, 10);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Cabin interior, built in the cab's own local space (see veh.js): the cab
// floor sits at y = -0.20, the belt line at y = 1.02, the headlining at 2.40,
// the windscreen at z = 1.25, the back wall at z = -1.05, half width 1.25.
// The driver's eye is at (0.58, 1.42, 0.36), so the wheel and the dash have to
// sit forward of that and below the belt line or they block the road.
export function buildCab() {
  const group = new THREE.Group();
  group.name = 'cabInterior';
  const col = collector();

  // floor, firewall, transmission tunnel
  col.box('dash', 2.42, 0.06, 2.24, [0, -0.19, 0.06]);
  col.box('dash', 2.40, 0.62, 0.14, [0, 0.34, 1.16]);
  col.box('dash', 0.44, 0.30, 1.90, [0, 0.02, 0.10]);

  // dashboard: lower fascia, main pad, front lip under the screen
  col.box('dash', 2.38, 0.34, 0.50, [0, 0.58, 0.80]);
  col.box('trim', 2.38, 0.10, 0.56, [0, 0.81, 0.78]);
  col.box('dash', 2.38, 0.30, 0.20, [0, 0.98, 1.10]);
  // centre stack with vents and a switch strip
  col.box('trim', 0.42, 0.34, 0.12, [-0.24, 0.66, 1.02]);
  for (let i = 0; i < 3; i++) col.box('rubber', 0.09, 0.05, 0.03, [-0.38 + i * 0.14, 0.72, 1.09]);
  for (let i = 0; i < 4; i++) col.box('chrome', 0.05, 0.03, 0.03, [-0.34 + i * 0.11, 0.58, 1.09]);

  // instrument binnacle hood over the cluster
  col.box('dash', 0.76, 0.46, 0.30, [0.52, 1.06, 1.02]);
  col.box('trim', 0.78, 0.04, 0.12, [0.52, 1.30, 0.90]);

  // seats: driver on the left, passenger opposite
  for (const s of [1, -1]) {
    const x = s * 0.58;
    col.box('seat', 0.58, 0.15, 0.56, [x, 0.14, -0.06]);
    col.box('seat', 0.56, 0.92, 0.18, [x, 0.66, -0.44], [-0.10, 0, 0]);
    col.box('seat', 0.34, 0.26, 0.16, [x, 1.20, -0.52], [-0.10, 0, 0]);
    col.box('rubber', 0.50, 0.06, 0.44, [x, 0.21, -0.04]);
  }
  // centre console between the seats
  col.box('trim', 0.36, 0.46, 0.92, [0, 0.18, 0.02]);
  col.box('rubber', 0.30, 0.05, 0.60, [0, 0.42, -0.10]);
  col.cyl('chrome', 0.016, 0.016, 0.34, 8, [0, 0.60, 0.24], [0.30, 0, 0]);
  col.push('rubber', new THREE.SphereGeometry(0.05, 10, 8), [0, 0.76, 0.19]);

  // door cards, armrests, grab handles, window sills
  for (const s of [-1, 1]) {
    col.box('trim', 0.06, 0.86, 2.00, [s * 1.19, 0.52, 0.10]);
    col.box('trim', 0.16, 0.09, 0.86, [s * 1.10, 0.80, 0.30]);
    col.box('rubber', 0.04, 0.14, 0.26, [s * 1.14, 0.90, 0.76]);
    col.box('dash', 0.07, 0.10, 1.90, [s * 1.19, 0.98, 0.10]);
  }

  // A-pillars, header over the screen, headlining, back wall
  for (const s of [-1, 1]) col.box('rubber', 0.15, 1.38, 0.19, [s * 1.13, 1.64, 1.12], [0, 0, s * 0.03]);
  col.box('rubber', 2.32, 0.18, 0.22, [0, 2.26, 1.08]);
  col.box('trim', 2.36, 0.05, 2.18, [0, 2.40, 0.06]);
  col.box('dash', 2.30, 1.70, 0.06, [0, 1.52, -1.02]);
  // sun visors and the interior mirror
  for (const s of [-1, 1]) col.box('trim', 0.92, 0.06, 0.30, [s * 0.56, 2.20, 1.02], [0.30, 0, 0]);
  col.box('rubber', 0.26, 0.10, 0.05, [0, 2.14, 1.06]);

  col.build(group);

  // --- instrument cluster ---
  const cluster = new THREE.Group();
  cluster.position.set(0.52, 1.20, 0.86);
  cluster.rotation.y = Math.PI;
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.56, 0.24),
    new THREE.MeshStandardMaterial({ map: gaugeTexture(), roughness: 0.5, metalness: 0.1, emissive: 0x0a0b0d, emissiveIntensity: 0.6 })
  );
  cluster.add(face);
  const needle = (x, len, color) => {
    const g = new THREE.Group();
    g.position.set(x, 0.005, 0.006);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.008, len, 0.004),
      new THREE.MeshBasicMaterial({ color }));
    m.position.y = len / 2 - 0.012;
    g.add(m);
    cluster.add(g);
    return g;
  };
  const rpmNeedle = needle(-0.128, 0.072, 0xff5a3c);
  const spdNeedle = needle(0.128, 0.072, 0xffd08a);
  group.add(cluster);

  // --- steering wheel ---
  const wheel = new THREE.Group();
  wheel.position.set(0.52, 0.95, 0.82);
  wheel.rotation.order = 'YXZ';
  wheel.rotation.y = Math.PI;
  wheel.rotation.x = 0.26;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.034, 12, 40), MATS.rubber);
  rim.castShadow = true;
  wheel.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.05, 18), MATS.trim);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.20, 0.05, 0.024), MATS.trim);
    spoke.position.set(Math.cos(a) * 0.115, Math.sin(a) * 0.115, -0.012);
    spoke.rotation.z = a;
    wheel.add(spoke);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.008, 6, 28), MATS.chrome);
  ring.position.z = -0.016;
  wheel.add(ring);
  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.022, 16), MATS.chrome);
  badge.rotation.x = Math.PI / 2;
  badge.position.z = 0.032;
  wheel.add(badge);
  group.add(wheel);

  // steering column, angled down to the dash
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.062, 0.40, 12), MATS.trim);
  column.rotation.x = Math.PI / 2 - 0.30;
  column.position.set(0.52, 0.86, 0.96);
  group.add(column);

  // cabin light so the interior is readable with the sun outside
  const light = new THREE.PointLight(0xffe8cc, 0.9, 6, 2);
  light.position.set(0.30, 1.95, 0.10);
  group.add(light);
  const light2 = new THREE.PointLight(0xffd9b0, 0.5, 4, 2);
  light2.position.set(0.52, 1.05, 0.95);
  group.add(light2);

  return { group, wheel, rpmNeedle, spdNeedle, light, light2 };
}

// Extras that make the rig read as a heavy truck from outside.
export function buildDetails(model, trailerPivot) {
  const group = new THREE.Group();
  group.name = 'truckDetails';
  const col = collector();

  // roof marker lights (five amber lamps on the cab roof)
  for (let i = 0; i < 5; i++) {
    col.box('amber', 0.085, 0.055, 0.06, [-0.48 + i * 0.24, 3.31, 8.62]);
  }
  // air horns
  for (const s of [-1, 1]) {
    col.cyl('chrome', 0.052, 0.052, 0.46, 10, [s * 0.52, 3.28, 7.95], [Math.PI / 2, 0, 0]);
  }
  // sun visor over the windscreen
  col.box('trim', 2.10, 0.055, 0.34, [0, 3.18, 9.02], [-0.22, 0, 0]);
  // front plate
  col.box('plate', 0.46, 0.13, 0.025, [0, 0.78, 10.16]);
  // rear mud flaps on the tractor
  for (const s of [-1, 1]) col.box('rubber', 0.44, 0.62, 0.03, [s * 0.95, 0.33, 0.62]);

  col.build(group);
  model.add(group);

  if (trailerPivot) {
    const tg = new THREE.Group();
    const tc = collector();
    for (const s of [-1, 1]) tc.box('rubber', 0.46, 0.66, 0.03, [s * 0.96, -0.55, -9.30]);
    // side marker lamps down the trailer rails
    for (const s of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        tc.box(i % 2 ? 'amber' : 'red', 0.05, 0.05, 0.09, [s * 1.30, -0.30, -1.6 - i * 1.9]);
      }
    }
    tc.build(tg);
    trailerPivot.add(tg);
  }
  return group;
}
