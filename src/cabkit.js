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
  // the binnacle's own material, one shade under the dash and with no sheen: the cowl's job is to
  // be a hole in the dash that the gauges light up, not a frame that outshines them
  cowl: mat({ color: 0x060708, roughness: 1.0, metalness: 0.0 }),
  trim: mat({ color: 0x22252d, map: GRAIN, bumpMap: GRAIN, bumpScale: 0.003, roughness: 0.86 }),
  // metalness 1.0 with no environment map means the surface takes its colour ENTIRELY from the
  // lights - and the cab's HemisphereLight sky is 0xdfe9f5, which is why the wheel's spokes read
  // blue-grey on the frame. This is a material fix, not a hue fix: a real chrome trim in a cab
  // with no reflections in it reads as a light grey metal, so the metalness comes down and the
  // roughness goes up until it shades like metal instead of mirroring the sky.
  chrome: mat({ color: 0xb9bec6, roughness: 0.45, metalness: 0.25 }),
  // his button pods read a mid grey against a near-black rim - lighter than the wheel, well short
  // of the badge. A pod in 'dark' disappears into the bar it sits on and the cluster stops reading
  // at all, which is the whole reason the bar is there.
  pod: mat({ color: 0x474c55, roughness: 0.62, metalness: 0.16 }),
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
      // NAME EVERY KIT MESH. Merged by material, the kit is a dozen meshes and none of them had a
      // name, so no external scan, hide or exclusion could address one without counting them. A
      // `kit_<material>` name costs nothing and makes the kit addressable from outside.
      mesh.name = 'kit_' + key;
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
    // FLAT, SYMMETRIC BEZEL. This was a diagonal linear gradient, which drew a bright arc down one
    // side of every gauge and made two identical dials look different from each other. A bezel is a
    // ring: one colour, one hairline of light all the way round.
    c.beginPath(); c.arc(cx, cy, r * 1.06, 0, Math.PI * 2); c.fillStyle = '#20242a'; c.fill();
    c.beginPath(); c.arc(cx, cy, r * 1.045, 0, Math.PI * 2);
    c.lineWidth = Math.max(1, r * 0.012); c.strokeStyle = 'rgba(150,158,170,0.55)'; c.stroke();
    const f = c.createRadialGradient(cx, cy - r * 0.3, r * 0.05, cx, cy, r);
    f.addColorStop(0, '#1b2129'); f.addColorStop(0.75, '#0e1216'); f.addColorStop(1, '#06080a');
    c.beginPath(); c.arc(cx, cy, r * 0.97, 0, Math.PI * 2); c.fillStyle = f; c.fill();

    const a0 = Math.PI * 0.75, a1 = Math.PI * 2.25;
    if (o.redFrom != null) {
      c.beginPath();
      c.arc(cx, cy, r * 0.79, a0 + (o.redFrom / o.max) * (a1 - a0), a1);
      c.lineWidth = r * 0.06; c.strokeStyle = 'rgba(206,40,26,0.95)'; c.stroke();
    }
    // FINE GRADUATIONS. Six numbers and nothing between them is a diagram, not an instrument, and
    // at 480 px in the frame the minor ticks are the detail that carries the gauge.
    if (o.minor) {
      const n = Math.round(o.max / o.step) * o.minor;
      for (let i = 0; i <= n; i++) {
        if (i % o.minor === 0) continue;
        const a = a0 + (i / n) * (a1 - a0);
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * r * 0.815, cy + Math.sin(a) * r * 0.815);
        c.lineTo(cx + Math.cos(a) * r * 0.860, cy + Math.sin(a) * r * 0.860);
        c.lineWidth = Math.max(1, r * 0.011);
        c.strokeStyle = 'rgba(214,224,236,0.42)';
        c.lineCap = 'round'; c.stroke();
      }
    }
    for (let v = 0; v <= o.max + 1e-9; v += o.step) {
      const a = a0 + (v / o.max) * (a1 - a0);
      const major = v % (o.step * 2) === 0;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r * (major ? 0.72 : 0.78), cy + Math.sin(a) * r * (major ? 0.72 : 0.78));
      c.lineTo(cx + Math.cos(a) * r * 0.86, cy + Math.sin(a) * r * 0.86);
      c.lineWidth = major ? r * 0.035 : r * 0.017;
      c.strokeStyle = major ? '#f2f5f8' : 'rgba(226,233,240,0.5)';
      c.lineCap = 'round'; c.stroke();
      if (major) {
        // `ends` replaces the two numbers that close the scale - a fuel gauge reads E to F and a
        // temperature gauge C to H, and 0-to-4 with the unit word in the middle reads as a
        // placeholder. `hideEnds` leaves them off entirely, which is what lets the sub-gauges sit
        // in the gap at the bottom of a big dial without landing on its numbers.
        const atEnd = (v <= 1e-9) || (v >= o.max - 1e-9);
        let txt = String(Math.round(v / (o.divide || 1)));
        if (o.ends && atEnd) txt = v <= 1e-9 ? o.ends[0] : o.ends[1];
        if (!(o.hideEnds && atEnd)) {
          c.fillStyle = '#e7edf3';
          c.font = `700 ${Math.round(r * 0.20)}px ui-sans-serif, system-ui, sans-serif`;
          c.textAlign = 'center'; c.textBaseline = 'middle';
          c.fillText(txt, cx + Math.cos(a) * r * 0.575, cy + Math.sin(a) * r * 0.575);
        }
      }
    }
    c.fillStyle = 'rgba(200,210,222,0.85)';
    c.font = `700 ${Math.round(r * 0.14)}px ui-sans-serif, system-ui, sans-serif`;
    c.textAlign = 'center';
    // The unit label sits where the sub-gauges are NOT. At 0.44r it was behind the fuel and oil
    // dials and read as a stray 0 and an R; at 0.17r it sits in the clear band above them.
    c.fillText(o.label, cx, cy + r * (o.labelY == null ? 0.44 : o.labelY));
  };

  // HIS CLUSTER IS SIX GAUGES AND A CENTRE COLUMN, not two gauges and a window. Read off his dusk
  // frame at 1600x720: a big tacho left and a big speedo right, a small dial nested into the lower
  // centre of each, a further small dial below each, and between them a column carrying a blue gear
  // strip at the top, a row of warning icons, a round badge, and a blue information panel at the
  // bottom. Two dials and a window reads as a placeholder at any size, which is what it has looked
  // like for three builds.
  const R = H * 0.335, CY = H * 0.425;
  const LX = W * 0.180, RX = W * 0.820;
  // The big two close their scale with no number at either end, which opens the gap at the bottom
  // for the sub-gauges. Six numbers AND a sub-gauge in the same dial is what made the last version
  // collide: the sub-gauge landed on the 0 and the 20.
  dial(LX, CY, R, { max: 20, step: 2, minor: 2, label: 'x100 RPM', redFrom: 16, hideEnds: true, labelY: 0.17 });
  dial(RX, CY, R, { max: 120, step: 10, minor: 2, label: 'KM/H', hideEnds: true, labelY: 0.17 });
  // TWO sub-gauges inside each big dial, both within its face, side by side in the bottom gap
  const SUBR = R * 0.235, SUBY = CY + R * 0.560, SUBX = R * 0.340;
  dial(LX - SUBX, SUBY, SUBR, { max: 4, step: 2, minor: 2, label: 'FUEL', ends: ['E', 'F'], hideEnds: false });
  dial(LX + SUBX, SUBY, SUBR, { max: 160, step: 40, minor: 2, label: 'OIL' });
  dial(RX - SUBX, SUBY, SUBR, { max: 4, step: 2, minor: 2, label: 'TEMP', ends: ['C', 'H'], hideEnds: false });
  dial(RX + SUBX, SUBY, SUBR, { max: 30, step: 10, minor: 2, label: 'BAR' });

  // ---- centre column ----
  const cx = W * 0.5;
  const panel = (x, y, w, h, top, bottom, glow) => {
    const g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, top); g.addColorStop(1, bottom);
    c.beginPath();
    c.roundRect(x - w / 2, y, w, h, Math.round(h * 0.18));
    c.fillStyle = g; c.fill();
    if (glow) { c.strokeStyle = 'rgba(150,196,232,0.28)'; c.lineWidth = 2; c.stroke(); }
  };
  // gear strip, lit blue like his
  panel(cx, H * 0.045, W * 0.190, H * 0.105, '#2f7fb4', '#1b4c74', true);
  c.fillStyle = 'rgba(236,246,255,0.92)';
  c.font = `700 ${Math.round(H * 0.072)}px ui-monospace, monospace`;
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText('D  N  R', cx, H * 0.097);
  // the warning icon row under it
  const icons = ['#3ddc84', '#ffb04a', '#ff5a3c', '#4aa8ff'];
  icons.forEach((col, i) => {
    const ix = cx - W * 0.062 + i * W * 0.041;
    c.beginPath(); c.arc(ix, H * 0.215, H * 0.030, 0, Math.PI * 2);
    c.fillStyle = 'rgba(10,12,15,0.9)'; c.fill();
    c.strokeStyle = col; c.lineWidth = 2.5; c.stroke();
    c.beginPath(); c.arc(ix, H * 0.215, H * 0.014, 0, Math.PI * 2);
    c.fillStyle = col; c.globalAlpha = 0.75; c.fill(); c.globalAlpha = 1;
  });
  // the round badge between the gauges, chrome ring over a warm centre
  {
    const by = H * 0.415, br = W * 0.049;
    const ring = c.createLinearGradient(cx - br, by - br, cx + br, by + br);
    ring.addColorStop(0, '#9aa2ac'); ring.addColorStop(0.45, '#5c636b');
    ring.addColorStop(0.7, '#8a929b'); ring.addColorStop(1, '#3a4046');
    c.beginPath(); c.arc(cx, by, br, 0, Math.PI * 2); c.fillStyle = ring; c.fill();
    const core = c.createRadialGradient(cx, by - br * 0.25, br * 0.1, cx, by, br * 0.80);
    // A DARK EMBLEM with a warm centre, not a red lamp. The old core ran to #c8452c and read as a
    // lit button in the middle of the cluster.
    core.addColorStop(0, '#7d4034'); core.addColorStop(0.6, '#4d2a22'); core.addColorStop(1, '#241310');
    c.beginPath(); c.arc(cx, by, br * 0.80, 0, Math.PI * 2); c.fillStyle = core; c.fill();
    c.fillStyle = 'rgba(240,225,210,0.55)';
    c.font = `700 ${Math.round(br * 0.62)}px ui-sans-serif, system-ui, sans-serif`;
    c.fillStyle = 'rgba(226,214,198,0.42)';
    c.fillText('H', cx, by + br * 0.04);
  }
  // a divider, then the information panel at the bottom
  c.beginPath();
  c.moveTo(cx - W * 0.098, H * 0.575); c.lineTo(cx + W * 0.098, H * 0.575);
  c.strokeStyle = 'rgba(170,182,196,0.35)'; c.lineWidth = 2.5; c.stroke();
  panel(cx, H * 0.640, W * 0.196, H * 0.190, '#2f7fb4', '#173f61', true);
  // A LARGE EMPTY BLUE BOX IS NOT AN INFORMATION PANEL. Two labelled readings, a rule between them
  // and a bar under them, so it reads as a display with numbers on it rather than a coloured
  // rectangle. The values are static: this is a texture, and the live speed and gear are drawn over
  // it by the cluster's own overlay.
  c.textBaseline = 'middle';
  c.font = `700 ${Math.round(H * 0.044)}px ui-monospace, monospace`;
  c.textAlign = 'left';
  c.fillStyle = 'rgba(198,222,240,0.80)';
  c.fillText('TRIP', cx - W * 0.084, H * 0.700);
  c.fillText('RANGE', cx - W * 0.084, H * 0.762);
  c.textAlign = 'right';
  c.fillStyle = 'rgba(240,250,255,0.95)';
  c.fillText('248', cx + W * 0.084, H * 0.700);
  c.fillText('612', cx + W * 0.084, H * 0.762);
  c.beginPath();
  c.moveTo(cx - W * 0.084, H * 0.732); c.lineTo(cx + W * 0.084, H * 0.732);
  c.strokeStyle = 'rgba(180,206,228,0.30)'; c.lineWidth = 2; c.stroke();
  // a level bar, two thirds along
  c.fillStyle = 'rgba(12,26,38,0.75)';
  c.fillRect(cx - W * 0.084, H * 0.800, W * 0.168, H * 0.016);
  c.fillStyle = 'rgba(140,206,246,0.85)';
  c.fillRect(cx - W * 0.084, H * 0.800, W * 0.112, H * 0.016);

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
  // ---- THE T ----
  // His wheel is not a three-spoke. It is ONE HORIZONTAL BAR through the hub with a button cluster
  // at each end of it, a round chrome badge on the hub, and a SINGLE spoke down to six o'clock.
  // What we had was three spokes at nine, three and six - a Y - and a Y is the first thing the eye
  // rejects on a wheel, before it ever gets to size or position. Read off his dusk frame
  // 1000296679 at 1600x720: the bar runs unbroken from rim to rim through the hub, the clusters
  // sit at roughly 42 percent of the radius, and the badge is a bright ring with a dark centre.
  const barH = OD * 0.100;            // bar section, vertical
  const barT = OD * 0.040;            // bar section, through the wheel plane
  const barZ = 0.004;
  const barHalf = R - tubeR * 0.30;   // ends INSIDE the rim tube, so the bar joins the rim
  const barIn = bossR * 0.92;         // where each half starts, leaving a gap for the badge
  for (const sgn of [-1, 1]) {
    const segLen = barHalf - barIn;
    const segX = sgn * (barIn + segLen / 2);
    col.box('dark', segLen, barH, barT, [segX, 0, barZ]);
    // A LIGHTER TOP EDGE. The horizontal line IS the design, and a near-black bar on a near-black
    // dash has no line to read - the same fault as the pillar with no inner edge.
    col.box('trim', segLen * 0.98, barH * 0.15, barT * 0.55, [segX, barH * 0.44, barZ + barT * 0.28]);
  }
  // button clusters at the two ends of the bar
  const podX = OD * 0.198, podW = OD * 0.132, podH = OD * 0.128, podD = OD * 0.044;
  for (const sgn of [-1, 1]) {
    col.box('pod', podW, podH, podD, [sgn * podX, 0, barZ + podD * 0.30]);
    // five round buttons in a cross, each proud of the pod face so the cluster catches light
    for (const [bx, by] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
      col.cyl('dark', OD * 0.0165, OD * 0.0165, OD * 0.011, 10,
        [sgn * podX + bx * podW * 0.27, by * podH * 0.27, barZ + podD * 0.30 + podD * 0.55],
        [Math.PI / 2, 0, 0]);
    }
  }
  // the round chrome badge, centred on the hub and seated on the plane, not floating in front of it
  // ONE NUMBER FOR THE BADGE'S HEIGHT. On a raked wheel the hub is at the ellipse's centre, so if
  // his badge sits below that centre it is on the lower part of the pad and this becomes a small
  // positive value. 0 keeps it on the axis, which is where it is today.
  const BADGE_DY = 0;
  col.cyl('dark', bossR, bossR * 1.10, OD * 0.070, 24, [0, BADGE_DY, OD * 0.018], [Math.PI / 2, 0, 0]);
  col.push('chrome', new THREE.TorusGeometry(bossR * 0.90, tubeR * 0.22, 8, 28), [0, BADGE_DY, OD * 0.055]);
  col.cyl('chrome', bossR * 0.40, bossR * 0.40, OD * 0.018, 20, [0, BADGE_DY, OD * 0.048], [Math.PI / 2, 0, 0]);
  // the single spoke down to six o'clock
  const lowLen = R - tubeR - barIn;
  col.box('dark', OD * 0.092, lowLen, barT, [0, -(barIn + lowLen / 2), barZ]);
  col.box('trim', OD * 0.092 * 0.52, lowLen * 0.90, barT * 0.50, [0, -(barIn + lowLen / 2), barZ + barT * 0.28]);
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
      const key = m.material === M.wheelRim ? 'rim' : m.material === M.chrome ? 'chrome' : m.material === M.pod ? 'pod' : 'dark';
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
      const key = o.material === M.wheelRim ? 'rim' : o.material === M.chrome ? 'chrome' : o.material === M.pod ? 'pod' : 'dark';
      rows.push(key + ' ' + sz.toArray().map((v) => v.toFixed(3)).join('x'));
      if (b.max.y > topY) { topY = b.max.y; topOwner = key; }
      if (b.min.y < botY) { botY = b.min.y; botOwner = key; }
    });
    const gb = new THREE.Box3().setFromObject(g);
    const gsz = gb.getSize(new THREE.Vector3());
    console.log('WHEEL boxes world: group ' + gsz.toArray().map((v) => v.toFixed(3)).join('x') +
      ' | top from ' + topOwner + ', bottom from ' + botOwner + ' | ' + rows.join(' | '));
  }
  // IS THE WHEEL ROUND IN THE WORLD, AND WHAT IS THE SPAN ACTUALLY COUNTING? The two numbers the
  // lane has been reading are a box, 0.632 x 0.712, and a vertex span, 489 x 567 px over 8592
  // verts. Neither can be our wheel. 0.632 m at this frame's own measured 847 px per metre is
  // 531 px, not the 489 the frame shows; and our three wheel meshes do not hold 8592 verts.
  // wheelRig.spin still contains the MODEL'S OWN wheel - we hide it, we do not remove it - so any
  // traversal of spin measures it too, and an invisible mesh still projects. So:
  //   (1) measure the wheel's own plane, not its box: take the two in-plane axes through the world
  //       matrix and print their lengths and the angle between them. Equal lengths and a right
  //       angle means the rim is a circle in the world and the box was lying. Different lengths is
  //       a stretch; a wrong angle is a SHEAR, and only a shear needs the full world-space inverse
  //       rather than a per-axis number.
  //   (2) count the vertices on each side of that line, so the 8592 is accounted for and the next
  //       reader does not have to guess whether the span included the hidden wheel.
  {
    // NOTE: this block is inside buildWheel(), so it sees `g` and NOTHING ELSE from dressCab.
    // The first cut of it named `kitWheel` and `wheelRig` here, neither of which exists in this
    // scope: `DRESS failed at add: kitWheel is not defined`, dressCab returned null and the whole
    // cab went with it. A ReferenceError does not show up in node --check and it does not show up
    // in a grep - it shows up on the first frame, as a missing cockpit. The vert count for
    // everything under spin is printed by the caller, which is the only place both names exist.
    g.updateWorldMatrix(true, true);
    const A = new THREE.Matrix3().setFromMatrix4(g.matrixWorld);
    const ax = new THREE.Vector3(1, 0, 0).applyMatrix3(A);
    const ay = new THREE.Vector3(0, 1, 0).applyMatrix3(A);
    const lx = ax.length(), ly = ay.length();
    const ang = Math.acos(Math.min(1, Math.max(-1, ax.dot(ay) / (lx * ly || 1)))) * 180 / Math.PI;
    let kv = 0;
    g.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes.position) kv += o.geometry.attributes.position.count; });
    console.log('WHEEL roundness: |x| ' + lx.toFixed(4) + ' |y| ' + ly.toFixed(4) +
      ' ratio y/x ' + (ly / lx).toFixed(4) + ' in-plane angle ' + ang.toFixed(2) + ' deg (90.00 = no shear)' +
      ' | kit wheel verts ' + kv);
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

  // ---- the model's own roof stays ON ----
  // The cut is deleted, not disabled: this file is cut from a base that predates the deletion, so
  // every whole-file handoff from it reinstated a 3259-triangle cut on a 0.11 m part and threw
  // `Cannot read properties of null (reading 'max')` doing it. The try/catch kept the cab alive,
  // which is exactly why it survived: a caught fault is a quiet one. The cut's log token does not
  // appear in this file at all - the count the integrator checks must read 0 on every handoff.
  //
  // The MESH SCAN stays, because clearAround() below needs the body mesh and used to silently do
  // nothing without it. Only the cut is gone.
  let roofCut = 0;
  let bodyMesh = null;
  setStage('bodymesh');
  {
    const skip = /gauge|needle|wheel_|interior_details|cluster_glow/i;
    const cands = [];
    holder.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const nm = o.name || '';
      if (/cluster_glow/.test(nm)) { o.visible = false; return; }
      if (skip.test(nm)) return;
      o.geometry.computeBoundingBox();
      const bb = o.geometry.boundingBox;
      if (!bb) return;
      const tris = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      cands.push({ o, nm, tris, top: bb.max.y, size: bb.getSize(new THREE.Vector3()) });
    });
    // A shell is big in at least TWO axes with its top near the roof; "largest mesh" alone picked a
    // component on the first run. Kept as it was, because clearAround depends on this choice.
    const shell = cands.filter((c) => {
      const axes = [c.size.x, c.size.y, c.size.z].filter((v) => v >= 1.2).length;
      return axes >= 2 && c.top >= 0.8;
    });
    const pool = shell.length ? shell : cands;
    pool.sort((a, b) => (b.tris - a.tris) || (b.top - a.top));
    if (pool.length) bodyMesh = pool[0].o;
    console.log('BODY mesh scan: ' + cands.length + ' considered, ' + shell.length +
      ' shell-shaped, bodyMesh ' + (bodyMesh ? '"' + (bodyMesh.name || '(unnamed)') + '"' : 'NULL'));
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
  // THE HEADER HAD NO EDGE, NOT NO LIGHT. Its underside faces straight down, receives only the
  // ground bounce and renders at 3-5 luma, and its front edge is a square 90 degree corner with
  // no highlight to say where the band ends. A 12-15 mm chamfer on the front edge plus a
  // gradient band on the underside is the spec; built here as a lit ramp strip on the front edge
  // and three underside bands, because the merged colour box cannot be chamfered in place.
  {
    // A 13 mm chamfer at 1.72 m subtends about 11 px, and an 11 px lit face is a STRIP at any
    // brightness: the world lane measured it as a flat 14-row shelf at 74.0 luma, three times the
    // 25-35 target, and it was the brightest thing between the header and the sky. Narrowed to
    // 4 mm so it subtends 3-4 px and reads as a soft edge rather than a face, and dropped to a
    // near-black rough material so its brightest row stays under 35.
    const rampMat = new THREE.MeshStandardMaterial({ color: 0x14110b, roughness: 0.95, metalness: 0.0 });
    const ramp = new THREE.Mesh(new THREE.BoxGeometry(2.18, 0.004, 0.004), rampMat);
    ramp.name = 'headerChamfer';
    ramp.position.set(0, P.roofY - 0.085 - 0.007, 1.12 + 0.12 - 0.007);
    g.add(ramp);
    const bands = [[0x1a1712, 0.06, 1.12 + 0.12 - 0.06], [0x141109, 0.05, 1.12 + 0.12 - 0.11]];
    for (let bi = 0; bi < bands.length; bi++) {
      const [hex, depth, zAt] = bands[bi];
      const b = new THREE.Mesh(new THREE.PlaneGeometry(2.18, depth),
        new THREE.MeshStandardMaterial({ color: hex, roughness: 0.9, metalness: 0.03, side: THREE.DoubleSide }));
      b.name = 'headerBand' + bi;
      b.rotation.x = Math.PI / 2;
      b.position.set(0, P.roofY - 0.085 - 0.001, zAt);
      g.add(b);
    }
  }
  // ---- the interior mirror: ITS OWN GROUP, so the glass and the housing move together ----
  // The glass used to be a lone plane and the housing was two faces of the merged colour
  // meshes, so raising the glass left the housing behind at dash height. Spec: glass and
  // housing in one group, housing 0.28 x 0.09 m and 6 mm deep, 2 mm proud on the driver's
  // side, darker than the glass. The GROUP is raised to eye-band height by truck.js after the
  // cab loads, in world metres, so the placement does not depend on this file's units.
  {
    const unit = new THREE.Group();
    unit.name = 'interiorMirror';
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.85, metalness: 0.05 });
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.09, 0.006), housingMat);
    housing.name = 'interiorMirrorHousing';
    unit.add(housing);
    const im = new THREE.Mesh(
      new THREE.PlaneGeometry(0.24, 0.062),
      new THREE.MeshBasicMaterial({ color: 0x1a1d22 }),
    );
    im.name = 'interiorMirrorGlass';
    // 2 mm proud of the housing ON THE DRIVER'S SIDE, which is -z: the plane was placed at +0.005
    // with its face turned to -z, so the housing's front face sat in front of the glass and the
    // glass was never drawn - which is why a render target with real content in it (mean 37.3,
    // max 255, top rows at 75) still measured a flat 32.6 with sd 0.8 on the glass rect.
    im.position.set(0, 0, -0.005);
    im.rotation.y = Math.PI;
    // A RENDER-TARGET TEXTURE IS UPSIDE DOWN ON A PLANE. Measured with the glass drawing: rows
    // 123-143 read 42-50 (road) above rows 147-171 reading 121-136 (sky), i.e. the reflection was
    // vertically inverted. Turning the plane half a turn about its own normal fixes the vertical
    // and gives the horizontal flip a real mirror has, which the backward camera alone does not.
    im.rotation.z = Math.PI;
    unit.add(im);
    unit.position.set(0, P.roofY - 0.225, 1.00);
    g.add(unit);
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

    // ---- THE WINDOW SURROUND ----
    // His left side is a DOOR with a framed opening: a heavy dark surround all the way round the
    // glass, a quarter-light split off above it by a horizontal bar, and a grab handle on the
    // pillar. Ours is a hole with desert in it and a sill under it, which is why the left side
    // reads as a pillar in a void rather than as a cabin.
    // Everything here sits at x 1.105, just inboard of the door card's inner face at 1.11, and on
    // the opening's own edges: the belt line at y 0.98 that the door card already establishes, the
    // header at 1.68, and the card's own front and rear extents at z 0.95 and -0.91. Those four
    // numbers come from parts that are already in the kit, not from a guess at the model.
    const WX = s * 1.105;
    // the surround: a heavy rail on all four sides, so the glass has an edge to sit in
    col.box('dark', 0.040, 0.075, 1.90, [WX, 1.688, 0.020]);            // header rail
    col.box('dark', 0.040, 0.085, 1.90, [WX, 0.968, 0.020]);            // belt rail
    col.box('dark', 0.040, 0.795, 0.075, [WX, 1.328, 0.918]);           // front post
    col.box('dark', 0.040, 0.795, 0.075, [WX, 1.328, -0.878]);          // rear post
    // a quarter light split off above the main pane, exactly as his has
    col.box('dark', 0.040, 0.048, 1.90, [WX, 1.446, 0.020]);
    // a soft inner bevel on the belt rail: the one line the eye follows along the bottom of a window
    col.box('trim', 0.014, 0.020, 1.86, [s * 1.092, 1.006, 0.020]);
    // the grab handle on the front post, which is the detail that says "cabin" rather than "hole"
    col.cyl('dark', 0.017, 0.017, 0.230, 10, [s * 1.086, 1.145, 0.905], [Math.PI / 2, 0, 0]);
    col.box('dark', 0.030, 0.030, 0.030, [s * 1.090, 1.145, 0.795]);
    col.box('dark', 0.030, 0.030, 0.030, [s * 1.090, 1.145, 1.015]);
  }

  // ---- dash top: one moulded pad running the full width ----
  {
    col.box('dash', 2.24, 0.075, 0.36, [0, 0.905, 0.90]);
    // THE SURFACE ITSELF. His dash top is a mid grey-blue pad that catches the sky along its front
    // edge; ours is 0x0c0d10, which is why the whole dash reads as a black mass with one lit
    // rectangle in it. This is a SKIN over the pad rather than a change to the `dash` material,
    // because `dash` is also the console and the door caps and lifting it everywhere at once is
    // how a cockpit turns grey. One surface, one material, nothing else moves.
    col.box('trim', 2.23, 0.005, 0.355, [0, 0.9435, 0.90]);
    // and a soft highlight along the leading edge, where his catches the light
    col.box('chrome', 2.23, 0.004, 0.010, [0, 0.9440, 1.070]);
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
    // A COWL IS DARKER THAN THE DASH IT SITS IN, not brighter. `dashTop` is 0x0b0c10 already, but
    // this is the one surface the eye is asked to look INTO, and a frame that competes with its own
    // gauges is the wrong way round. One shade under, and non-reflective.
    const m = new THREE.Mesh(geo, M.cowl);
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
  // ROUNDED, not a box with a bar on top of it. His cowl curves down into the dash at both ends
  // and rolls under at the bottom, and at this size those two curves are what separate a moulded
  // binnacle from a rectangle. Both sit OUTSIDE the dial plane - the ends beyond the cheeks, the
  // sill below the face - because anything between the eye and that plane hides a gauge, which is
  // the fault this binnacle has already been broken by twice.
  piece('binnacle_end_l', new THREE.CylinderGeometry(0.050, 0.050, 0.10, 12), [0.262, 0.055, 0.050]);
  piece('binnacle_end_r', new THREE.CylinderGeometry(0.050, 0.050, 0.10, 12), [-0.262, 0.055, 0.050]);
  piece('binnacle_sill', new THREE.CylinderGeometry(0.020, 0.020, 0.520, 10), [0, -0.118, 0.086], [0, 0, Math.PI / 2]);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(0.48, 0.20),
    // THE DIALS WERE NEVER LIT, AND THE EMISSIVE COLOUR IS WHY. `emissive: 0x0a0d12` is very
    // nearly black, so however high the intensity went, the face emitted nothing - the texture was
    // only ever a diffuse map, and in a cab with no light on it a diffuse map renders at about a
    // tenth of its own values. That is the measured (24.5, 20.4, 16.2) with a brightest pixel of
    // (55, 46, 38): the drawing was right and nothing was lighting it.
    // Now the texture IS the emission - emissive white with the same texture as emissiveMap, which
    // is exactly how the centre screen is built and why the screen reads bright while the dials did
    // not. The white markings render near their own value and the near-black face stays dark, so
    // the gauges carry their own light and the cowl no longer has to.
    (() => {
      const t = clusterTexture();
      return new THREE.MeshStandardMaterial({
        map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.92,
        roughness: 0.45, metalness: 0.12, side: THREE.DoubleSide
      });
    })()
  );
  face.name = 'binnacleFace';
  // THE FACE AND THE COWL'S WALL ARE THE SAME PLANE, and that is the fault. `piece()` translates the
  // GEOMETRY, not the mesh, so every cowl piece's object sits at the group origin - which is why all
  // seven printed the same world position - and `binnacle_cowl` is a BoxGeometry 0.10 deep translated
  // to z 0.050, so it spans z 0.00 to 0.10 with its -z face, the one the driver sees, at exactly z 0.
  // The dial plane was also at z 0. Coplanar geometry z-fights, the near-black cowl wins most of the
  // pixels, and the dials come out as the ghost we have been looking at - at any emissive value.
  // 8 mm toward the driver clears it: local -z is the driver's side, because the wheel is at cabin z
  // 0.132 and this cluster is at 0.430.
  const FACE_Z = -0.008;
  face.position.set(0, 0, FACE_Z);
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
  // BIGGER AND BRIGHTER. At 0.30 x 0.19 with emissiveIntensity 0.5 it was the "one dim panel" on
  // an otherwise black dash. His screen is a large lit rectangle that is the brightest thing on the
  // passenger side, and brightness is what makes a dash read as switched on rather than as trim.
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.22),
    new THREE.MeshStandardMaterial({ map: t, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 0.85, roughness: 0.3 }));
  screen.position.set(-0.03, 0.055, -0.032);
  screen.rotation.y = Math.PI;
  scr.add(screen);
  g.add(scr);

  // THE FACE AND THE SCREEN ARE THE SAME IDEA AND ONLY ONE OF THEM READS. Both are a PlaneGeometry
  // with the same canvas texture in `map` and in `emissiveMap`, emissive white, a high intensity.
  // The screen is bright in every frame and the dials are not, so whatever differs between these two
  // materials IS the answer. Printed together, on one line each, rather than guessed at.
  {
    const cmp = (label, mesh) => {
      const m = mesh.material;
      console.log('FACECMP ' + label +
        ' | side ' + (m.side === THREE.DoubleSide ? 'Double' : m.side === THREE.BackSide ? 'Back' : 'Front') +
        ' | toneMapped ' + m.toneMapped + ' | depthWrite ' + m.depthWrite + ' | depthTest ' + m.depthTest +
        ' | transparent ' + m.transparent + ' | renderOrder ' + mesh.renderOrder +
        ' | emissive #' + m.emissive.getHexString() + ' x' + m.emissiveIntensity +
        ' | mapSpace ' + (m.map && m.map.colorSpace ? m.map.colorSpace : '-') +
        ' | emisSpace ' + (m.emissiveMap && m.emissiveMap.colorSpace ? m.emissiveMap.colorSpace : '-') +
        ' | visible ' + mesh.visible);
    };
    cmp('binnacleFace', face);
    cmp('centreScreen', screen);
  }

  // ---- the button panel beside the screen ----
  // His dash carries two rotary knobs and a row of switches to the right of the screen, and without
  // them the right half of the dash has one lit rectangle in it and nothing else. The chrome rings
  // are the only parts that catch light, which is what makes the panel read at all on a dark dash.
  {
    const bp = new THREE.Group();
    bp.position.set(0.92, 0.985, 0.878);
    bp.rotation.y = 0.20;
    bp.add(new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.15, 0.02), M.dark));
    for (const kx of [-0.072, 0.072]) {
      const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.028, 0.024, 16), M.dark);
      knob.rotation.x = Math.PI / 2;
      knob.position.set(kx, 0.014, -0.020);
      bp.add(knob);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.0035, 6, 18), M.chrome);
      ring.position.set(kx, 0.014, -0.030);
      bp.add(ring);
    }
    for (let i = 0; i < 5; i++) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.030, 0.016, 0.010), M.trim);
      b.position.set(-0.088 + i * 0.044, -0.048, -0.014);
      bp.add(b);
    }
    g.add(bp);
  }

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

  // ---- WHICH MATERIAL IS ACTUALLY ON SCREEN ----
  // r33 changed the cluster face's emissive from a near-black 0x0a0d12 to a white emissiveMap and
  // the cowl from dashTop to its own 0x060708, and the frame came back statistically identical -
  // mean RGB to one decimal, brightest pixel unchanged. Two independent material edits cannot both
  // reach the renderer and move no pixel, so this build says out loud what is on each mesh rather
  // than leaving it to be inferred from pixels afterwards.
  // It also settles a specific theory: the binnacle face is NOT in a collector. `face` is a
  // standalone Mesh with its own material added straight to the `cluster` group, and the `cc`
  // collector created beside it is never built - so mergeGeometries cannot be replacing its
  // material. If the log shows emissiveMap Y and emissive #ffffff on binnacleFace, the material is
  // live and the fault is somewhere else; if it shows a merged material, the theory was right.
  {
    let n = 0;
    g.traverse((o) => {
      if (!o.isMesh || !o.material || !o.visible) return;
      const m = o.material;
      n++;
      // GEOMETRY, not object position. `piece()` translates the geometry and leaves the mesh at the
      // group origin, so `getWorldPosition` printed the same 0.369,0.965,6.855 for all seven cowl
      // parts - correct, and useless for the coplanar test it was added for. The box the geometry
      // occupies in its own frame is what answers it.
      o.geometry.computeBoundingBox();
      const gb = o.geometry.boundingBox;
      const gbTxt = gb ? (gb.min.toArray().map((v) => v.toFixed(3)).join(',') + '..' +
        gb.max.toArray().map((v) => v.toFixed(3)).join(',')) : 'no-box';
      console.log('KITMAT ' + (o.name || '(unnamed)') + ' | ' + m.type + ' ' + m.uuid.slice(0, 8) +
        ' | map ' + (m.map ? 'Y' : '-') +
        ' | emissiveMap ' + (m.emissiveMap ? 'Y' : '-') +
        ' | emissive #' + (m.emissive ? m.emissive.getHexString() : '----') +
        ' x' + (m.emissiveIntensity == null ? '?' : m.emissiveIntensity) +
        ' | side ' + (m.side === THREE.DoubleSide ? 'Double' : m.side === THREE.BackSide ? 'Back' : 'Front') +
        ' | depthWrite ' + m.depthWrite + ' | toneMapped ' + m.toneMapped +
        ' | mapSpace ' + (m.map && m.map.colorSpace ? m.map.colorSpace : '-') +
        ' | geoZ ' + gbTxt);
    });
    console.log('KITMAT total ' + n + ' visible meshes in the kit');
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
    {
      // THE SPAN THAT FOOLED US. The model's own wheel is hidden, not removed, so any traversal of
      // spin counts it too and an invisible mesh still projects. Printed here because this is the
      // only scope that holds both the kit wheel and the spin node.
      let sv = 0, kv = 0;
      wheelRig.spin.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes.position) sv += o.geometry.attributes.position.count; });
      kitWheel.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes.position) kv += o.geometry.attributes.position.count; });
      console.log('WHEEL verts: kit ' + kv + ' | everything under spin ' + sv +
        (sv > kv ? ' -> a span over spin includes ' + (sv - kv) + ' verts that are not the kit wheel' : ' -> spin holds the kit wheel only'));
    }
    wheelSpin = wheelRig.spin;
    // sit the wheel where a driver's wheel sits: 0.67 m from the eye and with
    // its crown about 65 percent down the frame, so the cluster reads above it
    // and not through it. Measured, not guessed - see PATCH-wheel.md.
    // The three mount offsets were measured against THIS kit's own eye and its 0.590 m wheel, so
    // they do not port: applied to the live rig they would drag the wheel 0.39 m. Neutralised for
    // the port, which leaves the kit's wheel exactly where the model's own wheel sits - a known
    // good place. Re-derive them from the first live frame, once, not twice from arithmetic.
    // THE RIM OVER THE TACHO IS ACCEPTED - do not try to move the wheel to clear it. The rim's
    // topmost vertex projects at 0.6721 of frame width and the cluster centre is at 0.5637, but the
    // lever is brutal: 0.133 m of shift along the camera's right moves that peak 0.0066 of frame
    // width, so clearing the tacho needs ~0.145 m of world movement - the whole wheel, hub and all,
    // 14.5 cm to the left of the driver. A real truck's wheel partly occludes its cluster; an
    // off-centre wheel does not. Measured 2027-01-01, cockpit camera, vertex by vertex.
    wheelRig.mount.position.x -= 0;
    wheelRig.mount.position.y -= 0;
    wheelRig.mount.position.z -= 0;
    // ---- THE RAKE ----
    // His wheel is not vertical and ours is: the rim mesh's own world box is 0.577 x 0.577 x 0.034,
    // a disc in the XY plane, which is why it reads as a flat ring floating in the bottom of the
    // frame while his reads as a wheel you are sitting behind.
    // A disc of rake t, seen from a camera e degrees above its centre, projects at ratio
    // cos(t - e): t = 0 is a circle, t = 90 is sin(e). At this eye e is atan(0.163 / 1.531) = 6.1
    // degrees before the drop and 16.1 after it - so the SAME rake reads flatter once the wheel is
    // lower, and the two numbers can only be read together. 72 degrees is a flat truck wheel, not a
    // car's: it reads 0.56 at the dropped elevation and 0.40 once the wheel comes back up the ~0.19
    // the brief expects, which is inside the 0.33-0.44 band without a third guess.
    const RAKE = THREE.MathUtils.degToRad(72);
    // THE WHEEL'S HEIGHT IS ONE NUMBER, and this is it. Positive is DOWN from where the model's own
    // wheel sat. When the raked frame lands, this line is the whole correction - nothing else needs
    // re-deriving, because the rake is applied about the wheel's own centre and moving the centre
    // does not change the angle.
    // 0.20, set from the first raked frame: the rim's apex sat at row 565 against his 470-480, so
    // 85 px too low, and at 1.2016 m with the 1298 px focal that is 0.078 m - 0.28 less 0.078
    // rounds to 0.20. Change this number, not the arithmetic below it.
    const WHEEL_DROP = 0.20;
    {
      wheelRig.mount.updateWorldMatrix(true, false);
      const spinBefore = new THREE.Vector3(); wheelRig.spin.getWorldPosition(spinBefore);
      const pq = new THREE.Quaternion(); wheelRig.mount.parent.getWorldQuaternion(pq);
      const cq = new THREE.Quaternion(); wheelRig.mount.getWorldQuaternion(cq);
      // ABOUT THE WHEEL'S OWN HORIZONTAL AXIS, NOT WORLD X. World x is only the wheel's horizontal
      // axis if the wheel's plane happens to be the xy-plane of the world, and QA's measurement says
      // it is not: the silhouette was already 1.16 taller than wide before the rake, and 72 degrees
      // about world x took it to 1.35. A disc rotated about an axis that is not its own horizontal
      // can only ever get taller. So the axis is taken from the wheel's own world orientation -
      // buildWheel() builds the rim in its local xy-plane, so local +x IS the wheel's horizontal -
      // and the rake is applied about that, expressed in the world.
      const wq = kitWheel.getWorldQuaternion(new THREE.Quaternion());
      const axisWorld = new THREE.Vector3(1, 0, 0).applyQuaternion(wq).normalize();
      const rakeQ = new THREE.Quaternion().setFromAxisAngle(axisWorld, RAKE);
      wheelRig.mount.quaternion.copy(pq.clone().invert().multiply(rakeQ.clone().multiply(cq)));
      wheelRig.mount.updateWorldMatrix(true, true);
      // The rake turns the wheel about the MOUNT'S ORIGIN, not the wheel's centre, so put the
      // centre back where it was - measured after the fact, not assumed to be a no-op.
      const spinAfter = new THREE.Vector3(); wheelRig.spin.getWorldPosition(spinAfter);
      const fix = spinBefore.clone().sub(spinAfter);
      const ps = new THREE.Vector3(); wheelRig.mount.parent.getWorldScale(ps);
      const localFix = fix.clone().applyQuaternion(pq.clone().invert()).divide(ps);
      wheelRig.mount.position.add(localFix);
      console.log('WHEEL raked ' + (RAKE * 180 / Math.PI).toFixed(1) + ' deg about the wheel axis ' +
        axisWorld.toArray().map((v) => v.toFixed(3)).join(',') + ' (world); centre shifted ' +
        fix.length().toFixed(3) + ' m by the rotation, corrected by ' +
        localFix.toArray().map((v) => v.toFixed(3)).join(',') + ' in mount-local');
    }
    // ---- DID THE RAKE ACTUALLY HAPPEN, IN THE WORLD? ----
    // The silhouette QA measures is over 9,312 vertices, and our kit wheel is about 1,600. The
    // model's own wheel is HIDDEN, not removed, and a vertex span over `wheelRig.spin` counts it -
    // so a measured ratio of 1.13 (TALLER than wide, which no disc can be at any rake) is most
    // likely the union of our raked wheel and the model's unraked one. This line settles it without
    // a camera and without a silhouette: the world box of the KIT wheel alone. A disc of OD 0.577
    // raked by t has a world box of about 0.577 x 0.577*cos(t) x 0.577*sin(t) plus the tube, so if
    // this reads 0.577 x 0.18 x 0.55 the rake is already correct and the silhouette is contaminated.
    // Do not change RAKE or WHEEL_DROP on a number this line contradicts.
    {
      const wb = new THREE.Box3().setFromObject(kitWheel);
      const wsz = wb.getSize(new THREE.Vector3());
      const c = Math.cos(RAKE), sn = Math.sin(RAKE);
      console.log('WHEEL raked box world: ' + wsz.toArray().map((v) => v.toFixed(3)).join(' x ') +
        ' | ratio y/x ' + (wsz.y / wsz.x).toFixed(3) +
        ' | a disc of OD 0.577 at ' + (RAKE * 180 / Math.PI).toFixed(0) + ' deg expects about ' +
        (0.577).toFixed(3) + ' x ' + (0.577 * c + 0.03).toFixed(3) + ' x ' + (0.577 * sn + 0.03).toFixed(3) +
        ' | kit wheel verts ' + (() => { let n = 0; kitWheel.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.attributes.position) n += o.geometry.attributes.position.count; }); return n; })());
    }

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
      wheelRig.mount.position.addScaledVector(down, WHEEL_DROP);
      console.log('WHEEL lowered ' + WHEEL_DROP.toFixed(3) + ' m world; mount local delta ' + down.toArray().map((v) => v.toFixed(3)).join(','));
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
  // THE GLOW WAS LIGHTING THE COWL, NOT THE GAUGES. It sat at z 0.60, which is 0.07 m in FRONT of
  // the cowl's mouth at 0.53, so a point light with inverse-square falloff put roughly twelve times
  // its own intensity on the frame around the dials and made the cowl the brightest object in the
  // cockpit - the pale slab in the v101 zoom. It now sits BEHIND the dial face (0.36 against a face
  // at 0.43) with a 0.14 m reach, so it can light the recess and the face's edges and cannot reach
  // the cowl's outer frame at 0.17 m. With the face emitting its own texture the glow has nothing
  // left to do but warm the surround, which is what his frames show it doing.
  const glow = new THREE.PointLight(0xffb877, 0.06, 0.14, 2);
  glow.name = 'clusterGlow';
  glow.position.set(P.hub.x, 1.03, 0.36);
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
  // ---- THE KIT CLUSTER IS HIDDEN: THE MODEL'S OWN CLUSTER WINS -----------------------------
  // Ruled after measuring both: the kit's cluster constant P.hub.x = 0.49 projects to about 0.553
  // of frame width and the model's Gauge_Faces project to 0.5634 - 0.010 of width, sixteen pixels
  // at 1600. They are not two candidates for a position, they are the same instrument drawn twice,
  // and with the kit's near-black cowl a millimetre in front of the model's face the eye gets two
  // dials fighting at one spot, which is the "faint arcs and tick marks" the frames have shown for
  // four builds. The model's dials are already on the column (0.5634 against the wheel's 0.5796)
  // and are addressable by name, so they win and the kit's cluster goes dark. Nothing is deleted:
  // the group stays in the graph so `cluster.position` and the cowl still exist to be measured,
  // and one line turns it back on if this is ever the wrong call.
  cluster.visible = false;
  // A hidden parent does not switch a light off, and the glow was placed to warm the surround of
  // exactly the thing that is now invisible. Off too, or it keeps lighting the model's dash from
  // behind the (hidden) cowl and nobody can tell why the binnacle looks warm.
  glow.visible = false;
  console.log('KIT cluster hidden: model Gauge_Faces wins | cluster.visible ' + cluster.visible
    + ' | clusterGlow.visible ' + glow.visible + ' | cluster x ' + P.hub.x.toFixed(3));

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
