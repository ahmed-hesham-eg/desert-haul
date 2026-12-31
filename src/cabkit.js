import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Cab dressing kit: everything the driver sees that the cabin model does not
// give us - a moulded dash top, a hooded binnacle with two live dials, a centre
// stack with a screen, both door cards, roof lining, header, visors, mirror and
// a truck wheel with hands on the rim.
//
// Built in the cabin model's own space: +x is the driver's side, the windscreen
// is at +z, the floor at y = 0, the roof at y = 1.74, the wheel hub at
// (0.49, 0.77, 0.13) with a 0.243 m radius.
//
// Everything static is merged into one mesh per material, so the whole kit costs
// about a dozen draw calls rather than a hundred.

const P = {
  hub: new THREE.Vector3(0.49, 0.77, 0.132),
  hubR: 0.262,
  roofY: 1.72,
};

function grain() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const c = cv.getContext('2d');
  c.fillStyle = '#808080';
  c.fillRect(0, 0, S, S);
  for (let i = 0; i < 7000; i++) {
    const v = 105 + Math.random() * 80;
    c.fillStyle = 'rgba(' + v + ',' + v + ',' + v + ',0.32)';
    c.fillRect(Math.random() * S, Math.random() * S, 1.7, 1.7);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 5);
  return t;
}

const GRAIN = grain();
const mat = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.9, metalness: 0.03 }, o));

const M = {
  dash: mat({ color: 0x0c0d10, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.0035, roughness: 0.93 }),
  dashTop: mat({ color: 0x0b0c10, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.003, roughness: 0.97 }),
  leather: mat({ color: 0x1a1b20, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.004, roughness: 0.80 }),
  // his cab: nothing inside is lighter than #22252D except lit instruments.
  // the wheel rim reads #1D2026 in his frames, a dark cool grey with a thin
  // sheen along one edge - not the warm brown this used to be
  wheelRim: mat({ color: 0x1d2026, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.004, roughness: 0.55, metalness: 0.06 }),
  insert: mat({ color: 0x2a2320, roughness: 0.55, metalness: 0.08 }),
  head: mat({ color: 0x0e0b05, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.003, roughness: 0.99 }),
  trim: mat({ color: 0x22252d, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.003, roughness: 0.86 }),
  // metalness 1.0 with no environment map means the surface takes its colour ENTIRELY from the
  // lights - and the cab's HemisphereLight sky is 0xdfe9f5, which is why the wheel's spokes read
  // blue-grey on the frame. This is a material fix, not a hue fix: a real chrome trim in a cab
  // with no reflections in it reads as a light grey metal, so the metalness comes down and the
  // roughness goes up until it shades like metal instead of mirroring the sky.
  chrome: mat({ color: 0xb9bec6, roughness: 0.45, metalness: 0.25 }),
  dark: mat({ color: 0x191a1c, roughness: 0.55, metalness: 0.15 }),
  rubber: mat({ color: 0x141517, roughness: 0.85 }),
  skin: mat({ color: 0x9d7150, roughness: 0.72, metalness: 0.0 }),
  sleeve: mat({ color: 0x232529, roughness: 0.95 }),
};

// merge-by-material collector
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
    let n = 0;
    for (const [key, list] of buckets) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, M[key]);
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      parent.add(mesh);
      n++;
    }
    buckets.clear();
    return n;
  };
  return { box, cyl, push, build };
}

