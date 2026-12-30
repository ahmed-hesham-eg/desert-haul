import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Mirrors for the tractor: two heads on arms off the cab's front corners, a main
// glass and a convex spot glass under it, plus the door-top trim - the cab
// interior model has none of it.
//
// Geometry sizes are fractions of the truck's own width and positions come from
// the cab node's box, so a model that is not in metres still works.
//
// The reflection is self-contained: two low-resolution render targets and two
// cameras live in this file. Nothing outside it renders, and the only wiring it
// needs is one line in the host:
//
//   truck.mirrors.bind(renderer, scene, camera, () => camMode === 'cockpit');
//
// then `truck.mirrors.tick()` once per frame, which is what truck.js already
// calls from update(). The targets refresh on a cadence, not every frame.

const MAIN_W = 128, MAIN_H = 256;      // main glass, portrait: tall enough to show the trailer
const SPOT_W = 96, SPOT_H = 72;        // convex spot: small, wide
const DEFAULT_EVERY = 3;               // refresh every third frame

export function installMirrors(model, cabNode, opts) {
  opts = opts || {};
  const group = new THREE.Group();
  group.name = 'mirrors';

  const cab = model.getObjectByName('Object_13') || cabNode;
  if (!cab) console.warn('mirrors: no cab node (Object_13) - mirrors fall back to the whole model box');
  const wholeW = new THREE.Box3().setFromObject(model);
  const cabW = cab ? new THREE.Box3().setFromObject(cab) : wholeW;
  const size = wholeW.getSize(new THREE.Vector3());
  const cabSize = cabW.getSize(new THREE.Vector3());

  const W = size.x;                          // one truck width
  const armLen = W * 0.22;                   // out past the cab, not on the A-pillar
  const armThick = W * 0.020;
  const headW = W * 0.10, headH = W * 0.105, headD = W * 0.028;
  const glassW = headW * 0.88, glassH = headH * 0.70;   // main glass fills the top of the head
  const spotW = glassW * 0.58, spotH = headH * 0.18;    // spot mirror, under the main glass

  const halfCab = Math.max(Math.abs(cabW.max.x), Math.abs(cabW.min.x));
  const headY = cabW.min.y + cabSize.y * 0.38;   // window height, not roof height
  const headZ = cabW.max.z - cabSize.z * 0.02;

  const armMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.4 });
  const glassMat = new THREE.MeshBasicMaterial({ color: 0x2a323a });   // dark until a target is bound   // map is set by bind()

  const arms = [], glasses = [];
  const heads = [];
  for (const side of [-1, 1]) {
    const x0 = side * (halfCab - W * 0.01);
    const x1 = side * (halfCab + armLen);
    const arm = new THREE.BoxGeometry(Math.abs(x1 - x0), armThick, armThick);
    arm.translate((x0 + x1) / 2, headY, headZ);
    arms.push(arm);
    const head = new THREE.BoxGeometry(headW, headH, headD);
    head.translate(x1, headY, headZ);
    arms.push(head);
    const trim = new THREE.BoxGeometry(W * 0.012, W * 0.02, cabSize.z * 0.5);
    trim.translate(side * (halfCab - W * 0.02), cabW.min.y + cabSize.y * 0.30, cabW.max.z - cabSize.z * 0.45);
    arms.push(trim);
    heads.push({ side, x: x1, y: headY, z: headZ, glassY: headY + headH * 0.12, spotY: headY - headH * 0.28 });
  }

  for (const [name, list, mat] of [['mirrors_arm', arms, armMat], ['mirrors_glass', glasses, glassMat]]) {
    if (!list.length) continue;
    const merged = mergeGeometries(list, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name;
    group.add(mesh);
  }

  // ---- reflection -----------------------------------------------------------
  const targets = [];
  const cams = [];
  let renderer = null, scene = null, hostCam = null, every = DEFAULT_EVERY, frame = 0;
  let costSum = 0, costN = 0, lastCost = 0;

  const makeView = (h, w, ht, yOff, fov, yawOut) => {
    const rt = new THREE.WebGLRenderTarget(w, ht, { depthBuffer: true, stencilBuffer: false });
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    const cam = new THREE.PerspectiveCamera(fov, w / ht, headD * 2.2, 400);   // near plane past our own housing
    // stand at the glass, look back along the truck, angled outboard so the
    // left glass sees the trailer's flank and the right glass sees the kerb
    cam.position.set(h.x, yOff, h.z - headD * 1.6);
    cam.rotation.order = 'YXZ';
    cam.rotation.y = Math.PI + yawOut * h.side * -1;
    cam.rotation.x = -0.06;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: rt.texture, color: 0xbfd0e0 }));
    targets.push(rt); cams.push(cam);
    return { rt, cam, mesh };
  };

  const views = [];
  for (const h of heads) {
    const main = makeView(h, MAIN_W, MAIN_H, h.glassY, 38, 0.22);
    main.mesh.scale.set(glassW, glassH, 1);
    main.mesh.position.set(h.x, h.glassY, h.z - headD * 0.52);
    main.mesh.rotation.y = Math.PI;
    group.add(main.mesh);
    const spot = makeView(h, SPOT_W, SPOT_H, h.spotY, 68, 0.45);
    spot.mesh.scale.set(spotW, spotH, 1);
    spot.mesh.position.set(h.x, h.spotY, h.z - headD * 0.52);
    spot.mesh.rotation.y = Math.PI;
    group.add(spot.mesh);
    views.push(main, spot);
  }
  const glassMeshes = views.map((v) => v.mesh);

  // the cab box in model space, so "is the eye inside the cab" survives the truck moving
  const cabLocal = new THREE.Box3().setFromObject(cab || model);
  model.updateMatrixWorld(true);
  const cabLocalBox = new THREE.Box3(
    model.worldToLocal(cabLocal.min.clone()),
    model.worldToLocal(cabLocal.max.clone()),
  );
  const headWorld = heads.map((h) => new THREE.Vector3(h.x, h.glassY, h.z));
  const sphere = new THREE.Sphere(new THREE.Vector3(), W * 0.08);
  const frustum = new THREE.Frustum();
  const pv = new THREE.Matrix4();
  const eyeLocal = new THREE.Vector3();

  // isActive is the host's own answer to "is the driver in the cab". Without it
  // the geometric test below is used, which needs the cab to be where the eye is.
  let isActive = null;
  const bind = (r, s, c, active) => { renderer = r; scene = s; hostCam = c || null; isActive = typeof active === 'function' ? active : null; };
  const setEvery = (n) => { every = Math.max(1, n | 0); };
  const tick = () => {
    if (!renderer || !scene) return;
    if ((frame++ % every) !== 0) return;

    // nothing to reflect when the eye is not in the cab: in chase view the
    // mirrors are a few pixels of chrome on a truck seen from behind
    if (isActive && !isActive()) return;
    if (hostCam && !isActive) {
      model.updateMatrixWorld(true);
      eyeLocal.copy(hostCam.position);
      model.worldToLocal(eyeLocal);
      if (!cabLocalBox.containsPoint(eyeLocal)) return;

      // and skip any head that is not in frame at all
      pv.multiplyMatrices(hostCam.projectionMatrix, hostCam.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
    }

    const t0 = (typeof performance !== 'undefined' ? performance.now() : 0);
    const wasVisible = group.visible;
    group.visible = false;                       // no mirrors inside mirrors
    for (let i = 0; i < views.length; i++) {
      const hw = headWorld[i >> 1];
      if (hostCam) {
        sphere.center.copy(hw).applyMatrix4(model.matrixWorld);
        if (!frustum.intersectsSphere(sphere)) continue;
      }
      renderer.setRenderTarget(views[i].rt);
      renderer.render(scene, views[i].cam);
    }
    renderer.setRenderTarget(null);
    group.visible = wasVisible;
    const dt = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    costSum += dt; costN++;
    lastCost = dt;
  };

  model.add(group);
  return {
    group, heads, views, glassMeshes,
    bind, tick, setEvery, cabLocalBox,
    get costMs() { return costN ? costSum / costN : 0; },
    get lastCostMs() { return lastCost; },
    get samples() { return costN; },
    resetCost() { costSum = 0; costN = 0; },
  };
}
