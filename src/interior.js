import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function grainTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const c = cv.getContext('2d');
  c.fillStyle = '#808080';
  c.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * S, y = Math.random() * S;
    const v = 110 + Math.random() * 70;
    c.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.35)';
    c.fillRect(x, y, 1.6, 1.6);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  return t;
}
const GRAIN = grainTexture();

const MATS = {
  dash: new THREE.MeshStandardMaterial({ color: 0x5b5045, roughness: 0.92, metalness: 0.04, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.004, emissive: 0x241c15, emissiveIntensity: 0.55 }),
  trim: new THREE.MeshStandardMaterial({ color: 0x7d7064, roughness: 0.74, metalness: 0.10, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.003, emissive: 0x2b241c, emissiveIntensity: 0.45 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xd3d6da, roughness: 0.24, metalness: 1.0 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x33302c, roughness: 0.97, metalness: 0.0 }),
  skin: new THREE.MeshStandardMaterial({ color: 0x9c6f4f, roughness: 0.78, metalness: 0.0 }),
  sleeve: new THREE.MeshStandardMaterial({ color: 0x24252a, roughness: 0.95, metalness: 0.0 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x2e3036, roughness: 0.80, metalness: 0.05 }),
  amber: new THREE.MeshStandardMaterial({ color: 0xffb24a, emissive: 0xff8a1e, emissiveIntensity: 1.6, roughness: 0.5 }),
  red: new THREE.MeshStandardMaterial({ color: 0xd02a1c, emissive: 0x7a0f06, emissiveIntensity: 1.0, roughness: 0.6 }),
  plate: new THREE.MeshStandardMaterial({ color: 0xe9e4d6, roughness: 0.6 }),
  head: new THREE.MeshStandardMaterial({ color: 0x9a938a, roughness: 0.96, metalness: 0.0, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.002, emissive: 0x24211d, emissiveIntensity: 0.5 }),
};