// ---------- dial face ----------
function clusterTexture() {
  const W = 1024, H = 426;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#0b0d10';
  c.fillRect(0, 0, W, H);

  const dial = (cx, cy, r, o) => {
    // A dial built with no spec used to throw on `o.max`, and the throw took the whole cab down
    // from a console WARNING - three builds spent finding it. A missing spec now skips the dial
    // and says so, because a dial that silently does not exist is the same class of fault.
    if (!o || o.max == null || o.step == null) {
      console.warn('DIAL skipped: no spec at ' + cx + ',' + cy);
      return;
    }
    const b = c.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    b.addColorStop(0, '#b9c0c9'); b.addColorStop(0.4, '#4a5058');
    b.addColorStop(0.65, '#9aa2ad'); b.addColorStop(1, '#2a2f36');
    c.beginPath(); c.arc(cx, cy, r * 1.06, 0, Math.PI * 2); c.fillStyle = b; c.fill();
    const f = c.createRadialGradient(cx, cy - r * 0.3, r * 0.05, cx, cy, r);
    f.addColorStop(0, '#1b2129'); f.addColorStop(0.75, '#0e1216'); f.addColorStop(1, '#06080a');
    c.beginPath(); c.arc(cx, cy, r * 0.97, 0, Math.PI * 2); c.fillStyle = f; c.fill();

    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    if (o.redFrom != null) {
      c.beginPath();
      c.arc(cx, cy, r * 0.79, a0 + (o.redFrom / o.max) * (a1 - a0), a1);
      c.lineWidth = r * 0.06; c.strokeStyle = 'rgba(206,40,26,0.95)'; c.stroke();
    }
    for (let v = 0; v <= o.max; v += o.step) {
      const a = a0 + (v / o.max) * (a1 - a0);
      const major = v % (o.step * 2) === 0;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r * (major ? 0.72 : 0.78), cy + Math.sin(a) * r * (major ? 0.72 : 0.78));
      c.lineTo(cx + Math.cos(a) * r * 0.86, cy + Math.sin(a) * r * 0.86);
      c.lineWidth = major ? r * 0.035 : r * 0.017;
      c.strokeStyle = major ? '#f2f5f8' : 'rgba(226,233,240,0.5)';
      c.lineCap = 'round'; c.stroke();
      if (major) {
        c.fillStyle = '#e7edf3';
        c.font = `700 ${Math.round(r * 0.21)}px ui-sans-serif, system-ui, sans-serif`;
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(v / (o.divide || 1)), cx + Math.cos(a) * r * 0.58, cy + Math.sin(a) * r * 0.58);
      }
    }
    c.fillStyle = 'rgba(200,210,222,0.85)';
    c.font = `700 ${Math.round(r * 0.14)}px ui-sans-serif, system-ui, sans-serif`;
    c.textAlign = 'center';
    c.fillText(o.label, cx, cy + r * 0.44);
  };

  const R = H * 0.465, CY = H * 0.50;   // gauges close to the cowl edges, as his are
  dial(W * 0.215, CY, R, { max: 20, step: 2, label: 'x100 RPM', redFrom: 16 });
  dial(W * 0.785, CY, R, { max: 120, step: 10, label: 'KM/H' });

  // centre information window
  const wx = W * 0.5;
  const g = c.createLinearGradient(0, H * 0.28, 0, H * 0.72);
  g.addColorStop(0, '#1a1a17'); g.addColorStop(1, '#0b0b0a');
  c.beginPath();
  c.roundRect(wx - W * 0.078, H * 0.26, W * 0.156, H * 0.48, 10);
  c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(150,142,124,0.22)'; c.lineWidth = 3; c.stroke();
  c.fillStyle = 'rgba(214,206,186,0.80)';
  c.font = `700 ${Math.round(H * 0.15)}px ui-monospace, monospace`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('N', wx, H * 0.42);
  c.fillStyle = 'rgba(255,176,74,0.95)';
  c.font = `700 ${Math.round(H * 0.10)}px ui-monospace, monospace`;
  c.fillText('0.0', wx, H * 0.60);

  const cols = ['#3ddc84', '#ffb04a', '#ff5a3c', '#4aa8ff'];
  cols.forEach((col, i) => {
    c.beginPath();
    c.arc(wx - W * 0.033 + i * W * 0.022, H * 0.17, H * 0.024, 0, Math.PI * 2);
    c.fillStyle = col; c.globalAlpha = 0.6; c.fill(); c.globalAlpha = 1;
  });

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ---------- centre screen ----------
function screenTexture() {
  const W = 512, H = 320;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#12303c'; c.fillRect(0, 0, W, H);
  c.strokeStyle = 'rgba(110,190,220,0.5)'; c.lineWidth = 12;
  c.beginPath(); c.moveTo(W * 0.30, H); c.lineTo(W * 0.42, H * 0.55); c.lineTo(W * 0.34, 0); c.stroke();
  c.strokeStyle = 'rgba(255,255,255,0.30)'; c.lineWidth = 3; c.setLineDash([12, 14]);
  c.beginPath(); c.moveTo(W * 0.30, H); c.lineTo(W * 0.42, H * 0.55); c.lineTo(W * 0.34, 0); c.stroke();
  c.setLineDash([]);
  c.fillStyle = '#ffb04a';
  c.beginPath(); c.arc(W * 0.36, H * 0.62, 9, 0, Math.PI * 2); c.fill();
  c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, 0, W, 44);
  c.fillStyle = '#9fd8ee'; c.font = '700 22px ui-sans-serif, system-ui, sans-serif';
  c.fillText('DESERT HAUL', 14, 31);
  c.fillStyle = 'rgba(170,210,230,0.85)'; c.font = '700 18px ui-monospace, monospace';
  c.textAlign = 'right'; c.fillText('A1 - 2.0 KM', W - 14, 31); c.textAlign = 'left';
  c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(0, H - 40, W, 40);
  c.fillStyle = 'rgba(205,228,238,0.9)'; c.font = '700 17px ui-sans-serif, system-ui, sans-serif';
  c.fillText('NEXT: END OF ROAD', 14, H - 14);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// The wheel: thick leather rim, three silver spokes with button pods, centre
