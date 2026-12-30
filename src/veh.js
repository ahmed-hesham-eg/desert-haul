import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// A modern European cab-over tractor unit + box trailer, built in engine.
// Model space: +Z forward, +Y up, +X = the truck's left. Ground at y = 0.

const M = {
  paint: new THREE.MeshPhysicalMaterial({ color: 0x1e3c69, metalness: 0.55, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.7 }),
  accent: new THREE.MeshPhysicalMaterial({ color: 0xc2c7cf, metalness: 0.85, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.5 }),
  black: new THREE.MeshStandardMaterial({ color: 0x16171b, roughness: 0.68, metalness: 0.15, envMapIntensity: 0.7 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.94, metalness: 0.0, envMapIntensity: 0.25 }),
  chrome: new THREE.MeshStandardMaterial({ color: 0xdfe2e6, roughness: 0.08, metalness: 1.0, envMapIntensity: 1.8 }),
  alloy: new THREE.MeshStandardMaterial({ color: 0xc3c9cf, roughness: 0.24, metalness: 0.95, envMapIntensity: 1.5 }),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1216, roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.55, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 2.6, side: THREE.DoubleSide }),
  glassClear: new THREE.MeshPhysicalMaterial({ color: 0xdfe8ee, roughness: 0.02, metalness: 0.0, transparent: true, opacity: 0.13, clearcoat: 1, clearcoatRoughness: 0.02, envMapIntensity: 1.6, side: THREE.DoubleSide }),
  panel: new THREE.MeshStandardMaterial({ color: 0xe6e8e6, roughness: 0.46, metalness: 0.22, envMapIntensity: 1.1 }),
  panelDark: new THREE.MeshStandardMaterial({ color: 0x3a3d43, roughness: 0.55, metalness: 0.3, envMapIntensity: 1.0 }),
  lampW: new THREE.MeshStandardMaterial({ color: 0xfff8ea, emissive: 0xfff2d8, emissiveIntensity: 2.4, roughness: 0.2 }),
  lampR: new THREE.MeshStandardMaterial({ color: 0xd4321f, emissive: 0x9c1a08, emissiveIntensity: 1.6, roughness: 0.4 }),
  lampA: new THREE.MeshStandardMaterial({ color: 0xffb03c, emissive: 0xd8700a, emissiveIntensity: 1.4, roughness: 0.45 }),
};

function bucket() {
  const map = new Map();
  const add = (key, geo, pos, rot) => {
    if (rot) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])));
    if (pos) geo.translate(pos[0], pos[1], pos[2]);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(geo);
  };
  const box = (key, w, h, d, pos, rot) => add(key, new THREE.BoxGeometry(w, h, d), pos, rot);
  const cyl = (key, r1, r2, h, seg, pos, rot) => add(key, new THREE.CylinderGeometry(r1, r2, h, seg), pos, rot);
  const plane = (key, w, h, pos, rot) => add(key, new THREE.PlaneGeometry(w, h), pos, rot);
  const flush = (parent, castShadow = true) => {
    for (const [key, list] of map) {
      const g = mergeGeometries(list, false);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, M[key]);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      parent.add(mesh);
    }
    map.clear();
  };
  return { add, box, cyl, plane, flush };
}

function makeWheel(radius, width) {
  const g = new THREE.Group();
  const spin = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.115, 0.115, 8, 22), M.rubber);
  tyre.rotation.y = Math.PI / 2;
  tyre.scale.set(1, 1, 1);
  tyre.castShadow = true;
  spin.add(tyre);
  const sidewall = new THREE.Mesh(new THREE.CylinderGeometry(radius - 0.10, radius - 0.10, width * 0.72, 22, 1, true), M.rubber);
  sidewall.rotation.z = Math.PI / 2;
  spin.add(sidewall);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(radius - 0.19, radius - 0.19, width * 0.78, 20), M.alloy);
  rim.rotation.z = Math.PI / 2;
  spin.add(rim);
  for (let i = 0; i < 6; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(width * 0.8, (radius - 0.19) * 0.86, 0.055), M.alloy);
    s.rotation.x = (i / 6) * Math.PI * 2;
    spin.add(s);
  }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.26, radius * 0.26, width * 0.9, 14), M.chrome);
  hub.rotation.z = Math.PI / 2;
  spin.add(hub);
  g.add(spin);
  return { group: g, spin };
}