function collector() {
  const buckets = new Map();
  const push = (key, geo, pos, rot) => {
    if (geo.index) geo = geo.toNonIndexed();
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
  const W = 1024, H = 440;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');

  // panel: dark leather-ish face with a soft vignette
  const bg = c.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#101216');
  bg.addColorStop(0.55, '#0a0b0e');
  bg.addColorStop(1, '#05060a');
  c.fillStyle = bg;
  c.fillRect(0, 0, W, H);
  const vig = c.createRadialGradient(W * 0.5, H * 0.45, H * 0.1, W * 0.5, H * 0.45, W * 0.62);
  vig.addColorStop(0, 'rgba(120,140,170,0.10)');
  vig.addColorStop(1, 'rgba(0,0,0,0.55)');
  c.fillStyle = vig;
  c.fillRect(0, 0, W, H);

  const dial = (cx, cy, r, opts) => {
    const { max, step, label, unit, redFrom, arc0, arc1 } = opts;
    // bezel: outer ring, brushed metal
    const bez = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    bez.addColorStop(0, '#8f97a3');
    bez.addColorStop(0.35, '#3d444e');
    bez.addColorStop(0.62, '#7d8590');
    bez.addColorStop(1, '#262b33');
    c.beginPath(); c.arc(cx, cy, r * 1.055, 0, Math.PI * 2);
    c.fillStyle = bez; c.fill();
    // inner shadow ring
    c.beginPath(); c.arc(cx, cy, r * 0.985, 0, Math.PI * 2);
    c.fillStyle = '#0c0e12'; c.fill();
    // BEZEL DEPTH: a real instrument's ring catches the light along its top inner edge and is in
    // shadow at the bottom, which is the single cheapest cue that separates a moulding from a
    // flat circle. Two arcs, one lit and one shadowed, over the ring the bezel gradient already
    // drew - no geometry, and it falls off along its length so it does not read as a stroke.
    {
      const top0 = Math.PI * 1.05, top1 = Math.PI * 1.95;
      const g2 = c.createLinearGradient(cx - r, cy - r, cx + r, cy);
      g2.addColorStop(0, 'rgba(255,255,255,0.00)');
      g2.addColorStop(0.45, 'rgba(235,242,250,0.30)');
      g2.addColorStop(1, 'rgba(255,255,255,0.00)');
      c.beginPath(); c.arc(cx, cy, r * 1.012, top0, top1);
      c.lineWidth = r * 0.030; c.strokeStyle = g2; c.stroke();
      c.beginPath(); c.arc(cx, cy, r * 1.040, Math.PI * 0.05, Math.PI * 0.95);
      c.lineWidth = r * 0.026; c.strokeStyle = 'rgba(0,0,0,0.55)'; c.stroke();
    }
    // face
    const face = c.createRadialGradient(cx, cy - r * 0.35, r * 0.1, cx, cy, r);
    face.addColorStop(0, '#1c2028');
    face.addColorStop(0.7, '#12151b');
    face.addColorStop(1, '#080a0e');
    c.beginPath(); c.arc(cx, cy, r * 0.94, 0, Math.PI * 2);
    c.fillStyle = face; c.fill();
    // faint glass highlight
    c.save();
    c.beginPath(); c.arc(cx, cy, r * 0.94, 0, Math.PI * 2); c.clip();
    const gl = c.createLinearGradient(cx - r, cy - r, cx + r * 0.2, cy + r * 0.4);
    gl.addColorStop(0, 'rgba(255,255,255,0.10)');
    gl.addColorStop(0.45, 'rgba(255,255,255,0.02)');
    gl.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = gl; c.fillRect(cx - r, cy - r, r * 2, r * 2);
    c.restore();

    const a0 = arc0 ?? Math.PI * 0.75, a1 = arc1 ?? Math.PI * 2.25;
    // red zone
    if (redFrom != null) {
      c.beginPath();
      c.arc(cx, cy, r * 0.80, a0 + (redFrom / max) * (a1 - a0), a1);
      c.lineWidth = r * 0.075; c.strokeStyle = 'rgba(196,38,26,0.92)'; c.stroke();
    }
    // ticks
    const majorEvery = step * 2;
    for (let v = 0; v <= max; v += step) {
      const a = a0 + (v / max) * (a1 - a0);
      const major = v % majorEvery === 0;
      const r1 = r * (major ? 0.72 : 0.78), r2 = r * 0.855;
      // UNEVEN LIGHT: a real face is lit by a bulb behind its top edge, so the ticks near the top
      // of the dial are the brightest and they dim around the rim. Uniform ticks are the tell
      // that a face is a drawing; this costs one cosine per tick.
      const lit = 0.42 + 0.58 * Math.max(0, Math.cos(a + Math.PI * 0.5));
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      c.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
      c.lineWidth = major ? r * 0.030 : r * 0.016;
      c.strokeStyle = major
        ? 'rgba(' + Math.round(150 + 105 * lit) + ',' + Math.round(158 + 105 * lit) + ',' + Math.round(166 + 104 * lit) + ',1)'
        : 'rgba(220,228,238,' + (0.30 + 0.45 * lit).toFixed(3) + ')';
      c.lineCap = 'round';
      c.stroke();
      if (major) {
        c.save();
        c.fillStyle = 'rgba(' + Math.round(150 + 95 * lit) + ',' + Math.round(156 + 95 * lit) + ',' + Math.round(164 + 94 * lit) + ',1)';
        c.font = `600 ${Math.round(r * 0.20)}px ui-sans-serif, system-ui, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        const rt = r * 0.60;
        c.fillText(String(v / (opts.divide || 1)), cx + Math.cos(a) * rt, cy + Math.sin(a) * rt);
        c.restore();
      }
    }
    // labels
    c.fillStyle = 'rgba(190,200,214,0.72)';
    c.font = `600 ${Math.round(r * 0.135)}px ui-sans-serif, system-ui, sans-serif`;
    c.textAlign = 'center';
    c.fillText(label, cx, cy + r * 0.44);
    if (unit) {
      c.fillStyle = 'rgba(255,176,74,0.82)';
      c.font = `600 ${Math.round(r * 0.115)}px ui-sans-serif, system-ui, sans-serif`;
      c.fillText(unit, cx, cy + r * 0.60);
    }
  };

  const R = H * 0.375, CY = H * 0.50;
  dial(W * 0.272, CY, R, { max: 20, step: 1, label: 'RPM', unit: '×100', redFrom: 16, divide: 1 });
  dial(W * 0.728, CY, R, { max: 120, step: 10, label: 'KM/H', unit: '', divide: 1 });

  // centre info strip: gear window and a row of warning lights
  const midX = W * 0.5;
  c.fillStyle = 'rgba(8,10,14,0.9)';
  c.strokeStyle = 'rgba(140,150,165,0.35)';
  c.lineWidth = 2;
  const bw = W * 0.075, bh = H * 0.17;
  c.beginPath();
  c.roundRect(midX - bw / 2, H * 0.20, bw, bh, 6);
  c.fill(); c.stroke();

  const lights = [
    ['#3ddc84', 'oil'], ['#ffb04a', 'eng'], ['#ff5a3c', 'brk'], ['#4aa8ff', 'beam'], ['#ffb04a', 'abs'],
  ];
  const lr = H * 0.028;
  lights.forEach(([col], i) => {
    const x = midX - (lights.length - 1) * lr * 1.35 + i * lr * 2.7;
    const y = H * 0.135;
    c.beginPath(); c.arc(x, y, lr, 0, Math.PI * 2);
    c.fillStyle = 'rgba(30,34,42,0.95)'; c.fill();
    c.strokeStyle = 'rgba(160,170,185,0.25)'; c.lineWidth = 1.5; c.stroke();
    c.beginPath(); c.arc(x, y, lr * 0.55, 0, Math.PI * 2);
    c.fillStyle = col; c.globalAlpha = 0.22; c.fill(); c.globalAlpha = 1;
  });
  // small tick labels under the strip
  c.fillStyle = 'rgba(150,160,175,0.45)';
  c.font = `600 ${Math.round(H * 0.045)}px ui-monospace, monospace`;
  c.textAlign = 'center';
  c.fillText('DESERT HAUL', midX, H * 0.72);

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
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
  {
    const prof = new THREE.Shape();
    prof.moveTo(0.92, 0.44);
    prof.lineTo(0.92, 0.84);
    prof.quadraticCurveTo(0.98, 0.94, 1.08, 0.97);
    prof.quadraticCurveTo(1.18, 0.99, 1.25, 1.09);
    prof.lineTo(1.28, 1.12);
    prof.lineTo(1.28, 0.60);
    prof.lineTo(0.92, 0.44);
    const geo = new THREE.ExtrudeGeometry(prof, { depth: 2.38, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.025, bevelSegments: 2, curveSegments: 6 });
    geo.rotateY(-Math.PI / 2);
    geo.translate(1.19, 0, 0);
    col.push('dash', geo, [0, 0, 0]);
  }
  col.box('trim', 2.40, 0.11, 0.58, [0, 0.81, 0.78]);
  // centre console screen housing and vents
  col.box('dash', 0.64, 0.44, 0.16, [-0.32, 0.99, 1.02]);
  for (let i = 0; i < 3; i++) col.box('rubber', 0.10, 0.05, 0.035, [-0.48 + i * 0.16, 1.13, 1.10]);
  col.box('dash', 2.38, 0.30, 0.20, [0, 0.98, 1.10]);
  // stitched seam across the dash top and a passenger-side vent strip
  col.box('trim', 2.26, 0.012, 0.03, [0, 0.87, 0.60]);
  for (let i = 0; i < 7; i++) col.box('rubber', 0.055, 0.035, 0.02, [-0.95 + i * 0.09, 0.90, 0.44]);
  col.box('trim', 0.34, 0.20, 0.03, [-0.86, 0.70, 0.50]);
  col.box('chrome', 0.10, 0.03, 0.02, [-0.86, 0.70, 0.52]);
  // centre stack with vents and a switch strip
  col.box('trim', 0.42, 0.34, 0.12, [-0.24, 0.66, 1.02]);
  for (let i = 0; i < 3; i++) col.box('rubber', 0.09, 0.05, 0.03, [-0.38 + i * 0.14, 0.72, 1.09]);
  for (let i = 0; i < 4; i++) col.box('chrome', 0.05, 0.03, 0.03, [-0.34 + i * 0.11, 0.58, 1.09]);

  // instrument binnacle hood over the cluster
  col.box('dash', 0.76, 0.46, 0.30, [0.52, 1.06, 1.02]);
  col.box('trim', 0.78, 0.04, 0.12, [0.52, 1.30, 0.90]);
  // rounded hood and dash leading edges so nothing reads as a flat slab
  col.cyl('rubber', 0.072, 0.072, 0.80, 14, [0.52, 1.30, 0.96], [0, 0, Math.PI / 2]);
  col.cyl('dash', 0.055, 0.055, 2.38, 12, [0, 0.99, 1.19], [0, 0, Math.PI / 2]);
  col.cyl('dash', 0.045, 0.045, 2.38, 10, [0, 0.965, 0.56], [0, 0, Math.PI / 2]);
  col.cyl('dash', 0.05, 0.05, 2.42, 10, [0, 0.75, 1.05], [0, 0, Math.PI / 2]);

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

  // --- cab shell: the frame the glass sits in ---
  for (const s of [-1, 1]) {
    col.box('rubber', 0.16, 1.46, 0.20, [s * 1.13, 1.62, 1.12], [0, 0, s * 0.03]);  // A-pillar
    col.box('rubber', 0.15, 1.44, 0.18, [s * 1.15, 1.66, -0.78]);                    // B-pillar
    col.box('trim', 0.14, 0.12, 2.08, [s * 1.18, 1.00, 0.04]);                       // window sill
    col.box('head', 0.16, 0.16, 2.24, [s * 1.16, 2.18, 0.03]);                       // roof side rail
    col.box('trim', 0.09, 0.30, 0.16, [s * 1.18, 0.84, -0.64]);                      // door frame rear
  }
  // header across the top of the windscreen, filled all the way to the roof
  col.box('head', 2.36, 0.30, 0.30, [0, 2.27, 1.10]);
  col.box('head', 2.32, 0.08, 0.34, [0, 2.09, 1.02]);
  // roof: structural panel with a soft headliner under it
  col.box('head', 2.62, 0.10, 2.70, [0, 2.46, 0.14]);
  col.box('head', 2.44, 0.06, 2.50, [0, 2.37, 0.12]);
  col.box('dash', 2.30, 1.70, 0.06, [0, 1.52, -1.02]);
  // sun visors and the interior mirror
  for (const s of [-1, 1]) col.box('head', 0.88, 0.045, 0.22, [s * 0.56, 2.03, 1.04], [0.24, 0, 0]);
  col.box('rubber', 0.26, 0.10, 0.05, [0, 1.90, 1.06]);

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
  const rpmNeedle = needle(-0.128, 0.076, 0xff5a3c);
  const spdNeedle = needle(0.128, 0.076, 0xffd08a);
  group.add(cluster);

  // --- centre media / satnav screen ---
  {
    const SW = 512, SH = 300;
    const sc = document.createElement('canvas');
    sc.width = SW; sc.height = SH;
    const g = sc.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 0, SH);
    bg.addColorStop(0, '#0d1a24'); bg.addColorStop(1, '#060d13');
    g.fillStyle = bg; g.fillRect(0, 0, SW, SH);
    // road strip
    g.fillStyle = '#12313f'; g.fillRect(0, 0, SW, SH);
    g.strokeStyle = 'rgba(120,200,230,0.55)'; g.lineWidth = 10;
    g.beginPath(); g.moveTo(SW * 0.52, SH); g.lineTo(SW * 0.62, SH * 0.45); g.lineTo(SW * 0.50, 0); g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 4; g.setLineDash([14, 16]);
    g.beginPath(); g.moveTo(SW * 0.52, SH); g.lineTo(SW * 0.62, SH * 0.45); g.lineTo(SW * 0.50, 0); g.stroke();
    g.setLineDash([]);
    // header bar
    g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, 0, SW, 46);
    g.fillStyle = '#9fd8ee'; g.font = '600 22px ui-sans-serif, system-ui, sans-serif';
    g.fillText('DESERT HAUL', 16, 31);
    g.fillStyle = 'rgba(160,200,220,0.75)'; g.font = '600 18px ui-monospace, monospace';
    g.textAlign = 'right'; g.fillText('A1 · 2.0 KM', SW - 16, 31); g.textAlign = 'left';
    // footer strip
    g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, SH - 40, SW, 40);
    g.fillStyle = 'rgba(200,225,235,0.8)'; g.font = '600 17px ui-sans-serif, system-ui, sans-serif';
    g.fillText('NEXT: END OF ROAD', 16, SH - 14);
    const t = new THREE.CanvasTexture(sc);
    t.colorSpace = THREE.SRGBColorSpace;
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.27),
      new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.55, roughness: 0.35 }));
    screen.position.set(-0.32, 0.99, 0.925);
    screen.rotation.y = Math.PI;
    group.add(screen);
  }

  // --- steering wheel ---
  const wheel = new THREE.Group();
  wheel.position.set(0.52, 0.95, 0.82);
  wheel.rotation.order = 'YXZ';
  wheel.rotation.y = Math.PI;
  wheel.rotation.x = 0.26;
  // The wheel GROUP carries the column tilt (rotation.x 0.26) and a half turn (rotation.y pi),
  // so driving its rotation.z turned the rim about the wrong axis: the inner wheel pitched
  // forward and back instead of turning around the column. The rim and the spokes live in their
  // own unrotated group now, and that is what the steering angle drives - a pure in-plane spin.
  const wheelTurn = new THREE.Group();
  wheel.add(wheelTurn);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.042, 16, 56), MATS.rubber);
  rim.castShadow = true;
  wheelTurn.add(rim);
  // a slightly flattened grip band around the rim reads as a real truck wheel
  const gripBand = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.047, 10, 48), MATS.trim);
  gripBand.scale.set(1, 1, 0.55);
  wheelTurn.add(gripBand);
  const hubPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.11, 0.055, 22), MATS.trim);
  hubPlate.rotation.x = Math.PI / 2;
  wheelTurn.add(hubPlate);
  // four tapered spokes, thick at the hub and narrowing into the rim
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const len = 0.175;
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(len, 0.072, 0.035), MATS.trim);
    spoke.position.set(Math.cos(a) * (0.10 + len / 2), Math.sin(a) * (0.10 + len / 2), -0.004);
    spoke.rotation.z = a;
    wheelTurn.add(spoke);
    const taper = new THREE.Mesh(new THREE.BoxGeometry(len * 0.55, 0.042, 0.030), MATS.trim);
    taper.position.set(Math.cos(a) * (0.10 + len * 0.80), Math.sin(a) * (0.10 + len * 0.80), -0.004);
    taper.rotation.z = a;
    wheelTurn.add(taper);
  }
  // spoke button pods (left and right spokes)
  for (const sgn of [-1, 1]) {
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.062, 0.030), MATS.rubber);
    pod.position.set(sgn * 0.165, -0.055, 0.020);
    pod.rotation.z = sgn * 0.35;
    wheel.add(pod);
    for (let i = 0; i < 2; i++) {
      const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.012, 10), MATS.chrome);
      btn.rotation.x = Math.PI / 2;
      btn.position.set(sgn * (0.145 + i * 0.042), -0.055 + (i ? 0.012 : -0.012), 0.038);
      wheel.add(btn);
    }
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.010, 8, 32), MATS.chrome);
  ring.position.z = 0.020;
  wheelTurn.add(ring);
  const badge = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.026, 20), MATS.chrome);
  badge.rotation.x = Math.PI / 2;
  badge.position.z = 0.038;
  wheelTurn.add(badge);
  const badgeFace = new THREE.Mesh(new THREE.CylinderGeometry(0.030, 0.030, 0.012, 18), MATS.rubber);
  badgeFace.rotation.x = Math.PI / 2;
  badgeFace.position.z = 0.050;
  wheelTurn.add(badgeFace);

  // driver's hands gripping the rim, forearms running back out of frame
  for (const a of [-0.30, Math.PI + 0.30]) {
    const cx = Math.cos(a), cy = Math.sin(a);
    // fingers wrap the rim as a short arc of skin over the torus
    for (let f = 0; f < 4; f++) {
      const fa = a - 0.24 + f * 0.155;
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.0155, 0.045, 4, 8), MATS.skin);
      finger.position.set(Math.cos(fa) * 0.252, Math.sin(fa) * 0.252, 0.030);
      finger.rotation.set(0, 0, fa + Math.PI / 2);
      wheel.add(finger);
      const knuckle = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 6), MATS.skin);
      knuckle.position.set(Math.cos(fa) * 0.258, Math.sin(fa) * 0.258, 0.048);
      wheel.add(knuckle);
    }
    // palm sits just behind the rim, on the driver's side
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.050, 14, 10), MATS.skin);
    palm.position.set(cx * 0.248, cy * 0.248, 0.052);
    palm.scale.set(1.0, 0.82, 0.92);
    wheel.add(palm);
    // thumb laid over the top of the rim
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.045, 4, 8), MATS.skin);
    thumb.position.set(cx * 0.232, cy * 0.232 + 0.042, 0.050);
    thumb.rotation.set(0.45, 0, a - Math.PI / 2);
    wheel.add(thumb);
    // forearm and sleeve running back and down out of frame
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.050, 0.32, 5, 12), MATS.sleeve);
    arm.position.set(cx * 0.262, cy * 0.262 - 0.205, 0.135);
    arm.rotation.set(0.42, 0, a - Math.PI / 2);
    wheel.add(arm);
  }
  group.add(wheel);

  // steering column, angled down to the dash
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.062, 0.30, 12), MATS.trim);
  column.rotation.x = Math.PI / 2 - 0.30;
  column.position.set(0.52, 0.78, 1.14);
  group.add(column);

  // cabin light so the interior is readable with the sun outside
  const light = new THREE.PointLight(0xffe8cc, 1.0, 6, 2);
  light.position.set(0.30, 1.70, 0.22);
  group.add(light);
  const light2 = new THREE.PointLight(0xffd9b0, 1.5, 6, 2);
  light2.position.set(0.52, 1.05, 0.95);
  group.add(light2);
  const light3 = new THREE.PointLight(0xfff0dd, 1.0, 6, 2);
  light3.position.set(-0.30, 1.55, -0.30);
  group.add(light3);

  return { group, wheel, wheelTurn, cluster, rpmNeedle, spdNeedle, light, light2, light3 };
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

// --- instrument cluster face, redrawn to the reference cockpit's treatment ---------
// Measured off his 1600x720 cockpit frame: each dial 63 px across, ticks 4.0 percent of
// that width thick and 11 percent long, numeral caps 18 percent of the width tall, face
// near black behind a thin light bezel. The GLB's own sheet draws the same two dials at
// 408 px across in a 1280x512 texture, so those ratios are 16 px thick, 45 px long and
// 73 px caps here. Same dial centres (270.5 and 1008.5, y 265.5, r 204) as the original
// sheet, so the GLB's own needle pivots still land dead centre.
export function gaugeFaceTexture() {
  const W = 1280, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const TICK_T = 13, TICK_L = 32, NUM = 54;   // 4.0 percent ticks, 10 percent long, 13.2 percent caps

  const dial = (cx, cy, R, o) => {
    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    // BEZEL. It was a flat #cfd6de ring - a printed outline, which is exactly why the cluster
    // read as a drawing on a flat surface. A moulded ring is four passes: a dark outer rim, a
    // brushed band that is lit top-left and dark bottom-right, a bright lip on the top inner
    // edge, and a shadowed seat under the bottom inner edge. That is what gives depth.
    {
      const bez = c.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
      bez.addColorStop(0.00, '#565e69');
      bez.addColorStop(0.28, '#232830');
      bez.addColorStop(0.52, '#3f4650');
      bez.addColorStop(0.78, '#191d23');
      bez.addColorStop(1.00, '#0c0f13');
      c.beginPath(); c.arc(cx, cy, R * 1.052, 0, Math.PI * 2); c.fillStyle = '#070809'; c.fill();
      c.beginPath(); c.arc(cx, cy, R * 1.032, 0, Math.PI * 2); c.fillStyle = bez; c.fill();
      const lip = c.createLinearGradient(cx, cy - R, cx, cy + R);
      lip.addColorStop(0.00, 'rgba(244,249,255,0.62)');
      lip.addColorStop(0.30, 'rgba(244,249,255,0.14)');
      lip.addColorStop(0.62, 'rgba(0,0,0,0.30)');
      lip.addColorStop(1.00, 'rgba(0,0,0,0.72)');
      c.beginPath(); c.arc(cx, cy, R * 1.002, 0, Math.PI * 2);
      c.lineWidth = R * 0.036; c.strokeStyle = lip; c.stroke();
    }
    // RECESSED FACE: a shallow radial falloff (a shade lighter at the top, where the bulb is)
    // and an inner shadow just inside the lip. Flat black is what made the ticks look pasted on.
    {
      const face = c.createRadialGradient(cx, cy - R * 0.30, R * 0.06, cx, cy, R * 1.02);
      // THE FACE SITS ABOVE THE PANEL, NOT UNDER IT. Measured on the served build: the dial faces
      // read 19.7 and 25.0 luma against a dash panel at 21.9, so they were 3 to 8 points DARKER
      // than the fascia they are set into and the only thing separating a dial from the dash was
      // its tick ring - bright rings on black rather than instruments in a surface. The face
      // gradient is lifted to land around 45 and the markings are drawn separately, so they do
      // not move. The panel is untouched: it was settled and it is not the problem here.
      face.addColorStop(0.00, '#3d4753');
      face.addColorStop(0.45, '#293039');
      face.addColorStop(0.85, '#191e24');
      face.addColorStop(1.00, '#111519');
      c.beginPath(); c.arc(cx, cy, R * 0.978, 0, Math.PI * 2); c.fillStyle = face; c.fill();
      const seat = c.createRadialGradient(cx, cy, R * 0.74, cx, cy, R * 0.978);
      seat.addColorStop(0.00, 'rgba(0,0,0,0)');
      seat.addColorStop(0.72, 'rgba(0,0,0,0.18)');
      seat.addColorStop(1.00, 'rgba(0,0,0,0.92)');
      c.beginPath(); c.arc(cx, cy, R * 0.978, 0, Math.PI * 2); c.fillStyle = seat; c.fill();
    }
    if (o.redFrom != null) {
      c.beginPath();
      c.arc(cx, cy, R * 0.88, a0 + (o.redFrom / o.max) * (a1 - a0), a1);
      c.lineWidth = TICK_T * 1.15; c.strokeStyle = '#c0261a'; c.stroke();
    }
    for (let v = 0; v <= o.max; v += o.step) {
      const a = a0 + (v / o.max) * (a1 - a0);
      const major = (v % o.major) === 0;
      // UNEVEN LIGHT: the face is lit from behind its top edge, so the ticks at the top of the
      // dial are brightest and they fall off around the rim. Uniform ticks are the giveaway that
      // a face is a drawing; this costs one cosine per tick.
      const lit = 0.40 + 0.60 * Math.max(0, Math.cos(a + Math.PI * 0.5));
      const ro = R * 0.955, ri = ro - (major ? TICK_L : TICK_L * 0.60);
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * ri, cy + Math.sin(a) * ri);
      c.lineTo(cx + Math.cos(a) * ro, cy + Math.sin(a) * ro);
      c.lineWidth = major ? TICK_T : TICK_T * 0.55;
      c.strokeStyle = major
        ? 'rgba(246,249,252,' + (0.42 + 0.58 * lit).toFixed(3) + ')'
        : 'rgba(201,210,220,' + (0.28 + 0.46 * lit).toFixed(3) + ')';
      c.lineCap = 'butt';
      c.stroke();
    }
    c.font = '700 ' + NUM + 'px ui-sans-serif, system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let v = o.labelFrom; v <= o.max; v += o.labelEvery) {
      const a = a0 + (v / o.max) * (a1 - a0);
      const lit = 0.40 + 0.60 * Math.max(0, Math.cos(a + Math.PI * 0.5));
      c.fillStyle = 'rgba(244,247,250,' + (0.52 + 0.48 * lit).toFixed(3) + ')';
      c.fillText(String(v), cx + Math.cos(a) * R * 0.70, cy + Math.sin(a) * R * 0.70);
    }
    // HUB LAMP: a soft glow at the pivot, the way a lit instrument's boss catches the bulb. It is
    // the only glow the face can carry - the needle itself is a model mesh, not part of this sheet.
    {
      const hub = c.createRadialGradient(cx, cy, 0, cx, cy, R * 0.26);
      hub.addColorStop(0.00, 'rgba(206,222,240,0.22)');
      hub.addColorStop(0.55, 'rgba(206,222,240,0.06)');
      hub.addColorStop(1.00, 'rgba(206,222,240,0)');
      c.beginPath(); c.arc(cx, cy, R * 0.26, 0, Math.PI * 2); c.fillStyle = hub; c.fill();
    }
    // legend inside the numeral ring, above the hub: the ring starts at 0.50R, so 0.26R
    // sits clear of every numeral, and it is small enough that the needle's inner arm
    // passes over it only when the needle is near vertical
    c.fillStyle = '#aebac6';
    c.font = '600 17px ui-sans-serif, system-ui, sans-serif';
    c.fillText(o.label, cx, cy + R * 0.24);
  };

  dial(270.5, 265.5, 204, { max: 120, step: 10, major: 20, labelFrom: 20, labelEvery: 20, label: 'km/h' });
  dial(1008.5, 265.5, 204, { max: 25, step: 1, major: 5, labelFrom: 5, labelEvery: 5, label: 'rpm x100', redFrom: 19 });

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.flipY = false;          // glTF sheets are not flipped; a CanvasTexture defaults to flipped
  return tex;
}

// --- live centre display between the two dials ------------------------------------
// His cluster carries a display in the gap: a status band at the top, a round readout in
// the middle and a panel below. This is the live one: gear and range on the band, road
// speed in the badge, engine speed on the panel, all read from the truck every frame.
export function centreDisplay(width, height) {
  const CW = 240, CH = 340;
  const cv = document.createElement('canvas');
  cv.width = CW; cv.height = CH;
  const c = cv.getContext('2d');
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, height),
    new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide })
  );
  mesh.name = 'centreDisplay';
  let last = '';
  const draw = (s) => {
    const dir = s.dir === 0 ? 'N' : (s.dir < 0 ? 'R' : 'D');
    const gearTxt = s.label || (dir === 'N' ? 'N' : dir + (s.gear || 1));
    const kmh = Math.max(0, Math.round(s.kmh || 0));
    const rpm = Math.max(0, Math.round(s.rpm || 0));
    const key = gearTxt + '|' + kmh + '|' + Math.round(rpm / 10);
    if (key === last) return;
    last = key;

    c.fillStyle = '#05070a'; c.fillRect(0, 0, CW, CH);
    // top band: gear and range
    // A dark LCD, not a blue-teal card: the card look was a UI panel pasted on a dash. Recessed
    // body, a dim top inset line, and green-grey segments - the colour an LCD actually reads.
    c.fillStyle = '#0b1210'; c.fillRect(0, 0, CW, CH * 0.22);
    c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, CH * 0.205, CW, CH * 0.015);
    c.fillStyle = 'rgba(150,190,170,0.20)'; c.fillRect(0, 0, CW, 2);
    c.fillStyle = '#9fc4b2';
    c.font = '700 66px ui-sans-serif, system-ui, sans-serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(gearTxt, CW / 2, CH * 0.115);
    // round badge: road speed
    const bx = CW / 2, by = CH * 0.50, br = CW * 0.40;
    c.beginPath(); c.arc(bx, by, br, 0, Math.PI * 2);
    c.fillStyle = '#0a100e'; c.fill();
    c.lineWidth = 5; c.strokeStyle = '#2c6d96'; c.stroke();
    c.fillStyle = '#ffffff';
    c.font = '700 92px ui-sans-serif, system-ui, sans-serif';
    c.fillText(String(kmh), bx, by - 8);
    c.fillStyle = '#8fb6cf';
    c.font = '600 26px ui-sans-serif, system-ui, sans-serif';
    c.fillText('km/h', bx, by + 44);
    // lower panel: engine speed and its bar
    const py = CH * 0.80;
    c.fillStyle = '#0b1622'; c.fillRect(10, py, CW - 20, CH * 0.15);
    c.fillStyle = '#d8e6f2';
    c.font = '600 30px ui-monospace, monospace';
    c.fillText(String(rpm), CW / 2, py + CH * 0.048);
    const frac = Math.max(0, Math.min(1, rpm / 2500));
    c.fillStyle = '#20323f'; c.fillRect(18, py + CH * 0.098, CW - 36, 10);
    c.fillStyle = frac > 0.76 ? '#e0482f' : '#3fd08a';
    c.fillRect(18, py + CH * 0.098, (CW - 36) * frac, 10);
    tex.needsUpdate = true;
  };
  return { mesh, draw };
}