// boss. Built in its own plane (XY, normal +Z) so the hub pivot turns it flat.
function buildWheel() {
  const g = new THREE.Group();
  g.name = 'wheelMesh';
  // Every dimension is a ratio of the wheel's own outer diameter, taken from
  // the driver's reference frames: a real R440 wheel is 0.45 to 0.48 m across,
  // the rim tube is 5.5 to 5.8 percent of that, the boss 16 to 18 percent and
  // the spokes 8 to 9 percent. Working in ratios means the wheel can be resized
  // without any of them drifting.
  // PORT TARGET: 0.360 m, not the 0.470 this kit was tuned at. The live eye moves back 0.31 m to
  // world z 11.955, which puts the hub 1.25 m ahead of it, and 0.360 m at 1.25 m is 29.0 percent
  // of frame width at hfov 52.7 - the driver's own reference frames measure 28.8. Everything else
  // in this function is a ratio of OD, so this one number resizes the whole wheel.
  // ASSERT ON THE ARTEFACT: this literal is the wheel's size and nothing else. It was reported as
  // changed to 0.377 on one build when the edit had been a str.replace against a form that no
  // longer existed - replace on a miss returns the string unchanged and exits clean, so the change
  // silently did not happen and the report said it had. Read this number back after any edit.
  // 0.377 m at 1.25 m from the eye is 30.0 percent of frame width at hfov 52.7; his frames measure
  // 29.4 to 30.3.
  // BUILD TO THE PIXEL TARGET, NOT TO A PHYSICAL DIAMETER. The spec is 480 px of 1600 at the
  // shipped lens; OD 0.377 projects to 314 px, so the factor is 480 / 314 = 1.53 and OD = 0.577.
  // (My first pass used 0.47 / 0.29 = 1.62 and got 0.611, which is 509 px = 31.8 percent - over his
  // measured 29.4 to 30.3. The error was mixing two targets: 0.29 was the PROJECTED width, not OD.)
  // OD IS A SCALE, NOT A DIAMETER: a 0.377 OD projects to 0.29 m of true width, and those two have
  // never been the same number - which is exactly how the bounding box got mistaken for a diameter.
  const OD = 0.577;                       // outer diameter, metres
  const tubeR = OD * 0.028;               // tube diameter 5.6 percent of OD
  const R = OD / 2 - tubeR;               // rim centre line
  const bossR = OD * 0.085;               // boss diameter 17 percent of OD
  const spokeW = OD * 0.090;
  const spokeT = OD * 0.048;
  const col = collector();
  col.push('wheelRim', new THREE.TorusGeometry(R, tubeR, 14, 48), [0, 0, 0]);
  // thumb rests at ten and two
  for (const a of [Math.PI * 0.83, Math.PI * 0.17]) {
    const t = new THREE.TorusGeometry(R, tubeR * 1.12, 10, 16, 0.42);
    t.applyMatrix4(new THREE.Matrix4().makeRotationZ(a - 0.21));
    col.push('wheelRim', t);
  }
  // centre boss, its chrome ring and cap
  col.cyl('dark', bossR, bossR * 1.13, OD * 0.117, 24, [0, 0, 0.026], [Math.PI / 2, 0, 0]);
  col.push('chrome', new THREE.TorusGeometry(bossR * 0.94, tubeR * 0.18, 8, 28), [0, 0, 0.085]);
  // SEATED, not floating. These sat at z 0.098 - 98 mm proud of the wheel plane - so on screen they
  // read as loose hardware hanging in front of the rim. The wheel plane is z 0, the rim tube is
  // OD * 0.028, so the hardware belongs within about one tube radius of the plane.
  col.cyl('chrome', bossR * 0.48, bossR * 0.48, OD * 0.021, 20, [0, 0, 0.020], [Math.PI / 2, 0, 0]);
  // three spokes: left, right and down, leaving twelve o'clock clear for the cluster
  const spokeLen = R - bossR * 0.80;
  for (const a of [Math.PI, 0, -Math.PI / 2]) {
    col.box('dark', spokeLen, spokeW, spokeT, [Math.cos(a) * (bossR * 0.88 + spokeLen / 2), Math.sin(a) * (bossR * 0.88 + spokeLen / 2), 0.017], [0, 0, a]);
    // The highlight strip was 'chrome' at z 0.051 - a bright 51 mm-proud strip along each spoke,
    // and with a HemisphereLight sky of 0xdfe9f5 it caught the light hard and read as a WHITE
    // spoke. His wheel is dark with the button clusters as the only detail, so the strip is dark
    // too and sits closer to the plane.
    col.box('dark', spokeLen * 0.70, spokeW * 0.24, spokeT * 1.11, [Math.cos(a) * (bossR * 1.28 + spokeLen * 0.35), Math.sin(a) * (bossR * 1.28 + spokeLen * 0.35), 0.030], [0, 0, a]);
  }
  // button pods on the left and right spokes
  for (const sgn of [-1, 1]) {
    col.box('dark', OD * 0.142, OD * 0.102, OD * 0.072, [sgn * OD * 0.229, 0.004, 0.059], [0, 0, sgn * -0.12]);
    for (let i = 0; i < 2; i++) {
      col.cyl('chrome', OD * 0.019, OD * 0.019, OD * 0.017, 10, [sgn * (OD * 0.190 + i * OD * 0.075), 0.004, 0.016], [Math.PI / 2, 0, 0]);
    }
  }
  col.build(g);
  // RECENTRE the chrome hardware on the wheel's axis. QA measured its box centre at 0.488, 2.328,
  // 12.907 against the rim's 0.423, 2.298, 12.932 - 6.5 cm off the axis in x and 3 cm in y - and a
  // chrome group whose pieces are spread across most of the face renders as a small cluster low
  // and to one side. Seating it in z (r17) fixed one axis; this fixes the other two by translating
  // the merged geometry so its own centre sits on the wheel's axis. Logged with the offset so the
  // next reader can see how far it moved rather than trusting that it did.
  {
    const ch = g.children.find((m) => m.material === M.chrome);
    if (ch && ch.geometry) {
      ch.geometry.computeBoundingBox();
      const bb = ch.geometry.boundingBox;
      if (bb) {
        const cx = (bb.min.x + bb.max.x) / 2, cy = (bb.min.y + bb.max.y) / 2;
        ch.geometry.translate(-cx, -cy, 0);
        console.log('WHEEL chrome recentred by ' + (-cx).toFixed(3) + ',' + (-cy).toFixed(3) +
          ' (was off-axis by that much in x,y)');
      }
    } else {
      console.warn('WHEEL chrome not found - recentre skipped');
    }
  }
  // RIM vs GROUP CENTRE, side by side. QA measured the rim mesh's own box centre at 0.423 while
  // the wheel GROUP's is 0.493 - a rim 7 cm left of the centre of the group it sits in. A rim's box
  // centre should be its own centre; if these two differ, either the rim mesh is not the whole rim
  // or something else in the group is pulling the centre right, and either way it would explain
  // the wheel sitting right of frame centre as well as the chrome cluster. Two numbers, one line.
  {
    g.updateMatrixWorld(true);
    const per = [];
    for (const m of g.children) {
      if (!m.geometry) continue;
      m.geometry.computeBoundingBox();
      const bb = m.geometry.boundingBox;
      if (!bb) continue;
      const key = m.material === M.wheelRim ? 'rim' : m.material === M.chrome ? 'chrome' : 'dark';
      per.push(key + ' (' + ((bb.min.x + bb.max.x) / 2).toFixed(3) + ',' +
        ((bb.min.y + bb.max.y) / 2).toFixed(3) + ')');
    }
    const all = new THREE.Box3().setFromObject(g);
    const ac = all.getCenter(new THREE.Vector3());
    console.log('WHEEL centres: group (' + ac.x.toFixed(3) + ',' + ac.y.toFixed(3) + ') | ' + per.join(' | '));
  }
  // WHAT IS ACTUALLY IN THE BOX. The group's world box is 0.632 x 0.712 x 0.536 - TALLER than it
  // is wide by 13 percent - and a raked disc seen from a camera above its centre compresses
  // vertically, it does not stretch. Projection rules that out on its own: for a rim of radius R at
  // eye height dy above the centre and distance dz, the vertical span is R cos(t) / (dz + R sin t)
  // plus its mirror at the near side, and every rake angle makes that SMALLER than the 2R / dz
  // horizontal span. So a taller-than-wide box cannot be a circular rim at any rake, and the box
  // must be carrying something that is not the rim - or the rim is not circular.
  // The second one has a mechanism already written into this file: the frame-scale block above
  // records that this frame is 8.3 percent NON-UNIFORM, and undoing a world-space non-uniform
  // scale with per-axis numbers in the wheel's own local axes does not undo it once the node
  // between them is rotated - scale and rotation do not commute. That would stretch the rim
  // vertically and leave its width right, which is exactly what 489 px wide against a 13 percent
  // taller box looks like. So print every mesh's own WORLD box, name what owns the group's top and
  // bottom, and print the rim's own x and y side by side: if rim y > rim x, that is the answer.
  {
    g.updateWorldMatrix(true, true);
    const rows = [];
    let topOwner = 'none', botOwner = 'none', topY = -1e9, botY = 1e9;
    g.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const b = new THREE.Box3().setFromObject(o);
      const sz = b.getSize(new THREE.Vector3());
      const key = o.material === M.wheelRim ? 'rim' : o.material === M.chrome ? 'chrome' : 'dark';
      rows.push(key + ' ' + sz.toArray().map((v) => v.toFixed(3)).join('x'));
      if (b.max.y > topY) { topY = b.max.y; topOwner = key; }
      if (b.min.y < botY) { botY = b.min.y; botOwner = key; }
    });
    const gb = new THREE.Box3().setFromObject(g);
    const gsz = gb.getSize(new THREE.Vector3());
    console.log('WHEEL boxes world: group ' + gsz.toArray().map((v) => v.toFixed(3)).join('x') +
      ' | top from ' + topOwner + ', bottom from ' + botOwner + ' | ' + rows.join(' | '));
  }
  return g;
}

