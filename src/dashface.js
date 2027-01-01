// Dash face detail, placed in WORLD space off the cockpit camera's own raycast and then
// expressed in the interior mesh's local space so it rides with the truck.
//
// Why this exists: both dash rects are Object_17 of the Scania interior GLB, material
// Interior_Atlas (shared with the mirror panels), and the cab kit is not drawn there at all.
// A material change on that atlas repaints the whole interior, so the detail is geometry laid
// on the measured surface: a grid conformed to the raycast hits, 6 mm proud of it, with a
// canvas texture for the seam lines, lamps and switches.
import * as THREE from 'three';

const RECTS = {
  L: { box: [600, 480, 800, 600], cols: 10, rows: 7, cw: 800, ch: 480, draw: drawLeft, lift: 0.006 },
  R: { box: [1261, 470, 1585, 610], cols: 12, rows: 6, cw: 1296, ch: 560, draw: drawRight, lift: 0.006 },
};

const TAU = Math.PI * 2;
// POLARITY: dark furniture, bright legends. Bodies sit a shade ABOVE the dash so a disc reads
// as a raised object and not a hole; the only bright marks are the printed symbols and the one
// amber lamp, so the eye goes to the cluster first and the dash second.
const BODY_TOP = '#31363d', BODY_BOT = '#15171b';
function raisedDisc(c, x, y, r, lw, warm) {
  c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = lw * 1.6;
  c.beginPath(); c.arc(x + 1.5, y + 1.5, r, -0.25 * Math.PI, 0.75 * Math.PI); c.stroke();
  c.strokeStyle = 'rgba(190,200,212,0.35)'; c.lineWidth = lw * 1.6;
  c.beginPath(); c.arc(x - 1.5, y - 1.5, r, 0.75 * Math.PI, 1.75 * Math.PI); c.stroke();
  const g = c.createRadialGradient(x - r * 0.4, y - r * 0.45, r * 0.05, x, y, r * 1.05);
  g.addColorStop(0, warm ? '#3a3222' : BODY_TOP); g.addColorStop(1, BODY_BOT);
  c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  c.strokeStyle = 'rgba(70,76,84,0.5)'; c.lineWidth = 1.5;
  c.beginPath(); c.arc(x, y, r, 0, TAU); c.stroke();
  if (warm) { c.fillStyle = 'rgba(245,196,88,0.95)'; c.beginPath(); c.arc(x, y, r * 0.34, 0, TAU); c.fill(); }
  else {
    c.strokeStyle = 'rgba(214,222,232,0.8)'; c.lineWidth = 3;
    c.beginPath(); c.moveTo(x, y - r * 0.45); c.lineTo(x, y + r * 0.10); c.stroke();
  }
}
function raisedRect(c, x, y, w, h, legend) {
  const e = 2;
  c.fillStyle = 'rgba(0,0,0,0.85)'; c.fillRect(x + e, y + h, w, e); c.fillRect(x + w, y + e, e, h);
  c.fillStyle = 'rgba(190,200,212,0.3)'; c.fillRect(x - e, y - e, w + e, e); c.fillRect(x - e, y, e, h + e);
  const g = c.createLinearGradient(x, y, x + w * 0.3, y + h);
  g.addColorStop(0, BODY_TOP); g.addColorStop(1, BODY_BOT);
  c.fillStyle = g; c.fillRect(x, y, w, h);
  c.strokeStyle = 'rgba(72,78,86,0.55)'; c.lineWidth = 1.5; c.strokeRect(x, y, w, h);
  if (legend) { c.fillStyle = legend; c.fillRect(x + w * 0.22, y + h * 0.38, w * 0.56, h * 0.24); }
}
function recessRect(c, x, y, w, h, fill, edge) {
  c.fillStyle = 'rgba(0,0,0,0.92)'; c.fillRect(x - 2, y - 2, w, h);
  c.fillStyle = 'rgba(180,190,200,0.35)'; c.fillRect(x + 2, y + 2, w, h);
  c.fillStyle = fill; c.fillRect(x, y, w, h);
  if (edge) { c.strokeStyle = edge; c.lineWidth = 1.5; c.strokeRect(x, y, w, h); }
}
function seam(c, x0, y0, x1, y1, dark, lite, lw) {
  c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = lw + 2;
  c.beginPath(); c.moveTo(x0, y0 + 2); c.lineTo(x1, y1 + 2); c.stroke();
  c.strokeStyle = dark; c.lineWidth = lw; c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.stroke();
  c.strokeStyle = lite; c.lineWidth = 2; c.beginPath(); c.moveTo(x0 - 4, y0 - 5); c.lineTo(x1 - 4, y1 - 5); c.stroke();
}
function drawLeft(c, W, H) {
  c.clearRect(0, 0, W, H);
  seam(c, 0, H * 0.66, W, H * 0.66, '#1b1e24', 'rgba(170,180,192,0.6)', 7);
  seam(c, 0, H * 0.90, W * 0.72, H * 0.90, '#141619', 'rgba(150,160,172,0.45)', 5);
  const ly = H * 0.26, r = W * 0.042;
  [0.14, 0.32, 0.50, 0.68].forEach((f, i) => raisedDisc(c, W * f, ly, r, 3.5, i === 1));
  // telltale windows: dark plates, one bright legend each
  for (let i = 0; i < 5; i++) {
    const x = W * (0.10 + i * 0.11), y = H * 0.44, w = W * 0.055, h = H * 0.075;
    raisedRect(c, x, y, w, h, i % 2 === 1 ? 'rgba(120,214,150,0.9)' : 'rgba(236,186,86,0.9)');
  }
  // vent: recessed, dark on dark with a thin bright lip
  recessRect(c, W * 0.60, H * 0.72, W * 0.34, H * 0.22, '#0a0c0f', 'rgba(120,130,142,0.45)');
  for (let i = 0; i < 5; i++) {
    const y = H * (0.745 + i * 0.040);
    c.fillStyle = 'rgba(0,0,0,0.95)'; c.fillRect(W * 0.62, y - 2, W * 0.30, 4);
    c.fillStyle = 'rgba(168,178,190,0.4)'; c.fillRect(W * 0.62, y + 2, W * 0.30, 2);
  }
  // printed label plates: dark body, bright legend
  for (let i = 0; i < 4; i++) {
    const x = W * (0.06 + i * 0.14), y = H * 0.78, w = W * 0.10, h = H * 0.055;
    raisedRect(c, x, y, w, h, 'rgba(206,216,226,0.85)');
  }
  c.strokeStyle = 'rgba(0,0,0,0.85)'; c.lineWidth = 8;
  c.beginPath(); c.moveTo(W * 0.97 + 2, H * 0.04); c.lineTo(W * 0.97 + 2, H * 0.96); c.stroke();
  c.strokeStyle = 'rgba(150,160,172,0.45)'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(W * 0.97, H * 0.04); c.lineTo(W * 0.97, H * 0.96); c.stroke();
  raisedDisc(c, W * 0.94, H * 0.10, W * 0.016, 3, false);
  raisedDisc(c, W * 0.94, H * 0.86, W * 0.016, 3, false);
  seam(c, W * 0.52, H * 0.02, W * 0.52, H * 0.60, '#15181d', 'rgba(170,180,192,0.55)', 6);
}

