import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Lamp geometry for the tractor: two headlamp housings and emissive lenses in
// the nose, two rear clusters on the trailer, and brake panels in the clusters.
//
// This file draws lamps. It does not light the road: the world lane owns the
// night lighting, because three.js cannot mask a light per object (layers are
// only tested against the camera) and two systems lighting the same road is one
// system too many. What it publishes for the world lane, in truck-local metres:
//
//   truck.headlights = {
//     left, right : Vector3   emitter positions, on the lens faces
//     dir         : Vector3   unit forward vector, truck-local
//     angle       : number    HALF-angle of the beam, radians
//     fullAngle   : number    full cone angle, radians
//     range       : number    metres the beam is expected to reach
//     set(on), setBrake(on)
//   }
//
// These are emissive materials, not lights, so the world's daylight scalar does
// not touch them. If a light is ever added back here, it must ride that scalar
// or the truck will glow at midnight.
//
// Every position is read off the model at load time (nose node Object_14, cab
// node Object_13, trailer node trailerWrap), never from a number written here,
// so it follows the truck when the truck is re-scaled or re-placed. Callers may
// override with opts.noseZ / opts.halfWidth / opts.rearZ if they would rather
// pass the same constants truck.js uses.

const HEAD_COLOR = 0xfff3dc;
const TAIL_COLOR = 0xff0802;   // red only: green and blue stay near zero so tone mapping cannot push it orange

const HEAD_HALF_ANGLE = THREE.MathUtils.degToRad(17);   // 34 deg cone
const RANGE = 48;