// Drop triangles the driver never sees and would only get in the way: the
// model's own roof (the lining below replaces it) and anything of the seat
// that the eye sits inside. Done once on the geometry at load, so it costs no
// draw calls and there is nothing to fight with at run time.
function filterTris(mesh, drop) {
  const geo = mesh.geometry;
  const pos = geo.attributes.position;
  const idx = geo.index;
  const total = idx ? idx.count : pos.count;
  const keep = [];
  for (let i = 0; i < total; i += 3) {
    const a = idx ? idx.getX(i) : i;
    const b = idx ? idx.getX(i + 1) : i + 1;
    const c = idx ? idx.getX(i + 2) : i + 2;
    if (drop(pos, a, b, c)) continue;
    keep.push(a, b, c);
  }
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const src = geo.attributes[name];
    if (!src) continue;
    const size = src.itemSize;
    const arr = new Float32Array(keep.length * size);
    for (let i = 0; i < keep.length; i++) {
      for (let k = 0; k < size; k++) arr[i * size + k] = src.array[keep[i] * size + k];
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  mesh.geometry = out;
  geo.dispose();
  return total / 3 - keep.length / 3;
}

// THE STAGE WRAPPER. Every failure inside dressCab used to cost a bisect: the cab died from a
// WARNING, the console stopped mid-function, and nothing said where. This runs the real body with
// a stage label that advances as it goes, so any throw prints `DRESS failed at <stage>` and the
// cab survives with a bare interior instead of vanishing silently. A cockpit that disappears
// should say so.
export function dressCab(holder, wheelRig) {
  let stage = 'start';
  const setStage = (v) => { stage = v; };
  try {
    return dressCabInner(holder, wheelRig, setStage);
  } catch (e) {
    console.warn('DRESS failed at ' + stage + ': ' + (e && e.message));
    return null;
  }
}

function dressCabInner(holder, wheelRig, setStage) {
  setStage('units');
  const g = new THREE.Group();
  g.name = 'cabDressing';
  // ---- UNITS CONTRACT ---------------------------------------------------------------------
  // `holder` is the model's own node and it does NOT carry metres: it carries the GLB's units,
  // about a thirteenth of a metre, and nothing in the model says so. This kit builds in METRES.
  // Everything the kit makes is therefore parented under `g` and `g` is scaled by 1 / holder's
  // world scale, so one line reconciles the two frames and every part below is in metres.
  // This is the third time a frame-of-reference assumption has cost a round: the trim origin was
  // 0.22 m out, the world z printed the local, and now the model's units. Put the numbers in the
  // contract, not in a comment somewhere else.
  //
  // ---- WHAT CAME FROM THE AUTHORED FRAME (audit, no constants changed) ----------------------
  // The kit was authored against a cab that is not this cab. Three frame errors have already
  // cost a round each: the UNITS (holder is 0.0774, not 1.0), the NON-UNIFORM scale (8.3 percent,
  // so a uniform correction left the wheel oval), and the Z ORIGIN (1.78 m short). x and y
  // survived by luck, not by design. The constants that came from that frame:
  //
  //   Z axis - all 1.78 m back, now carried by g.position.z: roof lining -0.11, visor 0.94,
  //     header 1.12, mirror housing 1.00, mirror chrome 0.976, mirror glass 0.9725, mirror stalk
  //     1.00, cluster 0.430, glow 0.60, dash/vents/A-pillars 0.9 to 1.3.
  //   Y axis - survived, 45 mm low (mirror landed at 1.45 against an authored 1.495). Not touched.
  //   X axis - survived. P.hub.x = 0.49 drives the cluster and the glow.
  //   P.roofY = 1.72 - the kit's assumed interior height; every headlining part is relative to it.
  //     NOT VERIFIED against this model. If the headlining sits wrong after the roof cut starts
  //     working, this is the next suspect.
  //   THE TWO THAT WERE SILENTLY DOING NOTHING, both metres against model-unit geometry:
  //     the roof cut's 0.165 (now 0.165 * UNIT = 2.13 units) and clearAround's 0.17 radius
  //     (now 0.17 * UNIT = 2.20 units). `roof cut 0` on the console was not "nothing to cut",
  //     it was "the cut cannot reach".
  // ------------------------------------------------------------------------------------------
  holder.updateWorldMatrix(true, false);
  const HWS = holder.getWorldScale(new THREE.Vector3());
  const UNIT = HWS.x > 1e-6 ? 1 / HWS.x : 1;
  g.scale.setScalar(UNIT);
  // ---- AND THE KIT'S Z ORIGIN IS 1.78 m SHORT ------------------------------------------------
  // Scale was only half the frame error. QA on v81: the mirror glass is 0.196 x 0.062 - correct
  // size - but sits at world z 11.62, i.e. 0.33 m BEHIND the eye at 11.955, when the header it
  // belongs under is at 13.40. Its authored local z is 0.9725 and it landed at 11.62, so the
  // model's origin is at world z 10.6475 and the kit's z values were authored against a frame
  // whose origin sat 1.78 m further forward. That is why the kit's dash, vents, A-pillar trims and
  // grab handles changed nothing on v81: they are all at local z 0.9 to 1.3, which is z 11.5 to
  // 11.9 in the world - behind the driver's eye. They were not hidden and they were not the wrong
  // size. They were in the back of the cab.
  // 1.78 = 13.40 (the header plane, world) - 11.62 (where the mirror landed).
  const ZOFF = 1.78;
  g.position.z = ZOFF * UNIT;
  const col = collector();

  // ---- take the model's own roof off, and its old cluster glow with it ----
  let roofCut = 0;
  let bodyMesh = null;
  // THE MATCH, and why it is geometry rather than a name. This traverse used to test `/body/i`
  // against the mesh name. THIS MODEL HAS NO SUCH NAME - QA listed the whole cab: Object_2 through
  // Object_32, Gauge_Faces, Needle_Speedo, Needle_Tacho, wheel_FL/FR/RL/RR, Interior_Details - so
  // bodyMesh stayed null on every build, and BOTH the roof cut and clearAround have been no-ops
  // since the kit landed. `roof cut 0` was never "nothing to cut"; it was "nothing was ever found".
  // Matching by name would fix today and break on the next re-export, so the match is by GEOMETRY,
  // which is what the cut actually means: the largest mesh in the cab that is not an instrument,
  // a needle or a wheel. Ties go to the mesh whose top is highest, because the shell is what has
  // a roof. The candidates are logged by triangle count so the choice is visible on the console.
  setStage('roofcut');
  {
    const skip = /gauge|needle|wheel_|interior_details|cluster_glow/i;
    const cands = [];
    holder.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const nm = o.name || '';
      if (/cluster_glow/.test(nm)) { o.visible = false; return; }
      if (skip.test(nm)) return;
      o.geometry.computeBoundingBox();
      // computeBoundingBox leaves it NULL when the geometry has no position attribute, and the
      // read below then throws - which on v86 aborted the whole cab from a console WARNING, with
      // no CABKIT dressed and no kit at all. A mesh that cannot be measured is skipped, not fatal.
      const bb = o.geometry.boundingBox;
      if (!bb) return;
      const tris = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      cands.push({ o, nm, tris, top: bb.max.y, size: bb.getSize(new THREE.Vector3()) });
    });
    // "LARGEST non-instrument mesh" picked a component: on the first run it chose Object_16, a
    // 2.00 x 0.47 x 1.05 part with its top at 0.24, over Object_14 at 1.41 x 1.90 x 1.36 with its
    // top at 1.00 - more triangles, but not a shell. A shell is big in at least TWO axes and its
    // top is near the roof, so the rule now requires both before triangle count decides.
    const shell = cands.filter((c) => {
      const axes = [c.size.x, c.size.y, c.size.z].filter((v) => v >= 1.2).length;
      return axes >= 2 && c.top >= 0.8;
    });
    const pool = shell.length ? shell : cands;
    pool.sort((a, b) => (b.tris - a.tris) || (b.top - a.top));
    cands.slice(0, 3).forEach((c) => console.log('ROOFCUT candidate "' + c.nm + '" ' + Math.round(c.tris) +
      ' tris top ' + c.top.toFixed(2) + ' size ' + c.size.toArray().map((v) => v.toFixed(2)).join(' x ') +
      (shell.includes(c) ? ' [shell-shaped]' : '')));
    if (pool.length) bodyMesh = pool[0].o;
    console.log('ROOFCUT scan: ' + cands.length + ' meshes considered, ' + shell.length +
      ' shell-shaped (>=1.2 in two axes, top >=0.8), bodyMesh ' +
      (bodyMesh ? 'SET to "' + (bodyMesh.name || '(unnamed)') + '"' : 'NULL') +
      (shell.length ? '' : ' - NO shell-shaped mesh, fell back to largest overall'));
  }
  if (bodyMesh) {
    // The whole cut in a try/catch. A single bad mesh must never be able to abort the cab again:
    // on v86 this block threw on the first mesh it touched and took the entire interior with it,
    // reported as `cab glb failed` at WARNING level, which is why nothing looked like an error.
    // Assume every block in this kit that has never executed has the same property.
    try {
    bodyMesh.geometry.computeBoundingBox();
    if (!bodyMesh.geometry.boundingBox) throw new Error('no boundingBox on ' + (bodyMesh.name || '?'));
    // 0.165 METRES, expressed in bodyMesh's own units. The bare 0.165 was metres against
    // model-unit geometry - about 13 mm - so this cut removed almost nothing in any build.
    // NEXT SUSPECT IF THE HEADLINING STILL SITS WRONG: P.roofY = 1.72, the kit's assumed interior
    // height, which every headlining part is placed relative to and which has never been checked
    // against this model.
    const cut = bodyMesh.geometry.boundingBox.max.y - 0.165 * UNIT;
    const before = bodyMesh.geometry.index ? bodyMesh.geometry.index.count : bodyMesh.geometry.attributes.position.count;
    filterTris(bodyMesh, (pos, a, b, c) => pos.getY(a) > cut && pos.getY(b) > cut && pos.getY(c) > cut);
    const after = bodyMesh.geometry.index ? bodyMesh.geometry.index.count : bodyMesh.geometry.attributes.position.count;
    // ACCUMULATED, not assigned: the old `roofCut = ...` sat inside a traverse and every matching
    // mesh overwrote the count, so a later mesh with nothing above the cut printed 0.
    roofCut += (before - after) / 3;
    console.log('ROOFCUT body mesh "' + (bodyMesh.name || '(unnamed)') + '" maxY ' +
      bodyMesh.geometry.boundingBox.max.y.toFixed(2) + ' cut at ' + cut.toFixed(2) + ' units (UNIT ' +
      UNIT.toFixed(3) + ') removed ' + roofCut + ' tris');
    } catch (e) {
      console.warn('ROOFCUT failed, cab continues: ' + (e && e.message));
    }
  }

  setStage('parts');
  // ---- roof lining, header, visors, interior mirror ----
  // up against the shell and pulled back, with a shallow crown at the front so
  // it reads as fabric over a frame rather than a slab across the view
  col.box('head', 2.30, 0.026, 2.34, [0, P.roofY - 0.010, -0.11]);
  col.box('head', 2.24, 0.026, 0.62, [0, P.roofY - 0.040, 0.94], [0.15, 0, 0]);
  col.box('head', 2.18, 0.085, 0.24, [0, P.roofY - 0.078, 1.12]);
  col.box('head', 0.90, 0.028, 0.24, [0.52, P.roofY - 0.125, 1.00], [0.22, 0, 0]);
  col.box('head', 0.90, 0.028, 0.24, [-0.52, P.roofY - 0.125, 1.00], [0.22, 0, 0]);
  col.box('dark', 0.24, 0.10, 0.04, [0, P.roofY - 0.225, 1.00]);
  col.box('chrome', 0.21, 0.075, 0.006, [0, P.roofY - 0.225, 0.976]);
  // the glass in the interior mirror, on its own mesh so mirrors.js can find it
  // and give it a real reflection: a chrome box with no environment map is black
  // at every hour, which is worse than the painted card it replaces
  {
    const im = new THREE.Mesh(
      new THREE.PlaneGeometry(0.196, 0.062),
      new THREE.MeshBasicMaterial({ color: 0x1a1d22 }),
    );
    im.name = 'interiorMirrorGlass';
    im.position.set(0, P.roofY - 0.225, 0.9725);
    im.rotation.y = Math.PI;
    g.add(im);
  }
  col.box('dark', 0.02, 0.09, 0.02, [0, P.roofY - 0.155, 1.00]);

  // ---- A-pillar trims and grab handles: slim and a shade off the headliner,
  // so they frame the screen instead of cutting a dark band across it ----
  for (const s of [1, -1]) {
    col.box('trim', 0.058, 0.92, 0.085, [s * 1.088, 1.27, 1.00], [0, 0, s * 0.055]);
    col.cyl('chrome', 0.010, 0.010, 0.32, 8, [s * 1.025, 1.40, 0.86], [0.10, 0, s * 0.10]);
  }

  // ---- windscreen frame: rounded corners and real thickness over the glass ----
  {
    const FZ = 1.055, T = 0.062, D = 0.075, R = 0.072;
    col.box('trim', 2.04, T, D, [0, 1.012, FZ]);                    // bottom
    col.box('trim', 2.04, T, D, [0, 1.730, FZ]);                    // top
    for (const s of [1, -1]) col.box('trim', T, 0.58, D, [s * 1.090, 1.371, FZ]);
    // the windscreen itself: there was no pane in the cab at all, so a ray
    // through the centre of the glass went straight to the desert. A thin
    // tinted pane, barely there by day and a real surface at dusk
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(2.02, 0.70),
      new THREE.MeshPhysicalMaterial({
        color: 0xa8bcc8, transparent: true, opacity: 0.10, roughness: 0.06,
        metalness: 0.0, transmission: 0.0, side: THREE.DoubleSide, depthWrite: false,
      }),
    );
    glass.name = 'windscreen';
    glass.position.set(0, 1.371, FZ - 0.010);
    glass.rotation.x = -0.06;
    g.add(glass);
    const corner = (x, y, rot) => col.push('trim', new THREE.TorusGeometry(R, 0.030, 8, 12, Math.PI / 2), [x, y, FZ], [0, 0, rot]);
    corner(1.018, 1.084, -Math.PI / 2);
    corner(-1.018, 1.084, Math.PI);
    corner(1.018, 1.658, 0);
    corner(-1.018, 1.658, Math.PI / 2);
  }

  // ---- door cards, both sides ----
  for (const s of [1, -1]) {
    col.box('leather', 0.05, 0.56, 1.86, [s * 1.135, 0.44, 0.02]);
    col.box('insert', 0.02, 0.20, 1.30, [s * 1.105, 0.46, 0.04]);
    col.box('leather', 0.14, 0.075, 0.78, [s * 1.075, 0.755, 0.30]);
    col.box('dark', 0.03, 0.055, 0.16, [s * 1.06, 0.80, 0.62]);
    col.cyl('dark', 0.055, 0.055, 0.012, 16, [s * 1.10, 0.30, -0.42], [0, 0, Math.PI / 2]);
    col.box('head', 0.05, 0.10, 1.90, [s * 1.12, 0.98, 0.02]);
  }

  // ---- dash top: one moulded pad running the full width ----
  {
    col.box('dash', 2.24, 0.075, 0.36, [0, 0.905, 0.90]);
    col.cyl('dash', 0.026, 0.026, 2.24, 10, [0, 0.945, 1.075], [0, 0, Math.PI / 2]);   // soft front lip
    col.cyl('dash', 0.020, 0.020, 2.24, 10, [0, 0.865, 0.725], [0, 0, Math.PI / 2]);   // back edge
    col.box('leather', 2.24, 0.012, 0.024, [0, 0.870, 0.760]);                            // stitch line
  }

  // ---- centre console: the mass under the cluster that the dash grows into.
  // Without it the dash just stops and the interior reads as a blockout ----
  {
    const cx = P.hub.x + 0.36;   // between the seats, clear of the wheel at the driving eye
    col.box('dash', 0.44, 0.34, 0.15, [cx, 0.735, 0.760], [0.16, 0, 0]);
    col.box('dash', 0.50, 0.035, 0.19, [cx, 0.905, 0.775], [0.16, 0, 0]);      // capping
    col.box('dark', 0.36, 0.19, 0.02, [cx, 0.745, 0.845], [0.16, 0, 0]);       // switch panel
    for (let r = 0; r < 3; r++) {
      for (let i = 0; i < 4; i++) {
        col.box('chrome', 0.052, 0.022, 0.008, [cx - 0.105 + i * 0.070, 0.690 + r * 0.048, 0.858], [0.16, 0, 0]);
      }
    }
    col.box('rubber', 0.30, 0.055, 0.012, [cx, 0.840, 0.856], [0.16, 0, 0]);   // a screen slot
  }

  // ---- passenger side: vent strip and grab handle ----
  col.box('rubber', 0.26, 0.045, 0.03, [-0.72, 0.95, 0.90]);
  col.cyl('chrome', 0.012, 0.012, 0.30, 8, [-0.86, 0.80, 0.86], [0, 0, Math.PI / 2]);

  const calls = col.build(g);

  // ---- binnacle: hooded cowl, dial face and two live needles ----
  const cluster = new THREE.Group();
  cluster.name = 'binnacle';
  cluster.position.set(P.hub.x, 1.012, 0.430);
  // set into the dash, not standing on it: face tilted up toward the driver by
  // about 34 degrees, which is inside his measured 40-48 degree band once the
  // eye's own downward line is taken out
  cluster.rotation.x = -0.34;
  const cc = collector();
  // the cowl flares out at its base into a plinth so the dash surface reads as
  // running around and behind it instead of stopping at a box edge
  // The cowl, as separate named pieces so each can be hidden and tested. The
  // mouth faces the driver and is genuinely open: back wall, hood, sill and two
  // cheeks, with the dial plane set 45 mm inside so there is depth behind the hood.
  const piece = (name, geo, pos, rot) => {
    if (rot) geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rot[0], rot[1], rot[2])));
    geo.translate(pos[0], pos[1], pos[2]);
    const m = new THREE.Mesh(geo, M.dashTop);
    m.name = name;
    cluster.add(m);
    return m;
  };
  // KNOWN GOOD: one solid cowl with the dial plane on its back wall. Anything
  // put between the eye and that plane hides the dials, and an open-mouthed
  // shell did not render them either - see PATCH notes. Kept as the base until
  // the recess is solved, because a visible dial beats a correct cowl.
  piece('binnacle_cowl', new THREE.BoxGeometry(0.520, 0.215, 0.10), [0, 0.005, 0.050]);
  piece('binnacle_hood', new THREE.CylinderGeometry(0.030, 0.030, 0.520, 14), [0, 0.108, 0.060], [0, 0, Math.PI / 2]);
  piece('binnacle_cheek_l', new THREE.BoxGeometry(0.034, 0.215, 0.10), [0.26, 0, 0.050]);
  piece('binnacle_cheek_r', new THREE.BoxGeometry(0.034, 0.215, 0.10), [-0.26, 0, 0.050]);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.48, 0.20),
    // emissiveIntensity 1.0 made this a flat grey slab: a self-lit plane ignores the cowl's own
    // shading, so the face read as a placeholder box rather than a dial face set into a binnacle.
    // Dimmed so the texture carries the brightness and the cowl's geometry does the shading.
    new THREE.MeshStandardMaterial({ map: clusterTexture(), roughness: 0.45, metalness: 0.12, emissive: 0x0a0d12, emissiveIntensity: 0.35, side: THREE.DoubleSide })
  );
  face.name = 'binnacleFace';
  face.position.set(0, 0, 0);               // on the cowl's back wall                 // set back inside the mouth, clear of the back panel
  cluster.add(face);
  const needle = (x, c) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0, 0.004);
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.0045, 0.072, 0.0018), new THREE.MeshBasicMaterial({ color: c }));
    m.position.y = 0.031;
    pivot.add(m);
    cluster.add(pivot);
    return pivot;
  };
  const rpmNeedle = needle(-0.48 * (0.5 - 0.235), 0xff5a3c);
  const spdNeedle = needle(0.48 * (0.765 - 0.5), 0xffcf8a);
  g.add(cluster);
  g.add(cluster.parent === g ? cluster : new THREE.Group());

  // ---- centre screen ----
  const scr = new THREE.Group();
  // Was at x -0.30, i.e. LEFT of the driver and low at y 0.80 - behind the dash and out of frame,
  // which is why the dash read as featureless black. His dash carries the screen to the RIGHT of
  // the wheel, so it moves to x 0.55 (the wheel hub is at P.hub.x 0.49) and up to y 1.00.
  scr.position.set(0.55, 1.00, 0.895);
  scr.rotation.y = 0.30;
  const t = screenTexture();
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.30, 0.19),
    new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.5, roughness: 0.3 }));
  screen.position.set(-0.03, 0.055, -0.032);
  screen.rotation.y = Math.PI;
  scr.add(screen);
  g.add(scr);

  setStage('add');
  holder.add(g);
  g.updateWorldMatrix(true, false);
  {
    const gs = g.getWorldScale(new THREE.Vector3());
    const gb = new THREE.Box3().setFromObject(g);
    const gsz = gb.getSize(new THREE.Vector3());
    console.log('HOLDER world scale ' + HWS.toArray().map((v) => v.toFixed(4)).join(',') +
      ' | KIT normalised to ' + UNIT.toFixed(4) +
      ' | g world scale after ' + gs.toArray().map((v) => v.toFixed(4)).join(',') +
      ' | z offset +' + ZOFF + ' | kit box ' + gsz.toArray().map((v) => v.toFixed(3)).join(' x ') +
      ' (a cabin is about 2.3 x 1.7 x 2.4 m; anything near 0.2 means the normalisation is wrong)');
  }

  // ---- the wheel: hide the cabin model's own, use ours on the same pivot ----
  let wheelSpin = null;
  let kitWheel = null;
  if (wheelRig) {
    wheelRig.spin.traverse((o) => { if (o.isMesh) o.visible = false; });
    kitWheel = buildWheel();
    wheelRig.spin.add(kitWheel);
    // THE MODEL'S WHEEL FRAME IS NOT IN METRES. buildWheel() builds at OD metres, but the node it
    // is attached to carries the model's own units - QA measured the kit's wheel at 0.032 m, about
    // a ninth of 0.360, which is that scale, not a build error. So measure the frame we are in and
    // undo it: after this the wheel's WORLD diameter is OD, whatever the model's units are.
    wheelRig.spin.updateWorldMatrix(true, false);
    {
      const ws = new THREE.Vector3();
      wheelRig.spin.getWorldScale(ws);
      // PER AXIS, not ws.x: the frame is 8.3 percent non-uniform (QA measured the wheel 0.410 x
      // against 0.444 y on v81), so a uniform correction un-shrinks it and leaves it oval.
      if (ws.x > 1e-6) kitWheel.scale.set(1 / ws.x, 1 / ws.y, 1 / ws.z);
      kitWheel.updateWorldMatrix(true, true);
      const bb = new THREE.Box3().setFromObject(kitWheel);
      const sz = bb.getSize(new THREE.Vector3());
      console.log('WHEEL world: frame scale ' + ws.toArray().map((v) => v.toFixed(4)).join(',') + ' undone to ' + kitWheel.scale.toArray().map((v) => v.toFixed(3)).join(',') +
        ' | box ' + sz.toArray().map((v) => v.toFixed(3)).join(' x ') +
        ' | visible ' + kitWheel.visible + ' meshes ' + (() => { let n = 0; kitWheel.traverse((o) => { if (o.isMesh && o.visible) n++; }); return n; })());
    }
    wheelSpin = wheelRig.spin;
    // sit the wheel where a driver's wheel sits: 0.67 m from the eye and with
    // its crown about 65 percent down the frame, so the cluster reads above it
    // and not through it. Measured, not guessed - see PATCH-wheel.md.
    // The three mount offsets were measured against THIS kit's own eye and its 0.590 m wheel, so
    // they do not port: applied to the live rig they would drag the wheel 0.39 m. Neutralised for
    // the port, which leaves the kit's wheel exactly where the model's own wheel sits - a known
    // good place. Re-derive them from the first live frame, once, not twice from arithmetic.
    wheelRig.mount.position.x -= 0;
    wheelRig.mount.position.y -= 0;
    wheelRig.mount.position.z -= 0;
    // 0.28 m LOWER, and in WORLD space: the mount's parent carries about 180 + 15 + 97.5 + 97.5
    // degrees of rotation, so local +Y is not world down - the same trap the frame-scale block in
    // truck.js documents. The eye is NOT the problem - the dash and the aperture already match his
    // frame - so the wheel moves and the camera does not.
    //
    // The number comes off two frames measured the same way, topmost rim pixel with sky above it:
    // v93 row 206 (at x 820), his reference 1000296679 row 522 (at x 750). 316 px at this lens is
    // 316 / 1298 = 0.2434 of tangent, and 0.2434 x 1.2016 m = 0.293 m. 0.28 is the briefed number
    // and lands the top at about row 508; 0.293 lands it on 522. One line apart, so it is logged
    // rather than argued: if the frame shows the top still high, the delta is 0.013, not a re-cut.
    {
      wheelRig.mount.updateWorldMatrix(true, false);
      const pq = new THREE.Quaternion(); wheelRig.mount.parent.getWorldQuaternion(pq);
      const ps = new THREE.Vector3(); wheelRig.mount.parent.getWorldScale(ps);
      const down = new THREE.Vector3(0, -1, 0).applyQuaternion(pq.invert()).divide(ps);
      wheelRig.mount.position.addScaledVector(down, 0.28);
      console.log('WHEEL lowered 0.28 m world; mount local delta ' + down.toArray().map((v) => v.toFixed(3)).join(','));
    }
  }

  // ---- warm cab light so the dash reads ----
  const l1 = new THREE.PointLight(0xffe9cf, 0.22, 3.0, 2);
  l1.position.set(0.35, 1.50, 0.10);
  g.add(l1);
  const l2 = new THREE.PointLight(0xffd9b0, 0.12, 2.4, 2);
  // Night: the cluster is the one bright thing in a dark cab and in his frames it
  // puts a warm wash on the cowl and the top of the wheel. Short range so it
  // lights the cowl and the rim and nothing else. Intensity is driven from the
  // world's own sunElevation by mirrors.js tick, so it fades in as the sun goes.
  const glow = new THREE.PointLight(0xffb877, 0.06, 0.85, 2);
  glow.name = 'clusterGlow';
  glow.position.set(P.hub.x, 1.03, 0.60);
  g.add(glow);
  // and a faint interior ambient so the dash, console and door cards read as
  // silhouettes at night instead of as void - kept well under the cluster so the
  // cluster stays the brightest thing in the frame
  // a point light, not an ambient: an AmbientLight lights the whole scene and
  // would wash out the night landscape, while this falls off inside the cab
  const amb = new THREE.PointLight(0x24313f, 0.03, 2.6, 2);
  amb.name = 'cabAmbient';
  amb.position.set(0.0, 1.62, 0.35);
  g.add(amb);
  l2.position.set(-0.45, 1.15, 0.55);
  g.add(l2);

  // The driver's eye lands inside the model's own seat shell. Take the seat
  // geometry out of a ball around the eye, so the camera is never embedded in
  // the driver's own geometry. Called once the eye exists.
  const clearAround = (eyeWorld) => {
    try {
    if (!bodyMesh) return 0;
    bodyMesh.updateWorldMatrix(true, false);
    const p = bodyMesh.worldToLocal(eyeWorld.clone());
    // 0.17 METRES, expressed in bodyMesh's own units. The constant used to be a bare 0.17 against
    // geometry that is in model units, so the ball it cleared was 13 mm across and this function
    // has never removed a single triangle - which is also why moving the eye back 0.31 m produced
    // no seat-clipping report: there was nothing to clip against because nothing was ever cleared.
    const R = 0.17 * UNIT, R2 = R * R;
    const near = (pos, i) => {
      const dx = pos.getX(i) - p.x, dy = pos.getY(i) - p.y, dz = pos.getZ(i) - p.z;
      return dx * dx + dy * dy + dz * dz < R2;
    };
    const before = bodyMesh.geometry.index ? bodyMesh.geometry.index.count : bodyMesh.geometry.attributes.position.count;
    filterTris(bodyMesh, (pos, a, b, c) => near(pos, a) || near(pos, b) || near(pos, c));
    const after = bodyMesh.geometry.index ? bodyMesh.geometry.index.count : bodyMesh.geometry.attributes.position.count;
    return (before - after) / 3;
    } catch (e) { console.warn('SEATCUT failed: ' + (e && e.message)); return -1; }
  };

  // wheelNode is returned BY REFERENCE because a name lookup is not safe here: the model's own
  // GLB carries a node called wheelMesh too, and naming by traversal renamed the model's wheel
  // instead of this one - which is why the first port build still showed the old 0.214 m wheel.
  setStage('mirror');
  // the mirror's own placement, printed by the kit so a build can be read without a screenshot
  {
    const mg = holder.getObjectByName('interiorMirrorGlass');
    if (mg) {
      mg.updateWorldMatrix(true, false);
      const wp = mg.getWorldPosition(new THREE.Vector3());
      console.log('MIRROR GLASS world ' + wp.toArray().map((v) => v.toFixed(3)).join(',') +
        ' (z should be about 13.40; 9.8 means the offset went the wrong way)');
    } else {
      console.log('MIRROR GLASS not found in holder');
    }
  }
  return { dials: { rpmNeedle, spdNeedle }, wheelSpin, wheelNode: kitWheel, roofCut, clearAround, calls: calls + 4 };
}