function drawRight(c, W, H) {
  c.clearRect(0, 0, W, H);
  // lamp strip: dark plates with one coloured legend each
  const cols = ['rgba(236,186,86,0.9)', 'rgba(236,186,86,0.9)', 'rgba(120,214,150,0.9)', 'rgba(120,214,150,0.9)',
                'rgba(236,186,86,0.9)', 'rgba(170,180,192,0.8)', 'rgba(120,214,150,0.9)', 'rgba(236,186,86,0.9)'];
  cols.forEach((col, i) => {
    const x = W * (0.05 + i * 0.075), y = H * 0.14, w = W * 0.048, h = H * 0.095;
    raisedRect(c, x, y, w, h, col);
  });
  const r = H * 0.075;
  [0.10, 0.26, 0.42, 0.58].forEach((f) => raisedDisc(c, W * f, H * 0.48, r, 3.5, false));
  [0.10, 0.26, 0.42, 0.58].forEach((f) => raisedDisc(c, W * f, H * 0.80, r * 0.85, 3, false));
  // display: recessed dark glass, lit glyphs only
  recessRect(c, W * 0.66, H * 0.40, W * 0.13, H * 0.30, '#0a1410', 'rgba(90,150,115,0.45)');
  c.strokeStyle = 'rgba(150,235,180,0.85)'; c.lineWidth = 4;
  for (let i = 0; i < 3; i++) { const y = H * (0.47 + i * 0.07); c.beginPath(); c.moveTo(W * 0.68, y); c.lineTo(W * (0.72 + 0.05 * (i % 2)), y); c.stroke(); }
  seam(c, W * 0.84, H * 0.04, W * 0.99, H * 0.96, '#171a1f', 'rgba(180,190,202,0.6)', 7);
  seam(c, W * 0.60, H * 0.04, W * 0.74, H * 0.96, '#14171c', 'rgba(160,170,182,0.5)', 6);
  c.strokeStyle = 'rgba(0,0,0,0.85)'; c.lineWidth = 8;
  c.beginPath(); c.moveTo(W * 0.02 + 2, H * 0.04); c.lineTo(W * 0.02 + 2, H * 0.96); c.stroke();
  c.strokeStyle = 'rgba(150,160,172,0.45)'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(W * 0.02, H * 0.04); c.lineTo(W * 0.02, H * 0.96); c.stroke();
  raisedDisc(c, W * 0.055, H * 0.10, W * 0.014, 3, false);
  raisedDisc(c, W * 0.055, H * 0.90, W * 0.014, 3, false);
  raisedDisc(c, W * 0.78, H * 0.52, W * 0.014, 3, false);
}

