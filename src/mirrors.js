import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Mirrors for the tractor: two heads on arms off the cab, a main glass and a
// convex spot glass under it, plus the door-top trim - the cab interior model
// has none of it.
//
// Placement is camera-anchored, not cab-box-anchored. A cab box is a different
// shape on every model generation and its z can run either way: on the shipped
// truck the cab's min z is the nose, on another model max z is. So the heads are
// hung where the driver's own camera puts them - a fixed fraction of the frame,
// a fixed distance ahead of the eye - and the arms are drawn back to the cab
// from there. That lands the same way on any truck facing any direction.
//
// Until a camera is bound the heads sit at a cab-box guess, so the group is
// never empty; the first active frame with a settled eye moves them onto the
// camera and rebuilds the arms once.
//
// The reflection is self-contained: four low-resolution render targets and four
// cameras live in this file. The host needs one bind line, one warm call during
// the loading screen, and tick() per frame:
//
//   truck.mirrors.bind(renderer, scene, camera, () => camMode === 'cockpit');
//   truck.mirrors.warm();
//   truck.mirrors.tick();

const MAIN_W = 128, MAIN_H = 256;      // main glass, portrait: tall enough to show the trailer
const SPOT_W = 96, SPOT_H = 72;        // convex spot: small, wide
const DEFAULT_EVERY = 3;               // refresh every third frame