export function buildVehicle() {
  const root = new THREE.Group();
  root.name = 'vehicle';

  // ---------- chassis ----------
  const frame = new THREE.Group();
  const fb = bucket();
  for (const s of [-1, 1]) fb.box('black', 0.15, 0.24, 7.4, [s * 0.45, 0.94, 2.3]);
  for (let z = -0.9; z < 5.7; z += 1.05) fb.box('black', 0.98, 0.10, 0.10, [0, 0.94, z]);
  fb.box('black', 2.24, 0.18, 0.28, [0, 0.96, 5.72]);
  fb.cyl('chrome', 0.33, 0.33, 1.55, 18, [1.04, 0.60, 2.35], [Math.PI / 2, 0, 0]);
  fb.cyl('chrome', 0.33, 0.33, 1.55, 18, [-1.04, 0.60, 2.35], [Math.PI / 2, 0, 0]);
  fb.box('panelDark', 0.05, 0.40, 2.6, [1.18, 0.64, 2.5]);
  fb.box('panelDark', 0.05, 0.40, 2.6, [-1.18, 0.64, 2.5]);
  fb.box('black', 1.25, 0.09, 1.15, [0, 1.26, 1.55]);
  fb.box('black', 0.46, 0.26, 0.46, [0, 1.12, 1.55]);
  fb.flush(frame);
  root.add(frame);

  // ---------- cab: cab-over, high roof ----------
  const cabPivot = new THREE.Group();
  cabPivot.position.set(0, 1.35, 4.75);
  root.add(cabPivot);
  const cb = bucket();
  // local y = 0 is 1.35 m above ground; local z = 0 is the cab centre.
  // The shell is a frame with real openings, so the glass reads as glass and the
  // cockpit view sees through it instead of into a white box.
  const zf = 1.25, zb = -1.05, hw = 1.25;
  const yFloor = -0.22, yBelt = 0.80, yHead = 2.34, yRoof = 2.56;
  const h = yBelt - yFloor;

  // lower body, split around the front wheel arches
  const archZ = 4.62 - 4.75;                 // front axle in cab-local z
  const archR = 0.70;
  const aF = archZ + archR, aB = archZ - archR;
  cb.box('paint', hw * 2, h, zf - aF, [0, (yFloor + yBelt) / 2, (zf + aF) / 2]);
  cb.box('paint', hw * 2, h, aB - zb, [0, (yFloor + yBelt) / 2, (aB + zb) / 2]);
  // the strip over each arch, up from the arch crown to the belt line
  for (const s2 of [-1, 1]) {
    cb.box('paint', 0.42, yBelt - 1.24, archR * 2, [s2 * (hw - 0.21), (1.24 + yBelt) / 2, archZ]);
    // arch flare: a dark ring around the wheel opening
    cb.add('black', new THREE.RingGeometry(0.53, 0.74, 16, 1, 0, Math.PI), [s2 * (hw + 0.012), 0.52 - 1.35, archZ], [0, s2 * Math.PI / 2, 0]);
    // inner arch wall so the opening is not see-through
    cb.add('black', new THREE.CylinderGeometry(0.70, 0.70, 0.10, 14, 1, true, 0, Math.PI), [s2 * (hw - 0.06), 0.52 - 1.35, archZ], [Math.PI / 2, 0, 0]);
  }
  // front face: header above the screen, pillars at the corners
  cb.box('paint', hw * 2, yRoof - yHead + 0.05, 0.14, [0, (yHead + yRoof) / 2, zf - 0.05]);
  for (const s2 of [-1, 1]) cb.box('paint', 0.17, yHead - yBelt, 0.14, [s2 * (hw - 0.085), (yBelt + yHead) / 2, zf - 0.05]);
  // roof and back wall
  cb.box('paint', hw * 2 - 0.06, yRoof - yHead, zf - zb - 0.12, [0, (yHead + yRoof) / 2, (zf + zb) / 2 + 0.02]);
  cb.box('paint', hw * 2 - 0.08, yHead - yFloor, 0.10, [0, (yFloor + yHead) / 2, zb + 0.05]);
  // sides: solid quarter behind the door, frame around the door window
  for (const s2 of [-1, 1]) {
    cb.box('paint', 0.10, yRoof - yBelt, 0.62, [s2 * (hw - 0.05), (yBelt + yRoof) / 2, -0.74]);
    cb.box('paint', 0.10, 0.14, 1.52, [s2 * (hw - 0.05), yHead - 0.07, 0.42]);
    cb.box('paint', 0.12, yHead - yBelt, 0.15, [s2 * (hw - 0.05), (yBelt + yHead) / 2, -0.37]);
    cb.plane('glass', 1.44, yHead - yBelt - 0.16, [s2 * (hw + 0.004), (yBelt + yHead) / 2 - 0.06, 0.42], [0, s2 * Math.PI / 2, 0]);
    // door shut line and handle
    cb.box('black', 0.02, yHead - yFloor, 0.03, [s2 * (hw + 0.004), (yFloor + yHead) / 2, -0.02]);
    cb.box('chrome', 0.18, 0.055, 0.055, [s2 * (hw + 0.01), 0.66, 0.72]);
  }
  // windscreen, raked back, with a rubber surround
  cb.plane('glassClear', 2.16, yHead - yBelt - 0.04, [0, (yBelt + yHead) / 2, zf + 0.008], [-0.055, 0, 0]);
  cb.box('black', 2.20, 0.05, 0.07, [0, yBelt + 0.02, zf + 0.02]);
  for (const s2 of [-1, 1]) cb.box('black', 0.52, 0.030, 0.030, [s2 * 0.40, yBelt + 0.06, zf + 0.11], [0, 0, s2 * 0.10]);
  // grille: tall dark recess with chrome bars, full face
  cb.box('black', 2.02, 0.62, 0.10, [0, 0.28, zf + 0.03]);
  for (let i = 0; i < 4; i++) cb.box('chrome', 1.88, 0.055, 0.05, [0, 0.06 + i * 0.15, zf + 0.09]);
  cb.box('accent', 0.34, 0.12, 0.05, [0, 0.50, zf + 0.10]);
  // dark band along the lower body and a stripe along the door
  for (const s2 of [-1, 1]) {
    cb.box('accent', 0.02, 0.26, 2.10, [s2 * (hw + 0.006), -0.02, 0.10]);
    cb.box('accent', 0.02, 0.06, 2.10, [s2 * (hw + 0.006), 0.46, 0.10]);
  }
  cb.box('accent', 2.02, 0.26, 0.02, [0, -0.02, zf + 0.005]);
  // bumper: deep, with a chrome strip, a dark lower lip and headlamps
  cb.box('paint', hw * 2, 0.52, 0.40, [0, -0.10, zf + 0.16]);
  cb.box('black', hw * 2 - 0.14, 0.22, 0.09, [0, -0.22, zf + 0.37]);
  cb.box('chrome', hw * 2 - 0.10, 0.05, 0.07, [0, 0.10, zf + 0.37]);
  for (const s2 of [-1, 1]) {
    cb.box('lampW', 0.46, 0.17, 0.05, [s2 * 0.74, -0.06, zf + 0.37]);
    cb.box('lampA', 0.13, 0.10, 0.05, [s2 * 1.03, -0.06, zf + 0.37]);
    // steps under the door
    cb.box('black', 0.38, 0.05, 0.24, [s2 * 1.03, -0.46, 0.80]);
    cb.box('black', 0.38, 0.05, 0.24, [s2 * 1.03, -0.82, 0.80]);
    // mirror arm and housing
    cb.box('black', 0.05, 0.05, 0.36, [s2 * 1.32, 1.94, zf - 0.10]);
    cb.box('black', 0.13, 0.60, 0.22, [s2 * 1.38, 1.80, zf + 0.05]);
    cb.plane('chrome', 0.10, 0.50, [s2 * 1.452, 1.80, zf + 0.05], [0, s2 * Math.PI / 2, 0]);
  }
  // sun visor, flush with the roof edge
  cb.box('paint', hw * 2 - 0.06, 0.06, 0.26, [0, yRoof + 0.01, zf - 0.02], [-0.22, 0, 0]);
  // a low lip at the back of the roof, closing up to the trailer's top edge
  cb.box('paint', 2.18, 0.16, 0.44, [0, yRoof + 0.06, -0.90], [0.16, 0, 0]);
  // exhaust stack behind the cab
  cb.cyl('chrome', 0.09, 0.09, 1.9, 12, [1.12, 1.30, -1.16]);
  cb.cyl('black', 0.11, 0.11, 0.10, 12, [1.12, 2.28, -1.16]);
  // roof marker lights
  for (let i = 0; i < 5; i++) cb.box('lampA', 0.08, 0.05, 0.06, [-0.46 + i * 0.23, yRoof + 0.02, zf - 0.20]);
  cb.flush(cabPivot);

  // ---------- trailer ----------
  const trailerPivot = new THREE.Group();
  trailerPivot.position.set(0, 1.26, 1.55);
  root.add(trailerPivot);
  const tb = bucket();
  // local z = 0 at the kingpin; trailer front at +1.75, rear at -11.85
  tb.box('black', 2.05, 0.14, 13.5, [0, -0.06, -5.05]);
  tb.box('panel', 2.55, 2.58, 13.4, [0, 1.30, -5.05]);
  tb.box('panel', 2.58, 0.13, 13.42, [0, 2.60, -5.05]);
  tb.box('accent', 2.57, 0.26, 13.44, [0, 0.22, -5.05]);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 34; i++) tb.box('panel', 0.045, 2.30, 0.09, [s * 1.275, 1.30, 1.35 - i * 0.39]);
  }
  // rear doors
  tb.box('panel', 2.42, 2.40, 0.07, [0, 1.30, -11.82]);
  tb.box('panelDark', 2.48, 0.09, 0.10, [0, 2.46, -11.84]);
  tb.box('panelDark', 2.48, 0.09, 0.10, [0, 0.14, -11.84]);
  for (const s of [-1, 1]) tb.box('panelDark', 0.09, 2.40, 0.10, [s * 1.21, 1.30, -11.84]);
  for (let i = 0; i < 4; i++) tb.cyl('chrome', 0.032, 0.032, 2.26, 8, [-0.88 + i * 0.58, 1.30, -11.88]);
  tb.box('black', 2.24, 0.16, 0.10, [0, 0.14, -11.88]);
  for (const s of [-1, 1]) {
    tb.box('lampR', 0.26, 0.13, 0.05, [s * 0.9, 0.40, -11.88]);
    tb.box('lampA', 0.09, 0.09, 0.05, [s * 1.10, 0.40, -11.88]);
    tb.box('panelDark', 0.05, 0.30, 3.6, [s * 1.27, -0.10, -5.6]);
    tb.box('black', 0.30, 0.34, 0.05, [s * 0.98, -0.36, -11.60]);
    for (let i = 0; i < 6; i++) tb.box(i % 2 ? 'lampA' : 'lampR', 0.045, 0.045, 0.07, [s * 1.30, 0.10, 0.4 - i * 1.9]);
  }
  for (const s of [-1, 1]) tb.box('black', 0.11, 0.72, 0.11, [s * 0.86, -0.48, 0.9]);
  tb.box('black', 1.98, 0.13, 0.10, [0, -0.40, -11.66]);
  tb.flush(trailerPivot);

  // ---------- wheels ----------
  const wheels = [];
  const addWheel = (x, z, steer, parent) => {
    const w = makeWheel(0.52, 0.31);
    w.group.position.set(x, 0.52, z);
    parent.add(w.group);
    wheels.push({ node: w.group, mesh: w.spin, steer });
  };
  addWheel(1.03, 4.62, true, root);
  addWheel(-1.03, 4.62, true, root);
  for (const z of [2.00, 1.35]) {
    addWheel(0.76, z, false, root);
    addWheel(-0.76, z, false, root);
  }
  for (const z of [-8.6, -9.9, -11.2]) {
    addWheel(0.84, z, false, trailerPivot);
    addWheel(-0.84, z, false, trailerPivot);
  }

  return { root, cabPivot, trailerPivot, wheels };
}
