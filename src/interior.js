import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const MATS = {
  dash: new THREE.MeshStandardMaterial({ color: 0x34373d, roughness: 0.88, metalness: 0.04 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x4d5058, roughness: 0.62, metalness: 0.16 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd3d6da, roughness: 0.24, metalness: 1.0 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x24262e, roughness: 0.98, metalness: 0.0 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x121316, roughness: 0.95, metalness: 0.0 }),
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

// Cab interior. Local space = model space shifted by the cab pivot (0, 0.95, 5.6).
export function buildCab() {
  const group = new THREE.Group();
  group.name = 'cabInterior';
  const col = collector();

  // floor and firewall
  col.box('dash', 2.28, 0.07, 4.7, [0, 0.10, 0.85]);
  col.box('dash', 2.28, 0.95, 0.10, [0, 0.62, 3.02]);

  // dashboard slab, top pad and lower kick panel
  col.box('dash', 2.26, 0.42, 0.62, [0, 0.80, 2.72]);
  col.box('trim', 2.30, 0.11, 0.80, [0, 1.05, 2.62]);
  col.box('dash', 2.26, 0.34, 0.30, [0, 0.36, 2.55]);

  // instrument binnacle + cluster housing
  col.box('dash', 0.66, 0.30, 0.34, [0.58, 1.16, 2.36]);

  // centre console, vents and switch strip
  col.box('trim', 0.44, 0.26, 0.34, [-0.42, 1.02, 2.70]);
  for (let i = 0; i < 3; i++) col.box('rubber', 0.10, 0.07, 0.04, [-0.60 + i * 0.18, 1.02, 2.88]);

  // door cards and armrests
  for (const s of [-1, 1]) {
    col.box('trim', 0.07, 1.05, 2.55, [s * 1.14, 0.62, 1.05]);
    col.box('trim', 0.13, 0.09, 1.00, [s * 1.07, 0.52, 1.15]);
    col.box('rubber', 0.05, 0.16, 0.30, [s * 1.10, 0.80, 1.35]);
  }

  // A-pillars, header, rear wall
  for (const s of [-1, 1]) col.box('trim', 0.085, 1.22, 0.11, [s * 1.04, 1.63, 3.34], [0, 0, s * 0.05]);
  col.box('trim', 2.16, 0.13, 0.22, [0, 2.14, 3.34]);
  col.box('dash', 2.32, 0.08, 4.40, [0, 2.25, 0.55]);
  col.box('dash', 2.26, 1.75, 0.09, [0, 0.95, -1.42]);

  // sun visor + interior mirror

  // seat
  col.box('seat', 0.60, 0.14, 0.56, [0.58, 0.30, 0.52]);
  col.box('seat', 0.60, 1.00, 0.16, [0.58, 1.05, 0.12], [-0.10, 0, 0]);
  col.box('seat', 0.34, 0.22, 0.14, [0.58, 1.62, 0.08]);

  // gear lever on the console
  col.box('trim', 0.30, 0.34, 0.70, [-0.10, 0.38, 1.55]);
  col.cyl('chrome', 0.018, 0.018, 0.42, 8, [-0.10, 0.74, 1.30], [0.25, 0, 0]);
  col.push('rubber', new THREE.SphereGeometry(0.055, 10, 8), [-0.10, 0.95, 1.24]);

  col.build(group);

  // --- instrument cluster ---
  const cluster = new THREE.Group();
  cluster.position.set(0.58, 1.16, 2.18);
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
  wheel.position.set(0.58, 1.22, 2.04);
  wheel.rotation.order = 'YXZ';
  wheel.rotation.y = Math.PI;
  wheel.rotation.x = 0.36;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.030, 10, 36), MATS.rubber);
  rim.castShadow = true;
  wheel.add(rim);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.045, 16), MATS.trim);
  hub.rotation.x = Math.PI / 2;
  wheel.add(hub);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 - Math.PI / 2;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.235, 0.042, 0.022), MATS.chrome);
    spoke.position.set(Math.cos(a) * 0.128, Math.sin(a) * 0.128, 0);
    spoke.rotation.z = a;
    wheel.add(spoke);
  }
  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.02, 16), MATS.chrome);
  badge.rotation.x = Math.PI / 2;
  badge.position.z = 0.03;
  wheel.add(badge);
  group.add(wheel);

  // steering column
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.52, 12), MATS.trim);
  column.rotation.x = Math.PI / 2 - 0.36;
  column.position.set(0.58, 1.02, 2.26);
  group.add(column);

  // cabin light so the interior is readable with the sun outside
  const light = new THREE.PointLight(0xffe8cc, 0.0, 7, 2);
  light.position.set(0.45, 1.95, 1.35);
  group.add(light);
  const light2 = new THREE.PointLight(0xffd9b0, 0.0, 4, 2);
  light2.position.set(0.58, 1.25, 2.35);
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