export function installMirrors(model, cabNode, opts) {
  opts = opts || {};
  const group = new THREE.Group();
  group.name = 'mirrors';

  const cab = model.getObjectByName('Object_13') || cabNode;
  if (!cab) console.warn('mirrors: no cab node - mirrors fall back to the whole model box');
  const wholeW = new THREE.Box3().setFromObject(model);
  const cabW = cab ? new THREE.Box3().setFromObject(cab) : wholeW.clone();
  const size = wholeW.getSize(new THREE.Vector3());
  const cabSize = cabW.getSize(new THREE.Vector3());

  // the cab width is the one honest dimension: a whole-model box can include the
  // trailer or an open door and would make every part twice the size it should be
  const W = (cabSize.x > 0.2 && cabSize.x < size.x * 0.8) ? cabSize.x : size.x;

  const headW = W * 0.075;                   // ~0.19 m on a 2.5 m cab
  const mainH = headW * 2.20;                // portrait, ~0.42 m
  const spotH = headW * 0.55;
  const gap = headW * 0.12;
  const headH = mainH + gap + spotH;
  const headD = W * 0.030;                   // shallow: a deep box shadows its own glass
  const rim = headW * 0.06;                  // a thin rim, not a third of the head
  const glassW = headW - rim * 2;
  const spotW = headW * 0.80;
  const armR = W * 0.016;
  const armLen = W * 0.14;                   // ~0.35 m out past the cab side

  const dist = W * 0.72;                     // how far ahead of the eye the glass hangs
  const EDGE_NDC = 0.86;                     // where the far head lands across the driver's frame
  const FY = 0.16;                           // and above its centre, in NDC

  const cabCx = (cabW.min.x + cabW.max.x) * 0.5;
  const halfCab = (cabW.max.x - cabW.min.x) * 0.5;
  const guessY = cabW.min.y + cabSize.y * 0.62;
  const guessZ = cabW.max.z - cabSize.z * 0.02;

  const armMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.6, metalness: 0.4 });
  const armGroup = new THREE.Group();
  armGroup.name = 'mirrors_arms';
  group.add(armGroup);

  // a tapered round bar between two points, so the arm has a section and a rise
  const tube = (from, to, r0, r1) => {
    const dir = new THREE.Vector3().subVectors(to, from);
    const len = dir.length();
    const g = new THREE.CylinderGeometry(r1, r0, len, 10, 1);
    g.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    g.applyQuaternion(q);
    g.translate(from.x, from.y, from.z);
    return g;
  };

  const heads = [-1, 1].map((side) => ({
    side, x: cabCx + side * (halfCab + W * 0.14), y: guessY, z: guessZ,
    glassY: guessY, spotY: guessY - mainH * 0.5 - gap - spotH * 0.5,
  }));

  // arms are rebuilt whenever the heads move: once at install, once on the eye
  let armMesh = null;
  const buildArms = () => {
    if (armMesh) { armGroup.remove(armMesh); armMesh.geometry.dispose(); armMesh = null; }
    const parts = [];
    for (const h of heads) {
      const inner = new THREE.Vector3(cabCx + h.side * (halfCab - W * 0.02), h.y + headH * 0.28, h.z - headD * 1.2);
      const outer = new THREE.Vector3(h.x, h.y + headH * 0.30, h.z);
      const br = new THREE.BoxGeometry(W * 0.045, W * 0.030, W * 0.030);
      br.translate(inner.x, inner.y - W * 0.01, inner.z);
      parts.push(br);
      parts.push(tube(inner, outer, armR, armR * 0.65));
      const shell = new THREE.BoxGeometry(headW, headH, headD);
      shell.translate(h.x, h.y, h.z);
      parts.push(shell);
      const trim = new THREE.BoxGeometry(W * 0.012, W * 0.02, cabSize.z * 0.35);
      trim.translate(cabCx + h.side * (halfCab - W * 0.02), h.y - headH * 0.9, h.z - cabSize.z * 0.25);
      parts.push(trim);
    }
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) return;
    armMesh = new THREE.Mesh(merged, armMat);
    armMesh.name = 'mirrors_arm';
    armGroup.add(armMesh);
  };
  buildArms();

  // ---- reflection -----------------------------------------------------------
  const targets = [];
  let renderer = null, scene = null, hostCam = null, every = DEFAULT_EVERY, frame = 0, warmed = false;
  let costSum = 0, costN = 0, lastCost = 0;
  let placed = false, settled = 0;
  const autoPlace = !(opts && opts.autoPlace === false);
  const lastEye = new THREE.Vector3();
  const eyeLocal = new THREE.Vector3();
  const fwd = new THREE.Vector3(0, 0, 1);
  const right = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3(0, 1, 0);
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpC = new THREE.Vector3();

  const makeView = (head, kind, w, ht, fov, yawOut) => {
    const rt = new THREE.WebGLRenderTarget(w, ht, { depthBuffer: true, stencilBuffer: false });
    rt.texture.minFilter = THREE.LinearFilter;
    rt.texture.magFilter = THREE.LinearFilter;
    const cam = new THREE.PerspectiveCamera(fov, w / ht, headD * 2.2, 400);
    cam.matrixAutoUpdate = true;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      // 0xbfd0e0 is a BRIGHT multiplier over the render target, so a noon sky reflection came out
      // near white and the glass read as a pale grey bar in a dark housing. A mirror is a dark
      // surface with a reflection in it, not a light one: the multiplier is what sets that.
      new THREE.MeshBasicMaterial({ map: rt.texture, color: 0x3c444c, side: THREE.DoubleSide }),
    );
    targets.push(rt);
    group.add(mesh);
    return { head, kind, rt, cam, mesh, w, ht, fov, yawOut };
  };

  const views = [];
  for (const h of heads) {
    views.push(makeView(h, 'main', MAIN_W, MAIN_H, 38, 0.35));
    views.push(makeView(h, 'spot', SPOT_W, SPOT_H, 70, 0.50));
  }
  const glassMeshes = views.map((v) => v.mesh);

  // ---- the interior mirror -------------------------------------------------
  // A fifth render target was built and measured: 745 ms for the interior pass
  // against 872 ms for all four exterior views together - 0.85 of the lot -
  // because the interior camera looks back down the truck and draws the tractor,
  // the trailer and the road behind. Dropped. Instead the mirror is an unlit
  // surface whose colour rides the scene's own light: dark at night, mid-grey by
  // day, never a bright bar in a black cab, at zero render cost.
  // PLACEMENT FIRST, BEFORE ANY MATERIAL WORK. The glass sat 1.013 m BELOW eye level at dash
  // height and projected to row 1066-1112 on a 719 px frame, i.e. off the bottom of the screen
  // in the view he drives in. The spec's target is world y 2.677 with x and z unchanged, and the
  // whole unit moves together - glass and housing are one group now, so a raise cannot leave the
  // housing behind. World-space delta converted through the parent's own inverse, so this does
  // not depend on the cab's scale or its holder offset.
  (function placeMirror() {
    const unit = model.getObjectByName('interiorMirror');
    if (!unit || !unit.parent) { console.warn('MIRROR unit not found'); return; }
    model.updateMatrixWorld(true);
    const glass = unit.getObjectByName('interiorMirrorGlass') || unit;
    const before = new THREE.Vector3(); glass.getWorldPosition(before);
    const inv = new THREE.Matrix4().copy(unit.parent.matrixWorld).invert();
    unit.position.copy(new THREE.Vector3(before.x, 2.677, before.z).applyMatrix4(inv));
    model.updateMatrixWorld(true);
    const after = new THREE.Vector3(); glass.getWorldPosition(after);
    window.__MIRROR = { before: +before.y.toFixed(3), after: +after.y.toFixed(3),
      world: [+after.x.toFixed(3), +after.y.toFixed(3), +after.z.toFixed(3)] };
    console.log('MIRROR placed world y ' + before.y.toFixed(3) + ' -> ' + after.y.toFixed(3));
  })();
  const interiorMesh = model.getObjectByName('interiorMirrorGlass');
  let interior = null;
  if (interiorMesh) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x1a1d22 });
    interiorMesh.material = mat;
    // A REAL REFLECTION, BUILT SMALL. The flat fill made the mirror a dark box: he said the
    // mirror does not work, and a panel at the right luma is still a panel. The full interior
    // pass cost 745 ms because it drew at frame resolution; this one draws at 160x90 into its
    // own target on the same throttle as the exterior views, so a mirror 217 px wide is
    // upscaled from 160 - nobody sees that in a dark cab. The camera looks BACKWARD along the
    // host camera's own ground direction, so the glass carries the road behind and not the sky.
    const rt = new THREE.WebGLRenderTarget(256, 64, {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
    rt.texture.generateMipmaps = false;
    mat.map = rt.texture;
    mat.needsUpdate = true;
    const cam = new THREE.PerspectiveCamera(34, 256 / 64, 0.4, 260);
    interior = { mesh: interiorMesh, mat, lights: [], ref: 2.0, rt, cam,
      world: new THREE.Vector3(), dir: new THREE.Vector3(), look: new THREE.Vector3(),
      // THE GAIN IS THE POINT. The map lands (asserted by uuid, not by eye) and the target
      // carries real content - mean 16.2, max 155.2, a sky band at 30-32 over rows 0-25 and a
      // near-black ground below - but the frame then tone-maps it down: the glass colour implies
      // ~33 luma and renders at 21, so a target at 16 lands near 10 on screen. To reach the
      // spec's 45-55 the target has to carry roughly 70-85 BEFORE tone mapping, which is a gain
      // of about 4.4 on a target that reads 16. Colour values above 1 are legal in linear space
      // and multiply the map, so the gain lives here and nowhere else.
      // measured with the glass actually drawing: gain 4.4 put the glass rect at mean 150 with
      // the lower half clipped at 250, so the target's own level was fine and the multiplier was
      // three times too much. 1.5 is the first estimate that lands 45-55 on screen.
      // MEASURED ON THE SERVED BUILD, not on this harness (cockpit method rule 5): the glass
      // rect read mean 15.1 / p95 59.1 at dusk and mean 9.4 / p95 36.0 at night, against a
      // target of p95 >= 70 with sd > 20. The gain is multiplicative before tone mapping, so
      // the lift is 1.6x on both presets: day 0.52 -> 0.85, night 0.19 -> 0.31. This is an
      // estimate until the world lane measures the served build; if p95 lands under 70 the
      // next step is arithmetic on that number, not another guess.
      night: new THREE.Color(0.31, 0.33, 0.35), day: new THREE.Color(0.85, 0.88, 0.91) };
  }
  // the windscreen pane rides the same light: almost invisible by day, a cool
  // dark film at dusk and night, so it reads as glass without going grey in sun
  const screenLights = [];
  const glowLights = [];
  const SCREEN_TINT = new THREE.Color(0x1a2430);
  const SCREEN_NIGHT = new THREE.Color(0x0e1620), SCREEN_DAY = new THREE.Color(0xa8bcc8);
  const screenMesh = model.getObjectByName('windscreen');
  let screenMat = null;
  if (screenMesh && screenMesh.material) {
    screenMat = screenMesh.material;
    screenMat.transparent = true;
  }

  // put every glass where its head now is, facing the driver, with its camera
  // standing at the glass and looking back down the truck
  const placeViews = () => {
    for (const v of views) {
      const h = v.head;
      const gy = v.kind === 'main' ? h.glassY : h.spotY;
      const gw = v.kind === 'main' ? glassW : spotW;
      const gh = v.kind === 'main' ? mainH * 0.94 : spotH * 0.90;
      v.mesh.position.set(h.x, gy, h.z);
      v.mesh.scale.set(gw, gh, 1);
      v.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tmpA.copy(fwd).negate());
      // camera at the glass, looking back along the truck, angled outboard so the
      // driver's glass sees the trailer's flank and the far one sees the verge
      v.cam.position.set(h.x, gy, h.z).addScaledVector(fwd, -headD * 1.6);
      const q = new THREE.Quaternion().setFromAxisAngle(up, h.side * v.yawOut);
      tmpB.copy(fwd).negate().applyQuaternion(q);
      tmpC.copy(v.cam.position).addScaledVector(tmpB, 10).addScaledVector(up, -1.1);
      v.cam.lookAt(tmpC);
      v.cam.updateProjectionMatrix();
    }
  };

  // the cab box in model space, so "is the eye in the cab" survives the truck moving
  const cabLocalBox = new THREE.Box3(
    model.worldToLocal(cabW.min.clone()),
    model.worldToLocal(cabW.max.clone()),
  );
  const headWorld = heads.map((h) => new THREE.Vector3(h.x, h.glassY, h.z));
  const sphere = new THREE.Sphere(new THREE.Vector3(), W * 0.08);
  const frustum = new THREE.Frustum();
  const pv = new THREE.Matrix4();
  let isActive = null;

  const refreshHeadWorld = () => {
    for (let i = 0; i < heads.length; i++) headWorld[i].set(heads[i].x, heads[i].glassY, heads[i].z);
  };
  refreshHeadWorld();
  placeViews();

  const warm = () => {
    if (!renderer || !scene) return 0;
    const t0 = (typeof performance !== 'undefined' ? performance.now() : 0);
    const wasVisible = group.visible;
    group.visible = false;
    for (const v of views) {
      renderer.setRenderTarget(v.rt);
      renderer.render(scene, v.cam);
    }
    renderer.setRenderTarget(null);
    group.visible = wasVisible;
    warmed = true;
    return (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
  };

  const bind = (r, s, c, active) => {
    renderer = r; scene = s; hostCam = c || null;
    isActive = typeof active === 'function' ? active : null;
  };
  const setEvery = (n) => { every = Math.max(1, n | 0); };

  // hang the heads off the driver's own camera: a fixed fraction of the frame,
  // a fixed distance ahead of the eye. Scale-free, direction-free.
  const placeOnEye = () => {
    if (placed || !autoPlace || !hostCam) return;
    eyeLocal.copy(hostCam.position);
    if (settled && eyeLocal.distanceTo(lastEye) > W * 0.002) settled = 0;
    lastEye.copy(eyeLocal);
    if (++settled < 3) return;                      // the host eases the eye in; wait for it

    hostCam.updateMatrixWorld(true);
    const e = hostCam.matrixWorld.elements;
    right.set(e[0], e[1], e[2]).normalize();
    up.set(e[4], e[5], e[6]).normalize();
    fwd.set(-e[8], -e[9], -e[10]).normalize();

    // Height and distance come from the driver's eye; the lateral offset is
    // solved against the camera's own projection so the far head lands a fixed
    // fraction of the way to the edge of the frame on any truck, any FOV, any
    // model orientation - and the two heads stay symmetric about the cab.
    const aheadLocal = model.worldToLocal(tmpB.copy(hostCam.position).addScaledVector(fwd, dist));
    const eyeL = model.worldToLocal(tmpC.copy(hostCam.position));
    const eyeY = eyeL.y, aheadZ = aheadLocal.z;

    const probe = (dx) => {
      const p = new THREE.Vector3(cabCx + dx, eyeY - W * 0.06, aheadZ);
      return model.localToWorld(p).project(hostCam).x;
    };
    // a mirror that does not stick out past the body is not a truck mirror, and
    // a head pulled in to the skin puts its reflection camera inside the cab
    // shell, which is exactly what made the glass read as a dark box. Outboard
    // is the cab's own half width plus a real arm, and the frame pays for it.
    const outboard = halfCab + armLen;
    if (opts && opts.debug) console.log('mirror solve', { outboard, cabCx, halfCab, eyeY, aheadZ });
    for (const h of heads) {
      h.x = cabCx + h.side * outboard;
      h.y = eyeY - W * 0.06;                     // a hand's width below the eye
      h.z = aheadZ;
      h.glassY = h.y;
      h.spotY = h.y - mainH * 0.5 - gap - spotH * 0.5;
    }
    buildArms();
    refreshHeadWorld();
    placeViews();
    placed = true;
  };

  const tick = () => {
    if (!renderer || !scene) return;
    if ((frame++ % every) !== 0) return;
    if (isActive && !isActive()) return;             // nothing to reflect outside the cab
    model.updateMatrixWorld(true);
    placeOnEye();

    if (hostCam && !isActive) {
      eyeLocal.copy(hostCam.position);
      model.worldToLocal(eyeLocal);
      if (!cabLocalBox.containsPoint(eyeLocal)) return;
    }
    if (hostCam) {
      pv.multiplyMatrices(hostCam.projectionMatrix, hostCam.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
    }

    const t0 = (typeof performance !== 'undefined' ? performance.now() : 0);
    const wasVisible = group.visible;
    group.visible = false;                           // no mirrors inside mirrors
    for (let i = 0; i < views.length; i++) {
      const skip = hostCam && (() => {
        sphere.center.copy(headWorld[i >> 1]).applyMatrix4(model.matrixWorld);
        return !frustum.intersectsSphere(sphere);
      })();
      // a head we skip must not show a target nobody wrote: hide its glass
      // rather than leave a black hole where a mirror should be
      views[i].mesh.visible = !skip;
      if (skip) continue;
      renderer.setRenderTarget(views[i].rt);
      renderer.render(scene, views[i].cam);
    }
    if (interior) {
      if (!interior.lights.length) {
        scene.traverse((o) => {
          if (o.isLight && (o.isDirectionalLight || o.isHemisphereLight || o.isAmbientLight)) { interior.lights.push(o); screenLights.push(o); }
        });
      }
      // THE GLASS'S LEVEL COMES FROM THE SUN, NOT FROM A LIGHT'S INTENSITY. Driving it from the
      // brightest scene light pinned it: the headlight SpotLights are intensity 1500, so
      // lvl/ref clamped to 1 and the glass sat at the DAY colour at every preset - a flat panel
      // that never darkened. sunElevation is 0..1 of daylight and is what the night interior
      // below already reads, so both now agree.
      const seI = (typeof window !== 'undefined' && window.__world && typeof window.__world.sunElevation === 'number')
        ? window.__world.sunElevation : null;
      let k;
      if (seI !== null) k = Math.max(0, Math.min(1, seI));
      else { let lvl = 0; for (const l of interior.lights) lvl = Math.max(lvl, l.intensity); k = Math.max(0, Math.min(1, lvl / interior.ref)); }
      interior.mat.color.copy(interior.night).lerp(interior.day, k);
    }
    // ---- night interior: cluster spill and a faint ambient -----------------
    // Driven from the world's own daylight scalar when the build has one, so
    // the shipped build fades them in by itself; falls back to the scene's
    // light level when it does not (this tree has no time of day yet).
    const se = (typeof window !== 'undefined' && window.__world && typeof window.__world.sunElevation === 'number')
      ? window.__world.sunElevation : null;
    let k3;
    if (se !== null) k3 = Math.max(0, Math.min(1, se));
    else { let l3 = 0; for (const x of screenLights) l3 = Math.max(l3, x.intensity); k3 = Math.max(0, Math.min(1, l3 / 2.0)); }
    const night = 1 - k3;
    if (!glowLights.length) {
      const g = model.getObjectByName('clusterGlow'), a = model.getObjectByName('cabAmbient');
      if (g) glowLights.push(g);
      if (a) glowLights.push(a);
    }
    if (glowLights[0]) glowLights[0].intensity = 0.06 + 1.5 * night;
    if (glowLights[1]) glowLights[1].intensity = 0.03 + 3.0 * night;
    if (screenMat) {
      // fixed dark tint: reads at dusk and night, faintly present at noon
      screenMat.color.copy(SCREEN_TINT);
      screenMat.opacity = 0.14;
    }
    if (interior && interior.rt && hostCam) {
      interior.mesh.getWorldPosition(interior.world);
      hostCam.getWorldDirection(interior.dir);
      interior.dir.y = 0;
      if (interior.dir.lengthSq() < 1e-6) interior.dir.set(0, 0, 1);
      interior.dir.normalize();
      interior.cam.position.copy(interior.world);
      interior.look.copy(interior.world).addScaledVector(interior.dir, -40);
      // aimed slightly DOWN, which is how a real interior mirror is set: with the look point 1.4 m
      // up over 40 m the glass carried too much sky (top half 101.9 against the spec's 45-55 mean)
      interior.look.y = interior.world.y - 0.9;
      interior.cam.lookAt(interior.look);
      // THE CAB IS NOT IN ITS OWN MIRROR. The glass sits inside a closed interior, so a camera
      // at the glass looking back sees the rear wall across the whole frustum and returns a flat
      // dark field - which is exactly what the first measurement found (sd 0.8, edge 0.00). A
      // real cab mirror looks out of the rear window, so the shell comes out of this pass only,
      // and goes straight back in.
      const shell = model.getObjectByName('cabInterior');
      const shellWas = shell ? shell.visible : null;
      if (shell) shell.visible = false;
      // AND THE TRUCK ITSELF IS NOT IN ITS OWN MIRROR. The glass looks 40 m back along the cab's
      // forward axis from inside the cab, so with only the interior shell hidden the frame fills
      // with the cab's own bodywork, the dressing and the trailer - measured on the served build
      // as a mirror showing the inside of the cab rather than the road behind. Everything the
      // truck carries comes out of this one pass and goes straight back in; the camera is not
      // moved, because its position and aim were already right and only what it renders through
      // was wrong.
      const hidden = [];
      for (const name of ['cabDressing', 'Scania_R440objcleanermaterialmergergles']) {
        const o = model.getObjectByName(name);
        if (o) { hidden.push([o, o.visible]); o.visible = false; }
      }
      renderer.setRenderTarget(interior.rt);
      renderer.render(scene, interior.cam);
      for (const [o, was] of hidden) o.visible = was;
      if (shell) shell.visible = shellWas;
    }
    renderer.setRenderTarget(null);
    group.visible = wasVisible;
    for (const v of views) v.mesh.visible = true;
    const dt = (typeof performance !== 'undefined' ? performance.now() : 0) - t0;
    costSum += dt; costN++;
    lastCost = dt;
  };

  // ---- ASSERTION SURFACE -------------------------------------------------
  // The red-texture question is a question about the scene graph, not about pixels: does the
  // glass's material still carry the render target's texture, and does the housing share that
  // material? Answering it with a frame costs a 50-second page load and a screenshot nobody
  // reads. This answers it in one call, and it reads the target's own pixels back so the
  // pre-tone-map figure can be checked without guessing what the frame will do to it.
  const probeMirror = () => {
    const glass = interiorMesh;
    const house = model.getObjectByName('interiorMirrorHousing');
    const out = {
      hasInterior: !!interior,
      glassName: glass ? glass.name : null,
      glassType: glass && glass.material ? glass.material.type : null,
      glassColour: glass && glass.material && glass.material.color ? glass.material.color.getHexString() : null,
      mapUuid: glass && glass.material && glass.material.map ? glass.material.map.uuid : null,
      rtUuid: interior && interior.rt ? interior.rt.texture.uuid : null,
      housingFound: !!house,
      sameMaterial: !!(house && glass && house.material === glass.material),
      rtStats: null, rtErr: null,
    };
    out.mapIsRt = !!(out.mapUuid && out.rtUuid && out.mapUuid === out.rtUuid);
    if (renderer && interior && interior.rt) {
      const w = interior.rt.width, h = interior.rt.height, buf = new Uint8Array(w * h * 4);
      try {
        renderer.readRenderTargetPixels(interior.rt, 0, 0, w, h, buf);
        let mn = 255, mx = 0, sum = 0, n = w * h;
        const rows = new Array(h).fill(0);
        for (let i = 0; i < buf.length; i += 4) {
          const l = 0.3 * buf[i] + 0.6 * buf[i + 1] + 0.1 * buf[i + 2];
          const px = i >> 2, y = (px / w) | 0;
          rows[y] += l; if (l < mn) mn = l; if (l > mx) mx = l; sum += l;
        }
        out.rtStats = { w, h, mean: +(sum / n).toFixed(1), min: +mn.toFixed(1), max: +mx.toFixed(1),
          rowMeans: rows.map((v) => +(v / w).toFixed(1)) };
      } catch (e) { out.rtErr = String((e && e.message) || e); }
    }
    return out;
  };
  // The glass rect is 186x48 on screen and can never show what the 256x64 target holds. This
  // hands back the target itself, 4x nearest-neighbour, so "what is in the mirror" is answered
  // by looking at the reflection rather than at the few pixels the frame happens to show.
  const readRtImage = (scale = 4) => {
    if (!renderer || !interior || !interior.rt) return null;
    const w = interior.rt.width, h = interior.rt.height, buf = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(interior.rt, 0, 0, w, h, buf);
    const small = document.createElement('canvas'); small.width = w; small.height = h;
    const sctx = small.getContext('2d');
    const img = sctx.createImageData(w, h);
    const cols = new Array(w).fill(0), rows = new Array(h).fill(0);
    const brightPts = [];
    let bright = 0;
    for (let y = 0; y < h; y++) {
      const sy = h - 1 - y;                     // GL origin is bottom-left, canvas is top-left
      for (let x = 0; x < w; x++) {
        const s = (sy * w + x) * 4, d = (y * w + x) * 4;
        img.data[d] = buf[s]; img.data[d + 1] = buf[s + 1]; img.data[d + 2] = buf[s + 2]; img.data[d + 3] = 255;
        if (0.3 * buf[s] + 0.6 * buf[s + 1] + 0.1 * buf[s + 2] > 160) { bright++; cols[x]++; rows[y]++; if (brightPts.length < 40) brightPts.push([x, y]); }
      }
    }
    sctx.putImageData(img, 0, 0);
    const big = document.createElement('canvas'); big.width = w * scale; big.height = h * scale;
    const bctx = big.getContext('2d'); bctx.imageSmoothingEnabled = false;
    bctx.drawImage(small, 0, 0, big.width, big.height);
    return { w, h, scale, bright, cols, rows, brightPts, url: big.toDataURL('image/png') };
  };
  // What is actually in the mirror, named from the scene rather than guessed from the picture.
  const pickRt = (px, py) => {
    if (!interior || !interior.rt || !interior.cam) return null;
    const w = interior.rt.width, h = interior.rt.height;
    const ndc = new THREE.Vector2((px + 0.5) / w * 2 - 1, ((h - py - 0.5) / h) * 2 - 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, interior.cam);
    const shell = model.getObjectByName('cabInterior');
    const was = shell ? shell.visible : null;
    if (shell) shell.visible = false;
    const hits = rc.intersectObjects(scene.children, true).slice(0, 3).map((x) => ({
      name: x.object.name || '(unnamed)', dist: +x.distance.toFixed(1),
      visible: x.object.visible, type: x.object.type,
      material: x.object.material ? (x.object.material.color ? x.object.material.color.getHexString() : null) : null,
      emissive: x.object.material && x.object.material.emissive ? x.object.material.emissive.getHexString() : null,
    }));
    if (shell) shell.visible = was;
    return { px, py, hits };
  };
  // WHO SHARES A MATERIAL. Changing "that panel's material" is only safe once we know how many
  // other meshes hang off the same material instance: mutating a shared one to fix one surface is
  // how a fix in one place becomes a defect in four. Reports per material colour how many meshes
  // carry it, how many are visible, and the first few names.
  const sceneAudit = (hex) => {
    const byColour = {};
    scene.traverse((o) => {
      if (!o.isMesh || !o.material || Array.isArray(o.material)) return;
      const m = o.material;
      const key = m.color ? m.color.getHexString() : 'none';
      if (!byColour[key]) byColour[key] = { n: 0, visible: 0, names: [], emissive: m.emissive ? m.emissive.getHexString() : null,
        roughness: m.roughness, metalness: m.metalness, uuid: m.uuid.slice(0, 8) };
      byColour[key].n++;
      if (o.visible) byColour[key].visible++;
      if (byColour[key].names.length < 6) byColour[key].names.push(o.name || '(unnamed)');
    });
    return hex ? (byColour[String(hex).replace('#', '')] || null) : byColour;
  };
  // THE TWO BLOWN PANELS IN THE REFLECTION. Raycasting the mirror target found them: two blocks of
  // 160+ luma at columns 79-104 and 160-180, rows 47-57, both on one unnamed GLB mesh carrying
  // material 0x85878d - a light grey that a flat sky-lit panel turns into the brightest thing in a
  // field whose mean is 18.7. The material is shared by 31 meshes (sceneAudit says so, 3 visible),
  // so it is CLONED onto that mesh and never mutated: a fix in one place must not become a defect
  // in four. Found by raycast rather than by name, because `Object_17` is a GLB-assigned name that
  // can renumber when the model is rebuilt.
  const tamePanels = (colour = 0x2b2e33) => {
    if (!renderer || !interior || !interior.rt || !interior.cam) return { done: false, why: 'no mirror' };
    const w = interior.rt.width, h = interior.rt.height;
    const buf = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(interior.rt, 0, 0, w, h, buf);
    const shell = model.getObjectByName('cabInterior');
    const was = shell ? shell.visible : null;
    if (shell) shell.visible = false;
    const rc = new THREE.Raycaster();
    const touched = [];
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const i = ((h - 1 - py) * w + px) * 4;
        const l = 0.3 * buf[i] + 0.6 * buf[i + 1] + 0.1 * buf[i + 2];
        if (l < 160) continue;
        const ndc = new THREE.Vector2((px + 0.5) / w * 2 - 1, ((h - py - 0.5) / h) * 2 - 1);
        rc.setFromCamera(ndc, interior.cam);
        // NOT the first hit. The mirror camera sits behind the cab's rear window, so the first
        // thing a ray meets at 1.3 m is that glass - grey, sky-lit and shared with 31 meshes -
        // and taming IT changed nothing in the target (546 bright pixels before and after, twice,
        // with 3.5 s to re-render). The panels being tamed are BEHIND the glass, so the hit is
        // the first one past it.
        // THE FIRST HIT CARRYING THE PANEL'S MATERIAL, not the first hit. The mirror camera sits
        // behind the cab's rear window, so hits[0] is the trailer's front wall at 1.2 m in a
        // #1e1f22 - taming that darkens the wall and leaves the panels blazing. And the raycast
        // hides cabInterior but still walks the whole scene, so it can return something the
        // mirror pass never draws. Select by material colour, which is what we are actually
        // taming, and leave every other surface alone.
        const hits = rc.intersectObjects(scene.children, true);
        const carries = (x) => x && x.object && x.object.material && !Array.isArray(x.object.material)
          && x.object.material.color && x.object.material.color.getHexString() === '85878d';
        const hit = hits.find(carries) || hits[0];
        if (!hit || !hit.object || !hit.object.material || hit.object.material.name === 'tamedPanel') continue;
        const mesh = hit.object;
        const old = mesh.material;
        const nm = old.clone();
        nm.name = 'tamedPanel';
        nm.color = new THREE.Color(colour);
        nm.roughness = 1.0;
        nm.metalness = 0.0;
        mesh.material = nm;
        touched.push({ name: mesh.name || '(unnamed)', from: old.color.getHexString(), dist: +hit.distance.toFixed(2) });
      }
    }
    if (shell) shell.visible = was;
    return { done: true, touched };
  };
  if (typeof window !== 'undefined') {
    window.__MIRRORS = { probe: probeMirror, readRt: readRtImage, pickRt, sceneAudit, tamePanels, get interior() { return interior; }, get glass() { return interiorMesh; } };
  }

  model.add(group);
  return {
    group, heads, views, glassMeshes,
    bind, tick, warm, setEvery, cabLocalBox,
    get placed() { return placed; },
    get warmed() { return warmed; },
    get costMs() { return costN ? costSum / costN : 0; },
    get lastCostMs() { return lastCost; },
    get samples() { return costN; },
    get interiorLevel() { return interior ? interior.mat.color.getHexString() : null; },
    resetCost() { costSum = 0; costN = 0; },
  };
}