export function installDashFace({ scene, camera, renderer, isCockpit }) {
  const ray = new THREE.Raycaster();
  const state = { built: false, placed: [], error: null, attempts: 0 };
  const vis = (o) => { let v = o.visible, q = o.parent, n = 0; while (q && n < 10) { if (!q.visible) v = false; q = q.parent; n++; } return v; };

  function canvasTex(spec) {
    const cv = document.createElement('canvas'); cv.width = spec.cw; cv.height = spec.ch;
    spec.draw(cv.getContext('2d'), spec.cw, spec.ch);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  }

  function build() {
    state.attempts++;
    const W = renderer.domElement.width || window.innerWidth;
    const H = renderer.domElement.height || window.innerHeight;
    camera.updateMatrixWorld(true); scene.updateMatrixWorld(true);
    for (const key of Object.keys(RECTS)) {
      const spec = RECTS[key], [x0, y0, x1, y1] = spec.box;
      const cols = spec.cols, rows = spec.rows;
      const pts = [], nrms = [], hits = [];
      let anchor = null;
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const px = x0 + (x1 - x0) * (i / (cols - 1));
        const py = y0 + (y1 - y0) * (j / (rows - 1));
        ray.setFromCamera(new THREE.Vector2((px / W) * 2 - 1, -((py / H) * 2 - 1)), camera);
        const h = ray.intersectObjects(scene.children, true).filter((q) => vis(q.object))[0];
        if (!h || !h.face) { pts.push(null); nrms.push(null); hits.push(null); continue; }
        const n = h.face.normal.clone().applyMatrix3(new THREE.Matrix3().getNormalMatrix(h.object.matrixWorld)).normalize();
        pts.push(h.point.clone()); nrms.push(n); hits.push(h);
        if (!anchor || h.distance < anchor.distance) anchor = h;
      }
      if (!anchor) { state.placed.push({ key, ok: false, reason: 'no hits' }); continue; }
      const parent = anchor.object;
      const inv = new THREE.Matrix4().copy(parent.matrixWorld).invert();
      const pos = new Float32Array(cols * rows * 3), uv = new Float32Array(cols * rows * 2);
      for (let k = 0; k < cols * rows; k++) {
        if (pts[k]) {
          const p = pts[k].clone().addScaledVector(nrms[k], spec.lift).applyMatrix4(inv);
          pos[k * 3] = p.x; pos[k * 3 + 1] = p.y; pos[k * 3 + 2] = p.z;
        }
        uv[k * 2] = (k % cols) / (cols - 1); uv[k * 2 + 1] = 1 - Math.floor(k / cols) / (rows - 1);
      }
      const idx = [];
      for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
        const a = j * cols + i, b = a + 1, c2 = a + cols, d = c2 + 1;
        if (pts[a] && pts[b] && pts[c2] && pts[d]) idx.push(a, c2, b, b, c2, d);
      }
      if (!idx.length) { state.placed.push({ key, ok: false, reason: 'no quads' }); continue; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mat = new THREE.MeshBasicMaterial({ map: canvasTex(spec), transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      mat.polygonOffset = true; mat.polygonOffsetFactor = -2; mat.polygonOffsetUnits = -2;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = 'dashFace_' + key;
      mesh.renderOrder = 5;
      parent.add(mesh);
      const centre = new THREE.Box3().setFromObject(mesh).getCenter(new THREE.Vector3());
      state.placed.push({ key, ok: true, parent: parent.name || '(unnamed)', quads: idx.length / 6, verts: cols * rows,
        centre: [+centre.x.toFixed(3), +centre.y.toFixed(3), +centre.z.toFixed(3)] });
    }
    state.built = true;
    console.log('DASHFACE ' + JSON.stringify(state.placed));
    return state;
  }

  function tick() {
    if (!state.built) {
      if (state.attempts < 3) { try { if (isCockpit()) build(); } catch (e) { state.error = e && e.message; console.warn('dashface: ' + state.error); } }
      requestAnimationFrame(tick);
    }
  }
  requestAnimationFrame(tick);
  const api = { build, state };
  window.__DASHFACE = api;
  return api;
}