export function installLamps(model, trailerNode, opts) {
  opts = opts || {};
  const group = new THREE.Group();
  group.name = 'lamps';

  // ---- geometry anchors, read from the model ------------------------------
  const noseNode = model.getObjectByName('Object_14');
  const cabNode = model.getObjectByName('Object_13');
  const tailNode = trailerNode || model.getObjectByName('trailerWrap') || model.getObjectByName('trailer');

  if (!noseNode && opts.noseZ === undefined) {
    console.warn('lamps: no nose node Object_14 and no opts.noseZ - headlamps fall back to the cab box, check their z');
  }
  if (!tailNode && opts.rearZ === undefined) {
    console.warn('lamps: no trailer node (trailerWrap) and no opts.rearZ - rear clusters fall back to the whole model box');
  }

  const boxOf = (n) => (n ? new THREE.Box3().setFromObject(n) : null);
  const wholeW = new THREE.Box3().setFromObject(model);
  const noseW = boxOf(noseNode) || boxOf(cabNode) || wholeW;
  const cabW = boxOf(cabNode) || noseW;
  const tailW = boxOf(tailNode) || wholeW;

  // world-space anchors, then converted into the space the lamps hang from
  const noseZ = opts.noseZ !== undefined ? opts.noseZ : noseW.max.z;
  const rearZ = opts.rearZ !== undefined ? opts.rearZ : tailW.min.z;
  const size = wholeW.getSize(new THREE.Vector3());

  // The width of the face itself, not of the whole node: a node box can include
  // mirrors or a roof fairing and put the lamps out in mid-air. Read the widest
  // vertex within 1.5% of the face, which is the panel the lamp is bolted to.
  const faceHalfWidth = (z, slack) => {
    const lim = size.z * slack;
    let half = 0;
    const v = new THREE.Vector3();
    model.updateMatrixWorld(true);
    model.traverse((o) => {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      const pos = o.geometry.attributes.position;
      const m = o.matrixWorld;
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(m);
        if (Math.abs(v.z - z) <= lim && Math.abs(v.x) > half) half = Math.abs(v.x);
      }
    });
    return half;
  };
  const halfNose = opts.halfWidth !== undefined ? opts.halfWidth : (faceHalfWidth(noseZ, 0.015) || Math.max(Math.abs(noseW.max.x), Math.abs(noseW.min.x)));
  const halfTail = faceHalfWidth(rearZ, 0.015) || Math.max(Math.abs(tailW.max.x), Math.abs(tailW.min.x));

  const headY = noseW.min.y + (noseW.max.y - noseW.min.y) * 0.5;   // mid-bumper, the lamp height
  const tailY = wholeW.min.y + size.y * 0.22;
  const headX = halfNose * 0.62;
  const tailX = halfTail * 0.62;

  const toLocal = (v) => model.worldToLocal(v.clone());

  const housingMat = new THREE.MeshStandardMaterial({ color: 0x1a1c1f, roughness: 0.55, metalness: 0.35 });
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0xfff6e6, emissive: HEAD_COLOR, emissiveIntensity: 2.2, roughness: 0.25, metalness: 0.0,
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x2a0705, emissive: TAIL_COLOR, emissiveIntensity: 0.20, roughness: 0.5,
  });
  const brakeMat = new THREE.MeshStandardMaterial({
    color: 0x2a0705, emissive: TAIL_COLOR, emissiveIntensity: 0.03, roughness: 0.5,
  });

  const markerMat = new THREE.MeshStandardMaterial({
    color: 0x2a1500, emissive: 0xffa016, emissiveIntensity: 0.55, roughness: 0.5,
  });

  const buckets = new Map();
  const put = (mat, geo, pos, rotY) => {
    if (rotY) geo.rotateY(rotY);
    geo.translate(pos[0], pos[1], pos[2]);
    if (!buckets.has(mat)) buckets.set(mat, []);
    buckets.get(mat).push(geo);
  };

  // every size is a fraction of the truck's own width, so the lamps survive a
  // model that is not in metres (the Scania GLB is 40 units wide, not 2.55 m)
  const u = size.x;                       // one truck width
  const lampW = u * 0.175, lampH = u * 0.095, lampD = u * 0.05;
  const panelW = u * 0.13, panelH = u * 0.038;
  const proud = u * 0.005;

  const emitterW = { left: null, right: null };
  const noseFaceZ = noseZ + proud;
  const emitterZ = noseZ + proud * 2;

  for (const side of [-1, 1]) {
    const x = side * headX;
    put(housingMat, new THREE.BoxGeometry(lampW, lampH, lampD), [x, headY, noseZ - lampD * 0.45], 0);
    put(lensMat, new THREE.PlaneGeometry(lampW * 0.87, lampH * 0.8), [x, headY, noseFaceZ], 0);
    const p = new THREE.Vector3(x, headY, emitterZ);
    if (side < 0) emitterW.left = p; else emitterW.right = p;
  }

  for (const side of [-1, 1]) {
    const x = side * tailX;
    put(housingMat, new THREE.BoxGeometry(panelW * 1.2, panelH * 3.0, lampD), [x, tailY, rearZ + lampD * 0.45], 0);
    put(tailMat, new THREE.PlaneGeometry(panelW, panelH), [x, tailY + panelH * 0.7, rearZ - proud], Math.PI);
    put(brakeMat, new THREE.PlaneGeometry(panelW, panelH * 1.1), [x, tailY - panelH * 0.7, rearZ - proud], Math.PI);
  }

  // amber side markers down the trailer. Only on a real trailer node: markers
  // hanging in the dark beside a truck read worse than no markers at all.
  if (tailNode && tailW.max.z - tailW.min.z > 0.001) {
    const mW = panelW * 0.34, mH = panelH * 0.55;
    const z0 = tailW.min.z + (tailW.max.z - tailW.min.z) * 0.08;
    const z1 = tailW.max.z - (tailW.max.z - tailW.min.z) * 0.08;
    const n = Math.max(2, Math.min(9, Math.round((z1 - z0) / (size.z * 0.09))));
    const mY = tailW.min.y + (tailW.max.y - tailW.min.y) * 0.42;
    for (let i = 0; i < n; i++) {
      const z = z0 + ((z1 - z0) * i) / (n - 1);
      for (const side of [-1, 1]) {
        put(markerMat, new THREE.PlaneGeometry(mW, mH),
          [side * (halfTail + proud), mY, z], side > 0 ? Math.PI / 2 : -Math.PI / 2);
      }
    }
  }

  for (const [mat, list] of buckets) {
    const merged = mergeGeometries(list, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = 'lamps_' + (mat === lensMat ? 'lens' : mat === tailMat ? 'tail'
      : mat === brakeMat ? 'brake' : mat === markerMat ? 'marker' : 'housing');
    group.add(mesh);
  }

  // position lights are always on and dim; brake panels are dark until braking
  let braking = false;
  const setBrake = (on) => {
    braking = !!on;
    brakeMat.emissiveIntensity = braking ? 1.2 : 0.03;   // 6x the lit position light
  };
  let headOn = true;
  const setHead = (on) => {
    headOn = !!on;
    lensMat.emissiveIntensity = headOn ? 2.2 : 0.05;
  };
  setBrake(false);
  setHead(true);

  model.add(group);

  // report in the truck's space, not the model's: a model that carries its own
  // scale (the Scania GLB does) would otherwise hand back numbers in its units
  const space = model.parent || model;
  const toTruck = (v) => space.worldToLocal(v.clone());
  const dir = toTruck(new THREE.Vector3(0, 0, 1)).sub(toTruck(new THREE.Vector3(0, 0, 0))).normalize();

  return {
    group,
    headlights: {
      left: toTruck(emitterW.left),
      right: toTruck(emitterW.right),
      dir,
      angle: HEAD_HALF_ANGLE,
      fullAngle: HEAD_HALF_ANGLE * 2,
      range: RANGE,
      set: setHead,
      setBrake,
    },
    rear: toTruck(new THREE.Vector3(tailX, tailY, rearZ)),
    setBrake,
    setHead,
    lights: [],          // the world lane owns the night lighting
  };
}
