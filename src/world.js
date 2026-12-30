import * as THREE from 'three';
import { trackCentreline, makeTrackQuery } from './track.js';
import { ROAD_W, SHOULDER_W } from './road.js';

// ---------------------------------------------------------------------------
// World: sky, haze, ground, road and roadside scenery.
// Everything here is built to be cheap: procedural textures (no downloads),
// non-uniform terrain grid (detail near the road, coarse far away), instanced
// props and unlit haze-coloured ridges for the horizon.
// ---------------------------------------------------------------------------

export const ROAD_LEN = 2000;

const VERGE = 24;

// The road is described as segments: start, end, width. Today that is one straight
// run, but everything below is generated from this list, so a junction is another
// segment that meets this one at an angle rather than a rewrite.
const ROAD_SEGMENTS = [
  { a: [0, -40], b: [0, ROAD_LEN - 40], width: ROAD_W },
];

// sample a segment list into a centreline with distance-along-road
function roadCentreline(segments, step) {
  const pts = [];
  let dist = 0;
  for (const seg of segments) {
    const dx = seg.b[0] - seg.a[0], dz = seg.b[1] - seg.a[1];
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len, uz = dz / len;
    const n = Math.max(1, Math.round(len / step));
    for (let i = 0; i <= n; i++) {
      if (i === 0 && pts.length) continue;
      const t = i / n;
      pts.push({ x: seg.a[0] + dx * t, z: seg.a[1] + dz * t, ux, uz, dist: dist + len * t, width: seg.width });
    }
    dist += len;
  }
  return pts;
}

// ribbon between two lateral offsets from the centreline (metres, signed)
function roadRibbon(pts, offA, offB, tileU, tileV, y) {
  const pos = new Float32Array(pts.length * 2 * 3);
  const uv = new Float32Array(pts.length * 2 * 2);
  const idx = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const nx = -p.uz, nz = p.ux;          // left normal
    const ax = p.x + nx * offA, az = p.z + nz * offA;
    const bx = p.x + nx * offB, bz = p.z + nz * offB;
    pos[i * 6 + 0] = ax; pos[i * 6 + 1] = y; pos[i * 6 + 2] = az;
    pos[i * 6 + 3] = bx; pos[i * 6 + 4] = y; pos[i * 6 + 5] = bz;
    uv[i * 4 + 0] = 0; uv[i * 4 + 1] = p.dist / tileV;
    uv[i * 4 + 2] = Math.abs(offB - offA) / tileU; uv[i * 4 + 3] = p.dist / tileV;
    if (i < pts.length - 1) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}            // ground stays flat (graded) inside this half-width
const TILE_SAND = 7;         // metres per sand texture repeat
const TILE_ROAD = 13;        // metres per asphalt texture repeat

const HAZE_HEX = 0xdcd6c6;   // one colour for fog and sky horizon, so they meet
const HAZE = new THREE.Color(HAZE_HEX);

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (x, e0, e1) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const hash2 = (x, y) => hash(x * 57.3 + y * 131.7);

// ---------------------------------------------------------------------------
// small geometry helpers
// ---------------------------------------------------------------------------

function mergeGeos(parts) {
  let total = 0;
  const prepared = parts.map(({ geo, matrix }) => {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    total += g.attributes.position.count;
    return g;
  });
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  const uv = new Float32Array(total * 2);
  const hasColor = parts.some(({ geo }) => geo.attributes.color);
  const col = hasColor ? new Float32Array(total * 3) : null;
  let o = 0;
  for (const g of prepared) {
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.normal) nor.set(g.attributes.normal.array, o * 3);
    if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
    if (col && g.attributes.color) col.set(g.attributes.color.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return out;
}

// a thin bar between two points - the workhorse for lattice towers and rails
function bar(a, b, w, h) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.BoxGeometry(w, len, h === undefined ? w : h);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const m = new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1));
  return { geo: g, matrix: m };
}

function box(w, h, d, x, y, z, ry) {
  const g = new THREE.BoxGeometry(w, h, d);
  const m = new THREE.Matrix4();
  if (ry) m.makeRotationY(ry);
  m.setPosition(x, y, z);
  return { geo: g, matrix: m };
}

function cyl(rt, rb, h, seg, x, y, z) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  const m = new THREE.Matrix4().setPosition(x, y, z);
  return { geo: g, matrix: m };
}

// ---------------------------------------------------------------------------
// sky: soft gradient with layered cloud, drawn once into an equirect canvas
// ---------------------------------------------------------------------------

function makeSkyTexture(env) {
  const W = 1024, H = 512;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const horizonY = H * 0.5;

  const g = c.createLinearGradient(0, 0, 0, horizonY);
  g.addColorStop(0.00, '#12325e');
  g.addColorStop(0.34, '#1d4d80');
  g.addColorStop(0.62, '#2f6a9e');
  g.addColorStop(0.80, '#4b82ae');
  g.addColorStop(0.90, '#7ba0b6');
  g.addColorStop(0.96, '#b6bfbd');
  g.addColorStop(1.00, '#ded6c2');
  c.fillStyle = g;
  c.fillRect(0, 0, W, horizonY);

  if (env) {
    const ge = c.createLinearGradient(0, horizonY, 0, H);
    ge.addColorStop(0, '#cdc3ad');
    ge.addColorStop(0.35, '#8d7350');
    ge.addColorStop(1, '#5c4a33');
    c.fillStyle = ge;
    c.fillRect(0, horizonY, W, H - horizonY);
  } else {
    c.fillStyle = '#dcd6c6';
    c.fillRect(0, horizonY, W, H - horizonY);
  }

  // Draw every blob three times, at x-W, x and x+W. The texture wraps at u=0/1, so a blob that
  // reaches the canvas edge is cut there and the sky shows a vertical seam at due east (measured
  // on v49: a lighter band about 50 px wide from the top of the frame down to the horizon).
  const blobAt = (x, y, rx, ry, alpha, rgb) => {
    const rg = c.createRadialGradient(x, y, 0, x, y, 1);
    rg.addColorStop(0, 'rgba(' + rgb + ',' + alpha.toFixed(3) + ')');
    rg.addColorStop(0.5, 'rgba(' + rgb + ',' + (alpha * 0.6).toFixed(3) + ')');
    rg.addColorStop(1, 'rgba(' + rgb + ',0)');
    c.save();
    c.translate(x, y);
    c.scale(rx, ry);
    c.translate(-x, -y);
    c.fillStyle = rg;
    c.beginPath();
    c.arc(x, y, 1, 0, 6.2832);
    c.fill();
    c.restore();
  };
  const blob = (x, y, rx, ry, alpha, rgb) => {
    blobAt(x, y, rx, ry, alpha, rgb);
    if (x - rx * 1.2 < 0) blobAt(x + W, y, rx, ry, alpha, rgb);
    if (x + rx * 1.2 > W) blobAt(x - W, y, rx, ry, alpha, rgb);
  };

  // high thin cloud
  for (let i = 0; i < 40; i++) {
    const x = hash(i * 3.1) * W;
    const y = horizonY * (0.10 + hash(i * 7.7) * 0.42);
    blob(x, y, 90 + hash(i * 5.3) * 210, 18 + hash(i * 11.9) * 36, 0.10 + hash(i * 13.1) * 0.14, '255,253,247');
  }
  // low cloud deck: bright tops, grey-blue bases, denser toward the horizon
  for (let i = 0; i < 95; i++) {
    const x = hash(i * 2.7 + 0.5) * W;
    const yf = 0.34 + hash(i * 9.1) * 0.60;
    const y = horizonY * yf;
    const a = (0.26 + hash(i * 4.4) * 0.30) * Math.min(1, (yf - 0.34) / 0.20);
    const rx = 26 + hash(i * 6.2) * 74;
    const ry = 6 + hash(i * 8.8) * 13;
    blob(x, y - ry * 0.5, rx, ry, a, '255,255,252');
    if (hash(i * 3.3) > 0.4) {
      blob(x + 22, y + ry * 0.8, rx * 0.8, ry * 0.7, a * 0.5, '126,140,158');
    }
  }
  const veil = c.createLinearGradient(0, horizonY * 0.955, 0, horizonY);
  veil.addColorStop(0, 'rgba(226,220,202,0)');
  veil.addColorStop(1, 'rgba(226,220,202,0.7)');
  c.fillStyle = veil;
  c.fillRect(0, horizonY * 0.955, W, horizonY * 0.045);

  const t = new THREE.CanvasTexture(cv);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  return t;
}

// ---------------------------------------------------------------------------
// ground height and colour
// ---------------------------------------------------------------------------

function terrainH(x, z) {
  const ax = Math.abs(x);
  const apron = smoothstep(ax, VERGE, VERGE + 20);      // graded flat beside the road
  const mid = smoothstep(ax, 60, 300);
  const far = smoothstep(ax, 220, 1100);
  const n1 = Math.sin(x * 0.021 + z * 0.011) * Math.cos(z * 0.014 - 0.4);
  const n2 = Math.sin(x * 0.0061 - 0.8) * Math.cos(z * 0.0043 + 1.1);
  const n3 = Math.sin((x + z * 0.6) * 0.043 + 2.2);
  const ridge = Math.pow(Math.abs(Math.sin(x * 0.0024 + z * 0.0013 + 0.7)), 2.2);
  let h = 1.6 * smoothstep(ax, VERGE + 1, VERGE + 26);
  h += apron * (2.4 + 2.6 * n1 + 0.7 * n3);
  h += mid * (5.5 * n2 + 3.4 * Math.sin(x * 0.017 - z * 0.009 + 0.6));
  const near = smoothstep(ax, 26, 95);
  h += near * 2.6 * Math.max(0, Math.sin(z * 0.042 + x * 0.017 + 1.3));
  h += far * (16.0 * n2 + 34.0 * ridge);
  return h;
}

const C_PALE = new THREE.Color(0xf2e2c2);
const C_OCHRE = new THREE.Color(0xd8b487);
const C_GRAVEL = new THREE.Color(0xb9a583);
const C_DARK = new THREE.Color(0x8a7350);

function groundColor(x, z, h, out) {
  // broad tone variation
  const t = 0.5 + 0.5 * Math.sin(x * 0.0072 + 1.1) * Math.cos(z * 0.0051 - 0.7);
  const t2 = 0.5 + 0.5 * Math.sin((x * 0.9 - z * 0.35) * 0.021 + 2.4);
  out.copy(C_PALE).lerp(C_OCHRE, clamp(t * 0.75 + t2 * 0.35, 0, 1));
  // gravel near the graded road corridor
  const ax = Math.abs(x);
  const grav = 1 - smoothstep(ax, 8.5, 26);
  if (grav > 0) out.lerp(C_GRAVEL, grav * 0.6);
  // hollows a touch darker, crests a touch lighter: fakes form without lights
  const shade = clamp(0.5 + h * 0.09, 0, 1);
  out.lerp(C_DARK, (1 - shade) * 0.35);
  const wash = Math.sin(x * 0.011 + z * 0.008) * Math.cos(z * 0.013 - x * 0.006);
  const patch = Math.sin(x * 0.052 + z * 0.031) * Math.sin(z * 0.077 - x * 0.043);
  const fine = Math.sin(x * 0.31 + z * 0.23) * Math.cos(z * 0.27 - x * 0.19);
  if (wash > 0.0) out.lerp(C_PALE, wash * 0.95);        // pale sand drifts
  else out.lerp(C_DARK, -wash * 0.62);                   // darker gravel washes
  if (patch > 0.05) out.lerp(C_PALE, (patch - 0.05) * 0.6);
  if (fine > 0.35) out.lerp(C_DARK, (fine - 0.35) * 0.4);
  if (h > 3) out.lerp(C_PALE, Math.min(0.45, (h - 3) * 0.05));  // high ground reads paler
  out.offsetHSL(0, 0, (shade - 0.5) * 0.06);
  return out;
}

// ---------------------------------------------------------------------------
// road markings (one long strip: edge lines, centre dashes, wheel polish, wear)
// ---------------------------------------------------------------------------

function makeMarkTexture(aniso) {
  const W = 256, H = 1024;                 // 8.4 m wide, 32 m long per tile
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const px = (xm) => ((xm + ROAD_W / 2) / ROAD_W) * W;
  const band = (xm, wm, style) => {
    const w = (wm / ROAD_W) * W;
    c.fillStyle = style;
    c.fillRect(px(xm) - w / 2, 0, w, H);
  };
  // darker polished bands where the wheels run
  for (const x of [-3.0, -1.2, 1.2, 3.0]) band(x, 0.62, 'rgba(0,0,0,0.15)');
  // a slightly lighter strip down the middle of each lane (worn aggregate)
  for (const x of [-2.1, 2.1]) band(x, 1.1, 'rgba(255,255,255,0.05)');

  const paint = (xm, wm, y0, y1, alpha) => {
    const w = Math.max(2, (wm / ROAD_W) * W);
    c.fillStyle = 'rgba(236,232,220,' + alpha + ')';
    c.fillRect(px(xm) - w / 2, y0, w, y1 - y0);
  };
  const mToPx = H / 32;
  paint(-(ROAD_W / 2 - 0.34), 0.16, 0, H, 0.95);
  paint(ROAD_W / 2 - 0.34, 0.16, 0, H, 0.95);
  for (const st of [0, 12, 24]) paint(0, 0.16, st * mToPx, (st + 3.4) * mToPx, 0.9);

  // tar seams and patches
  c.fillStyle = 'rgba(24,22,20,0.22)';
  c.fillRect(0, 4 * mToPx, W, 2);
  c.fillRect(0, 19 * mToPx, W, 2);
  c.fillStyle = 'rgba(30,28,26,0.16)';
  for (let i = 0; i < 6; i++) {
    c.fillRect(hash(i * 3.7) * W, hash(i * 5.1) * H, 30 + hash(i * 7.3) * 90, 10 + hash(i * 9.7) * 30);
  }

  // wear: nibble the paint so the lines look laid down, not drawn
  c.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 6000; i++) {
    c.globalAlpha = Math.random() * 0.5;
    c.beginPath();
    c.arc(Math.random() * W, Math.random() * H, Math.random() * 1.6 + 0.2, 0, 6.283);
    c.fill();
  }
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.repeat.set(1, (ROAD_LEN + 120) / 32);
  return t;
}

// a dry grass tuft, three crossed cards, alpha tested
function makeTuftTexture() {
  const S = 128;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const c = cv.getContext('2d');
  c.clearRect(0, 0, S, S);
  c.lineCap = 'round';
  for (let i = 0; i < 46; i++) {
    const x0 = S * 0.5 + (Math.random() - 0.5) * S * 0.22;
    const y0 = S * 0.98;
    const bend = (Math.random() - 0.5) * S * 0.55;
    const len = S * (0.35 + Math.random() * 0.55);
    const g = Math.random();
    c.strokeStyle = g > 0.55
      ? 'rgba(' + (150 + Math.random() * 40 | 0) + ',' + (132 + Math.random() * 30 | 0) + ',' + (78 + Math.random() * 26 | 0) + ',0.95)'
      : 'rgba(' + (104 + Math.random() * 26 | 0) + ',' + (96 + Math.random() * 22 | 0) + ',' + (58 + Math.random() * 18 | 0) + ',0.9)';
    c.lineWidth = 1 + Math.random() * 2.2;
    c.beginPath();
    c.moveTo(x0, y0);
    c.quadraticCurveTo(x0 + bend * 0.4, y0 - len * 0.6, x0 + bend, y0 - len);
    c.stroke();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// ---------------------------------------------------------------------------
// main
// ---------------------------------------------------------------------------

export async function buildWorld(scene, renderer, onProgress) {
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  const loader = new THREE.TextureLoader();
  const group = new THREE.Group();
  const killPropShadows = (g) => g.traverse((o) => { if (o.isInstancedMesh) o.castShadow = false; });
  scene.add(group);
  const step = () => { if (onProgress) onProgress(); };

  // A texture that never fires load or error hangs the whole boot on a promise that can
  // never settle (measured: the bar sat at 11 percent, one step of nine, forever). The
  // deadline was then a FIXED 8 s clock per attempt, and a fixed clock cannot tell a slow
  // pipe from a dead one: on a cold phone load it fired while the bytes were still arriving
  // and the whole boot failed on 'texture timed out' with the bar at 11 percent - two cold
  // failures in three attempts across two builds, on two different textures. The model path
  // got a progress-aware watchdog and it worked; this is the same treatment. The bytes are
  // fetched here rather than through the loader because three's ImageLoader reports no
  // progress at all, so a fixed clock was the only thing it could do.
  const STALL_MS = 8000;    // SILENCE, not elapsed time: every chunk resets it
  const TEX_CAP_MS = 45000; // a trickle that never stops still has to end somewhere
  const fetchBytes = (url) => new Promise((resolve, reject) => {
    const t0 = Date.now();
    let settled = false, timer = null;
    const stop = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); fn(v); };
    const arm = () => {
      clearTimeout(timer);
      const cap = Math.max(0, TEX_CAP_MS - (Date.now() - t0));
      timer = setTimeout(() => stop(reject, new Error('no bytes for ' + (STALL_MS / 1000) + ' s')), Math.min(STALL_MS, cap));
    };
    arm();
    fetch(url, { cache: 'default' }).then((res) => {
      if (!res.ok) { stop(reject, new Error('HTTP ' + res.status)); return; }
      const type = res.headers.get('content-type') || 'image/webp';
      const reader = res.body.getReader();
      const chunks = [];
      const pump = () => reader.read().then(({ done, value }) => {
        if (settled) return;
        if (done) { stop(resolve, new Blob(chunks, { type })); return; }
        chunks.push(value);
        // the boot watchdog has to hear this or a slow texture looks exactly like a hang
        if (typeof window !== 'undefined' && window.__noteProgress) window.__noteProgress();
        arm();
        pump();
      }).catch((e) => stop(reject, e));
      pump();
    }).catch((e) => stop(reject, e));
  });

  const load = (url, srgb) => new Promise((resolve, reject) => {
    if (typeof window !== 'undefined') window.__BOOT = Object.assign(window.__BOOT || {}, { tex: url });
    let settled = false;
    const finish = (fn, v) => { if (settled) return; settled = true; fn(v); };
    const attempt = (n) => {
      fetchBytes(url).then((blob) => {
        // the decode stays on the Image path the rest of this build expects: a blob URL into
        // the same TextureLoader keeps wrap, colour space and flip exactly as they were
        const objUrl = URL.createObjectURL(blob);
        loader.load(objUrl, (t) => {
          URL.revokeObjectURL(objUrl);
          t.wrapS = t.wrapT = THREE.RepeatWrapping;
          t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
          t.anisotropy = aniso;
          finish(resolve, t);
        }, undefined, (err) => {
          URL.revokeObjectURL(objUrl);
          if (n === 0) { attempt(1); return; }
          finish(reject, err || new Error('texture decode failed: ' + url));
        });
      }).catch((err) => {
        if (n === 0) { attempt(1); return; }
        finish(reject, new Error('texture timed out: ' + url + ' (' + (err && err.message) + ')'));
      });
    };
    attempt(0);
  });

  // A ground texture that fails is a cosmetic loss, not a reason to hand the player an error
  // screen: the boot used to reject on the first texture timeout and land on 'failed' before
  // the truck had even started loading. Fail soft with a flat colour and record which one.
  const softLoad = (url, srgb) => load(url, srgb).catch((err) => {
    if (typeof window !== 'undefined') {
      window.__BOOT = window.__BOOT || {};
      window.__BOOT.texFailed = (window.__BOOT.texFailed || []).concat(url);
    }
    console.warn(err && err.message);
    const cv = document.createElement('canvas');
    cv.width = cv.height = 8;
    const cx = cv.getContext('2d');
    cx.fillStyle = srgb ? '#b9a37e' : '#808080';
    cx.fillRect(0, 0, 8, 8);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = aniso;
    return t;
  });

  const retone = (tex, sat, bright, tint) => {
    const w = tex.image.width || 1024, h = tex.image.height || 1024;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const cx = cv.getContext('2d');
    cx.drawImage(tex.image, 0, 0, w, h);
    // 'saturation' blend with a grey source drops all colour, keeping detail
    cx.globalCompositeOperation = 'saturation';
    cx.fillStyle = '#808080';
    cx.fillRect(0, 0, w, h);
    cx.globalCompositeOperation = 'multiply';
    cx.fillStyle = tint || '#ffffff';
    cx.fillRect(0, 0, w, h);
    // the source photos are dark: lift them so the ground reads as sunlit sand
    cx.globalCompositeOperation = 'lighter';
    cx.globalAlpha = 0.34;
    cx.fillStyle = '#8d8270';
    cx.fillRect(0, 0, w, h);
    cx.globalAlpha = 1;
    cx.globalCompositeOperation = 'source-over';
    const out = new THREE.CanvasTexture(cv);
    out.wrapS = out.wrapT = THREE.RepeatWrapping;
    out.colorSpace = tex.colorSpace;
    out.anisotropy = tex.anisotropy;
    return out;
  };

  const [aspD, aspN, aspA, sandD0, sandN, sandR] = await Promise.all([
    softLoad('./assets/asp_d.webp', true), softLoad('./assets/asp_n.webp', false), softLoad('./assets/asp_a.webp', false),
    softLoad('./assets/sand_d.webp', true), softLoad('./assets/sand_n.webp', false), softLoad('./assets/sand_r.webp', false),
  ]);
  const sandD = retone(sandD0, 1, 1, '#efe4cd');
  // break the asphalt repeat: lay rotated, scaled copies of the photo into one larger sheet
  const compositeSheet = (tex, size, copies, seed) => {
    const cv = document.createElement('canvas');
    cv.width = size; cv.height = size;
    const cx = cv.getContext('2d');
    cx.drawImage(tex.image, 0, 0, size, size);
    for (let i = 0; i < copies; i++) {
      const w = size * (0.4 + hash(seed + i * 3.1) * 0.8);
      const h = size * (0.4 + hash(seed + i * 5.7) * 0.8);
      const ox = hash(seed + i * 9.1) * size, oy = hash(seed + i * 11.3) * size;
      cx.save();
      cx.globalAlpha = 0.22 + hash(seed + i * 7.3) * 0.26;
      cx.translate(ox, oy);
      cx.rotate(hash(seed + i * 13.7) * 6.283);
      for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) cx.drawImage(tex.image, dx - w / 2, dy - h / 2, w, h);
      cx.restore();
    }
    for (let i = 0; i < 22; i++) {
      const x = hash(seed + i * 17.3) * size, y = hash(seed + i * 19.1) * size;
      const r = size * (0.08 + hash(seed + i * 21.7) * 0.22);
      const g = cx.createRadialGradient(x, y, 0, x, y, r);
      const dark = hash(seed + i * 23.9) > 0.5;
      g.addColorStop(0, dark ? 'rgba(38,36,34,0.20)' : 'rgba(226,222,214,0.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      cx.fillStyle = g;
      cx.beginPath(); cx.arc(x, y, r, 0, 6.283); cx.fill();
    }
    const out = new THREE.CanvasTexture(cv);
    out.wrapS = out.wrapT = THREE.RepeatWrapping;
    out.colorSpace = tex.colorSpace;
    out.anisotropy = tex.anisotropy;
    return out;
  };
  const aspSheet = compositeSheet(aspD, 1024, 6, 3.7);
  const aspRough = compositeSheet(aspA, 512, 4, 8.3);
  const aspD2 = retone(aspSheet, 1, 1, '#eae5da');
  step(); step(); step(); step(); step(); step(); step();

  // ---- sky, sun, haze -----------------------------------------------------
  const skyTex = makeSkyTexture(false);
  const envTex = makeSkyTexture(true);
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  scene.environment = pmrem.fromEquirectangular(envTex).texture;
  scene.environmentIntensity = 0.85;

  const el = 0.46, targetTheta = -0.62;
  const sunDir = new THREE.Vector3(Math.cos(el) * Math.cos(targetTheta), Math.sin(el), Math.cos(el) * Math.sin(targetTheta)).normalize();

  scene.fog = new THREE.FogExp2(HAZE_HEX, 0.00045);

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      skyMap: { value: skyTex },
      hazeCol: { value: new THREE.Color(HAZE_HEX) },
      sunDir: { value: sunDir },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform sampler2D skyMap;
      uniform vec3 hazeCol;
      uniform vec3 sunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float u = atan(d.z, d.x) * 0.15915494 + 0.5;
        float v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5;
        vec3 col = texture2D(skyMap, vec2(u, v)).rgb;
        // pull everything below the horizon line to the haze colour so the
        // fogged ground and the sky meet without a seam
        float t = smoothstep(0.505, 0.472, v);
        col = mix(col, hazeCol, t);
        float sd = max(dot(d, sunDir), 0.0);
        col += vec3(1.0, 0.90, 0.72) * pow(sd, 260.0) * 2.4;   // soft disc
        col += vec3(1.0, 0.84, 0.58) * pow(sd, 34.0) * 0.42;    // halo
        col += vec3(1.0, 0.76, 0.46) * pow(sd, 5.0) * 0.20;     // wide warm wash
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const skyDome = new THREE.Mesh(new THREE.SphereGeometry(3000, 40, 20), skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -1;
  scene.add(skyDome);

  const sun = new THREE.DirectionalLight(0xffd9a4, 3.5);
  sun.position.copy(sunDir).multiplyScalar(140);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera;
  sc.left = -95; sc.right = 95; sc.top = 95; sc.bottom = -95; sc.near = 10; sc.far = 520;
  sun.shadow.bias = -0.0009;
  sun.shadow.normalBias = 1.4;
  sun.shadow.radius = 2;
  scene.add(sun);
  scene.add(sun.target);

  // a little cool fill from the sky side so shadows are not black
  const hemi = new THREE.HemisphereLight(0x9dc0e4, 0xb08a5c, 0.55);
  scene.add(hemi);
  step();

  // ---- ground: non-uniform grid, dense along the road ---------------------
  const ground = (() => {
    const xs = [0];
    const fill = (from, to, s) => { for (let x = from + s; x <= to + 1e-6; x += s) xs.push(x); };
    fill(0, 30, 10);
    fill(30, 70, 4);
    fill(70, 130, 8);
    fill(130, 260, 16);
    fill(260, 600, 40);
    fill(600, 1300, 140);
    fill(1300, 2600, 240);
    const cols = [];
    for (let i = xs.length - 1; i >= 1; i--) cols.push(-xs[i]);
    for (let i = 0; i < xs.length; i++) cols.push(xs[i]);

    const zs = [];
    for (let z = -320; z < 620; z += 10) zs.push(z);
    for (let z = 620; z < 1400; z += 25) zs.push(z);
    for (let z = 1400; z <= 3000; z += 60) zs.push(z);

    const NC = cols.length, NR = zs.length;
    const pos = new Float32Array(NC * NR * 3);
    const col = new Float32Array(NC * NR * 3);
    const uv = new Float32Array(NC * NR * 2);
    const c = new THREE.Color();
    let p = 0, q = 0, r = 0;
    for (let j = 0; j < NR; j++) {
      const z = zs[j];
      for (let i = 0; i < NC; i++) {
        const x = cols[i];
        const h = terrainH(x, z);
        pos[p] = x; pos[p + 1] = h; pos[p + 2] = z;
        groundColor(x, z, h, c);
        col[p] = c.r; col[p + 1] = c.g; col[p + 2] = c.b;
        uv[q] = x / TILE_SAND; uv[q + 1] = z / TILE_SAND;
        p += 3; q += 2;
      }
    }
    const idx = [];
    for (let j = 0; j < NR - 1; j++) {
      for (let i = 0; i < NC - 1; i++) {
        const a = j * NC + i, b = a + 1, d = a + NC, e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      map: sandD, normalMap: sandN,
      vertexColors: true, roughness: 1, metalness: 0, envMapIntensity: 0.18,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  })();
  step();

  // ---- far ridges: unlit, haze-faded silhouettes that break the horizon ----
  const ridgeMats = [];
  {
    const parts = [];
    const makeRidge = (radius, amp, baseY, seed, tint) => {
      const N = 220;
      const pos = new Float32Array(N * 2 * 3);
      const col = new Float32Array(N * 2 * 3);
      const idx = [];
      const cTop = new THREE.Color(tint);
      const cBot = new THREE.Color(tint).lerp(new THREE.Color(HAZE_HEX), 0.55);
      const vnoise = (t, sd) => {
        const i0 = Math.floor(t), f = t - i0;
        const a0 = hash2(i0, sd), b0 = hash2(i0 + 1, sd);
        const u = f * f * (3 - 2 * f);
        return a0 + (b0 - a0) * u;
      };
      const fbm = (t, sd) => 0.58 * vnoise(t, sd) + 0.28 * vnoise(t * 2.17, sd + 1.7) + 0.14 * vnoise(t * 4.41, sd + 3.1);
      const hArr = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const a = (i / N) * Math.PI * 2;
        const x = Math.cos(a) * radius;
        const z = Math.sin(a) * radius + ROAD_LEN * 0.5;
        // three scales of noise, with long flat stretches between the peaks
        const big = fbm(a * 1.35 + seed, seed);
        const med = fbm(a * 3.9 + seed * 2.3, seed + 5.9);
        const fine = fbm(a * 9.7 + seed * 4.1, seed + 11.3);
        let prof = Math.max(0, big - 0.34) * 1.9 + med * 0.22 + fine * 0.04;
        if (big < 0.30) prof *= 0.12;                       // flat sections
        prof *= 0.85 + 0.3 * hash2(i * 7, seed);
        hArr[i] = baseY + amp * Math.max(0.05, Math.min(1.1, prof));
        pos[i * 6 + 0] = x; pos[i * 6 + 1] = -60; pos[i * 6 + 2] = z;
        pos[i * 6 + 3] = x; pos[i * 6 + 4] = hArr[i]; pos[i * 6 + 5] = z;
        col[i * 6 + 0] = cBot.r; col[i * 6 + 1] = cBot.g; col[i * 6 + 2] = cBot.b;
        col[i * 6 + 3] = cTop.r; col[i * 6 + 4] = cTop.g; col[i * 6 + 5] = cTop.b;
        const j = (i + 1) % N;
        idx.push(i * 2, i * 2 + 1, j * 2, j * 2, i * 2 + 1, j * 2 + 1);
      }
      for (let pass = 0; pass < 3; pass++) {
        const cp = hArr.slice();
        for (let i = 0; i < N; i++) {
          const a0 = cp[(i - 1 + N) % N], b0 = cp[i], c0 = cp[(i + 1) % N];
          hArr[i] = (a0 + 2 * b0 + c0) * 0.25;
        }
      }
      for (let i = 0; i < N; i++) pos[i * 6 + 4] = hArr[i];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setIndex(idx);
      parts.push(geo);
    };
    // three layers: near, mid, far - each fainter than the last
    makeRidge(1500, 190, 8, 1.7, 0x8f7f66);
    makeRidge(2200, 280, 12, 4.3, 0xa8a08c);
    makeRidge(3000, 360, 16, 8.1, 0xc2c3b8);
    const merged = mergeGeos(parts.map((geo) => ({ geo, matrix: null })));
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: true });
    ridgeMats.push(mat);
    const m = new THREE.Mesh(merged, mat);
    m.frustumCulled = false;
    group.add(m);
  }
  step();

  // ---- road, shoulders, markings -----------------------------------------
  // ?track=1 swaps the straight desert road for the 8 km test track: same asphalt,
  // same width, no scenery of its own. Everything below reads `centre`, so the ribbon,
  // the verges and the markings all follow the new line.
  const roadLen = (typeof window !== 'undefined' && window.__TRACK) ? 8120 : ROAD_LEN + 120;
  const centre = (typeof window !== 'undefined' && window.__TRACK)
    ? trackCentreline(10)
    : roadCentreline(ROAD_SEGMENTS, 10);
  // On the straight road the offroad test is |x| > the verge. On the track that is
  // meaningless: after the first 90 degree corner the truck is driving at x = 120 m and
  // would be on sand for the rest of the lap. The track therefore hands the truck a
  // distance-to-centre-line function and the physics asks that instead.
  const centreQuery = (typeof window !== 'undefined' && window.__TRACK) ? makeTrackQuery(10) : null;
  const roadWidth = ROAD_SEGMENTS[0].width;
  for (const t of [aspD2, aspRough]) t.repeat.set(1, 1);
  aspN.repeat.set(1, 1);

  const roadMat = new THREE.MeshStandardMaterial({
    map: aspD2, normalMap: aspN, roughnessMap: aspRough,
    roughness: 0.88, metalness: 0.0, envMapIntensity: 0.12, color: 0xd6d3ce,
    vertexColors: true,
  });
  roadMat.normalScale.set(0.55, 0.55);
  const roadGeo = roadRibbon(centre, -roadWidth / 2, roadWidth / 2, TILE_ROAD, TILE_ROAD, 0.02);
  {
    const pos = roadGeo.attributes.position;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const v = 1 + 0.13 * Math.sin(z * 0.021 + x * 0.11) * Math.cos(z * 0.007 - 0.6)
                  + 0.05 * Math.sin(z * 0.13 + x * 0.9);
      col[i * 3] = v; col[i * 3 + 1] = v; col[i * 3 + 2] = v;
    }
    roadGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  }
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = true;
  group.add(road);

  // gravel verge, a touch darker and rougher than the sand, with a worn edge
  const vergeMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: sandD, normalMap: sandN, roughnessMap: sandR,
    roughness: 1, metalness: 0, color: 0xffffff, envMapIntensity: 0.15,
  });
  {
    const vw = SHOULDER_W * 1.7;
    const strips = [];
    for (const s of [-1, 1]) {
      const inner = s * (roadWidth / 2), outer = s * (roadWidth / 2 + vw);
      strips.push({ geo: roadRibbon(centre, inner, outer, 7, 7, 0.014), matrix: null });
    }
    const vg = mergeGeos(strips);
    {
      const pos = vg.attributes.position;
      const col = new Float32Array(pos.count * 3);
      // gravel shoulder: a mid tone at the asphalt, sand at the outer edge, with the
      // boundary ragged in COLOUR (two noise terms) and per-vertex tone inside the band
      const cIn = new THREE.Color(0xb5a184), cMid = new THREE.Color(0xcbb99a), cSand = new THREE.Color(0xdccaa6), cTmp = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const xx = pos.getX(i), zz = pos.getZ(i);
        const d = Math.abs(xx);
        const w = SHOULDER_W * 1.7;
        const tt = Math.min(1, Math.max(0, (d - ROAD_W / 2) / w));
        const rag = Math.sin(zz * 0.9) * 0.35 + Math.sin(zz * 2.7 + 1.3) * 0.2;
        if (tt > 0.72) {
          pos.setX(i, Math.sign(xx) * (d + rag * w * 0.22));
        }
        cTmp.copy(cIn).lerp(cMid, Math.min(1, tt / 0.5));
        // ragged colour boundary: the gravel does not stop on a line
        const edge = (tt - (0.52 + rag * 0.18)) / 0.3;
        if (edge > 0) cTmp.lerp(cSand, Math.min(1, edge));
        // tone noise inside the band so it is not one flat colour
        const n1 = Math.sin(xx * 2.9 + zz * 2.1) * Math.cos(zz * 1.7 - xx * 1.3);
        const n2 = Math.sin(zz * 0.41 + xx * 0.27) * Math.cos(zz * 0.13);
        cTmp.multiplyScalar(1 + n1 * 0.07 + n2 * 0.09);
        col[i * 3] = cTmp.r; col[i * 3 + 1] = cTmp.g; col[i * 3 + 2] = cTmp.b;
      }
      vg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    }
    const verge = new THREE.Mesh(vg, vergeMat);
    verge.receiveShadow = true;
    group.add(verge);
  }

  const markTex = makeMarkTexture(aniso);
  markTex.repeat.set(1, 1);
  const marks = new THREE.Mesh(
    roadRibbon(centre, -roadWidth / 2, roadWidth / 2, roadWidth, 32, 0.028),
    new THREE.MeshStandardMaterial({
      map: markTex, transparent: true, roughness: 0.8, metalness: 0,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    })
  );
  marks.renderOrder = 1;
  group.add(marks);
  step();

  // ---- scrub, tufts, rocks ------------------------------------------------
  const contactSpots = [];
  const m4 = new THREE.Matrix4();
  const q4 = new THREE.Quaternion();
  const v3 = new THREE.Vector3();
  const s3 = new THREE.Vector3();

  {
    // low bushes
    const bushGeo = new THREE.IcosahedronGeometry(0.62, 0);
    bushGeo.scale(1, 0.62, 1);
    const bushMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, flatShading: true, vertexColors: false });
    const N = 220;
    const bushes = new THREE.InstancedMesh(bushGeo, bushMat, N);
    bushes.receiveShadow = true;
    const tint = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const side = hash(i * 2.3) > 0.5 ? 1 : -1;
      const x = side * (ROAD_W / 2 + SHOULDER_W + 1.0 + Math.pow(hash(i * 5.9), 1.6) * 90);
      const z = -60 + hash(i * 3.7) * (ROAD_LEN + 140);
      const s = 0.45 + Math.pow(hash(i * 7.1), 1.4) * 1.5;
      v3.set(x, terrainH(x, z) + s * 0.16, z);
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(i * 13.7) * 6.283);
      s3.set(s, s * (0.55 + hash(i * 11.3) * 0.6), s);
      m4.compose(v3, q4, s3);
      bushes.setMatrixAt(i, m4);
      contactSpots.push({ x, z, r: s * 1.15 });
      tint.setHSL(0.13 + hash(i * 17.3) * 0.05, 0.20 + hash(i * 19.1) * 0.16, 0.24 + hash(i * 23.7) * 0.12);
      bushes.setColorAt(i, tint);
    }
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    group.add(bushes);
  }

  {
    // dry grass tufts on crossed cards, close to the road where they read
    const tuftTex = makeTuftTexture();
    const cards = [];
    for (let k = 0; k < 2; k++) {
      const g = new THREE.PlaneGeometry(1, 1);
      const mm = new THREE.Matrix4().makeRotationY((k / 2) * Math.PI);
      mm.setPosition(0, 0.5, 0);
      cards.push({ geo: g, matrix: mm });
    }
    const tuftGeo = mergeGeos(cards);
    const tuftMat = new THREE.MeshStandardMaterial({
      map: tuftTex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide,
      roughness: 1, metalness: 0, depthWrite: true,
    });
    const N = 320;
    const tufts = new THREE.InstancedMesh(tuftGeo, tuftMat, N);
    const tint = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const c = i % 70;                                  // 70 clumps, ~13 tufts each
      const side = hash(c * 1.7 + 3.1) > 0.5 ? 1 : -1;
      const cx = side * (ROAD_W / 2 + SHOULDER_W + 0.8 + Math.pow(hash(c * 4.9), 1.25) * 40);
      const cz = -40 + Math.pow(hash(c * 6.1), 1.6) * 700;
      const x = cx + (hash(i * 3.7) - 0.5) * 7.5;
      const z = cz + (hash(i * 5.9) - 0.5) * 7.5;
      const s = 0.35 + Math.pow(hash(i * 8.3), 1.5) * 1.1;
      v3.set(x, terrainH(x, z), z);
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), hash(i * 12.1) * 6.283);
      s3.set(s * (0.8 + hash(i * 14.3) * 0.6), s, s);
      m4.compose(v3, q4, s3);
      tufts.setMatrixAt(i, m4);
      tint.setHSL(0.13, 0.10 + hash(i * 21.1) * 0.12, 0.42 + hash(i * 27.7) * 0.16);
      tufts.setColorAt(i, tint);
    }
    tufts.instanceMatrix.needsUpdate = true;
    if (tufts.instanceColor) tufts.instanceColor.needsUpdate = true;
    group.add(tufts);
  }

  {
    // small stones along the verge
    const pebbleGeo = new THREE.IcosahedronGeometry(0.34, 0);
    const pebbleMat = new THREE.MeshStandardMaterial({ color: 0x7d6d52, roughness: 1, metalness: 0, flatShading: true });
    const N = 180;
    const pebbles = new THREE.InstancedMesh(pebbleGeo, pebbleMat, N);
    const tint = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const side = hash(i * 2.9) > 0.5 ? 1 : -1;
      const x = side * (ROAD_W / 2 + 0.15 + Math.pow(hash(i * 5.1), 2.6) * 22);
      const z = -60 + Math.pow(hash(i * 7.7), 1.8) * 520;
      const s = 0.22 + Math.pow(hash(i * 9.3), 2.2) * 1.5;
      v3.set(x, terrainH(x, z) + s * 0.10, z);
      q4.setFromEuler(new THREE.Euler(hash(i * 11.1) * 0.7, hash(i * 13.9) * 6.283, hash(i * 15.7) * 0.7));
      s3.set(s, s * 0.75, s);
      m4.compose(v3, q4, s3);
      pebbles.setMatrixAt(i, m4);
      tint.setHSL(0.09 + hash(i * 31.3) * 0.04, 0.12 + hash(i * 33.1) * 0.1, 0.24 + hash(i * 37.7) * 0.16);
      pebbles.setColorAt(i, tint);
    }
    pebbles.instanceMatrix.needsUpdate = true;
    if (pebbles.instanceColor) pebbles.instanceColor.needsUpdate = true;
    group.add(pebbles);
  }

  {
    // boulder outcrops further out - the rock the desert is made of
    const rockGeo = new THREE.IcosahedronGeometry(1, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a795c, roughness: 0.98, metalness: 0, flatShading: true });
    const N = 140;
    const rocks = new THREE.InstancedMesh(rockGeo, rockMat, N);
    rocks.castShadow = true;
    rocks.receiveShadow = true;
    const tint = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const side = hash(i * 3.3 + 0.7) > 0.5 ? 1 : -1;
      const x = side * (13 + Math.pow(hash(i * 5.7), 2.4) * 260);
      const z = -100 + hash(i * 8.1) * (ROAD_LEN + 220);
      const s = 0.45 + Math.pow(hash(i * 9.9), 3.0) * 2.2;
      v3.set(x, terrainH(x, z) - s * 0.34, z);
      q4.setFromEuler(new THREE.Euler(hash(i * 12.7) * 0.6, hash(i * 14.1) * 6.283, hash(i * 16.3) * 0.6));
      s3.set(s * (0.8 + hash(i * 18.1) * 0.5), s * (0.5 + hash(i * 20.3) * 0.5), s * (0.8 + hash(i * 22.9) * 0.5));
      m4.compose(v3, q4, s3);
      rocks.setMatrixAt(i, m4);
      contactSpots.push({ x, z, r: s * 1.35 });
      tint.setHSL(0.085 + hash(i * 41.3) * 0.03, 0.16 + hash(i * 43.1) * 0.09, 0.15 + hash(i * 47.9) * 0.09);
      rocks.setColorAt(i, tint);
    }
    rocks.instanceMatrix.needsUpdate = true;
    if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
    group.add(rocks);
  }
  step();

  // ---- delineator posts: white post + red reflector, every 50 m -----------
  {
    const postGeo = new THREE.BoxGeometry(0.11, 0.95, 0.11);
    postGeo.translate(0, 0.475, 0);
    const postMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.75 });
    const reflGeo = new THREE.BoxGeometry(0.13, 0.15, 0.13);
    reflGeo.translate(0, 0.86, 0);
    const reflMat = new THREE.MeshStandardMaterial({ color: 0xc0331f, roughness: 0.45, emissive: 0x3a0a04 });
    const n = (Math.floor(ROAD_LEN / 50) + 1) * 2;
    const posts = new THREE.InstancedMesh(postGeo, postMat, n);
    const refl = new THREE.InstancedMesh(reflGeo, reflMat, n);
    posts.castShadow = true;
    let i = 0;
    let dz = 0;
    for (let k = 0; k <= Math.floor(ROAD_LEN / 50); k++) {
      for (const s of [-1, 1]) {
        const z = dz + (hash(k * 5.7 + (s > 0 ? 1.3 : 7.1)) - 0.5) * 16;
        m4.makeTranslation(s * (ROAD_W / 2 + 1.5), 0, z);
        posts.setMatrixAt(i, m4);
        refl.setMatrixAt(i, m4);
        i++;
      }
      dz += 46 + hash(k * 9.3) * 16;
    }
    posts.instanceMatrix.needsUpdate = true;
    refl.instanceMatrix.needsUpdate = true;
    group.add(posts, refl);
  }

  // ---- guardrail runs: W-beam on posts ------------------------------------
  // the runs are exported so the truck can collide with them: four barriers, not
  // one per post and not one per rock.
  const barriers = [];
  {
    const railGeo = new THREE.BoxGeometry(0.07, 0.34, 8.1);
    railGeo.translate(0, 0.68, 0);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xbcc0c0, roughness: 0.42, metalness: 0.72 });
    const postGeo = new THREE.BoxGeometry(0.1, 0.85, 0.14);
    postGeo.translate(0, 0.42, 0);
    const gpMat = new THREE.MeshStandardMaterial({ color: 0x8f9496, roughness: 0.65, metalness: 0.5 });

    const runs = [
      { side: 1, from: 40, to: 980 },
      { side: 1, from: 1060, to: 1960 },
      { side: -1, from: 60, to: 860 },
      { side: -1, from: 940, to: 1900 },
    ];
    for (const r of runs) {
      barriers.push({ x: r.side * (ROAD_W / 2 + 1.15), from: r.from, to: r.to, side: r.side });
    }
    let total = 0;
    for (const r of runs) total += Math.floor((r.to - r.from) / 8) + 1;
    const rails = new THREE.InstancedMesh(railGeo, railMat, total);
    const gposts = new THREE.InstancedMesh(postGeo, gpMat, total);
    rails.receiveShadow = true;
    let i = 0;
    for (const r of runs) {
      const x = r.side * (ROAD_W / 2 + 1.15);
      for (let z = r.from; z <= r.to; z += 8) {
        const yj = -0.1 + hash(z * 0.37) * 0.06;
        m4.makeTranslation(x, 0, z);
        rails.setMatrixAt(i, m4);
        m4.makeTranslation(x, yj, z);
        gposts.setMatrixAt(i, m4);
        i++;
      }
    }
    rails.count = i; gposts.count = i;
    rails.instanceMatrix.needsUpdate = true;
    gposts.instanceMatrix.needsUpdate = true;
    group.add(rails, gposts);
  }

  // ---- guardrail on the track's curves ------------------------------------
  // The straight road's runs are four axis-aligned barriers, which the collision code could
  // treat as "x constant between two z values". A curved track cannot be expressed that way,
  // so on ?track=1 the rail is a chain of short segments, each carrying its own outward
  // normal, and the physics pushes along that normal instead of along x.
  if (typeof window !== 'undefined' && window.__TRACK) {
    const railGeo = new THREE.BoxGeometry(0.07, 0.34, 10.4);
    railGeo.translate(0, 0.68, 0);
    const railMat = new THREE.MeshStandardMaterial({ color: 0xbcc0c0, roughness: 0.42, metalness: 0.72 });
    const postGeo = new THREE.BoxGeometry(0.1, 0.85, 0.14);
    postGeo.translate(0, 0.42, 0);
    const gpMat = new THREE.MeshStandardMaterial({ color: 0x8f9496, roughness: 0.65, metalness: 0.5 });
    const STEP = 10;                                   // metres per rail segment
    const off = ROAD_W / 2 + 1.15;                     // the same offset as the desert road
    const segs = [];
    for (let i = 0; i + 1 < centre.length; i++) {
      const a = centre[i], b = centre[i + 1];
      if (b.dist - a.dist > STEP * 1.6) continue;      // the gap between elements
      // left of the centre line is (uz, -ux); the right edge is the mirror of it
      for (const side of [1, -1]) {
        const ax = a.x + side * a.uz * off, az = a.z - side * a.ux * off;
        const bx = b.x + side * b.uz * off, bz = b.z - side * b.ux * off;
        const ex = bx - ax, ez = bz - az;
        const L = Math.hypot(ex, ez) || 1;
        segs.push({ ax, az, bx, bz, nx: side * (ez / L), nz: side * (-ex / L),
                    mx: (ax + bx) / 2, mz: (az + bz) / 2, side });
      }
    }
    barriers.push(...segs);
    const total = segs.length;
    const rails = new THREE.InstancedMesh(railGeo, railMat, total);
    const gposts = new THREE.InstancedMesh(postGeo, gpMat, total);
    rails.receiveShadow = true;
    const m4t = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const sc1 = new THREE.Vector3(1, 1, 1), vp = new THREE.Vector3();
    for (let i = 0; i < total; i++) {
      const g = segs[i];
      const ang = Math.atan2(g.bx - g.ax, g.bz - g.az);
      q.setFromAxisAngle(up, ang);
      vp.set(g.mx, 0, g.mz);
      m4t.compose(vp, q, sc1);
      rails.setMatrixAt(i, m4t);
      m4t.compose(vp, q, sc1);
      gposts.setMatrixAt(i, m4t);
    }
    rails.instanceMatrix.needsUpdate = true;
    gposts.instanceMatrix.needsUpdate = true;
    group.add(rails, gposts);

    // ---- brake zone marker ------------------------------------------------
    // Built as explicit quads from the centre line, not as a rotated PlaneGeometry: the plane
    // needed rotation.x = -90 and rotation.z = heading, and three.js composes those in Euler
    // order, which put the band edge-on and made it invisible in three chase frames. A quad
    // with its four corners computed from the centre line cannot be oriented wrongly.
    const bandAt = (d, halfLen, width, colour, opacity) => {
      const p = centre.reduce((best, q) => (Math.abs(q.dist - d) < Math.abs(best.dist - d) ? q : best), centre[0]);
      const nx = p.uz, nz = -p.ux;                     // left of the centre line
      const tx = p.ux * halfLen, tz = p.uz * halfLen;  // along it
      const hw = width / 2;
      const g = new THREE.BufferGeometry();
      const v = new Float32Array([
        p.x + nx * hw, 0, p.z + nz * hw,
        p.x - nx * hw, 0, p.z - nz * hw,
        p.x + nx * hw + tx, 0, p.z + nz * hw + tz,
        p.x - nx * hw + tx, 0, p.z - nz * hw + tz,
      ]);
      g.setAttribute('position', new THREE.BufferAttribute(v, 3));
      g.setIndex([0, 1, 2, 2, 1, 3]);
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
        color: colour, transparent: true, opacity,
        side: THREE.DoubleSide, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      }));
      m.position.y = 0.06;                             // above the ribbon's 0.02
      group.add(m);
      return m;
    };
    bandAt(7400, 0.6, ROAD_W, 0xe8dcc0, 0.9);
    for (let k = 0; k < 3; k++) bandAt(7414 + k * 14, 0.35, ROAD_W * 0.55, 0xd8c9a6, 0.55 - k * 0.1);
  }

  // ---- wooden pole line with wires (near, gives the eye speed) ------------
  // 18.7 m from the centreline, not 13.7. The pole was never sliced by the near plane (the
  // nearest it comes to the camera is 11.1 m against a 0.4 m near plane); what he saw was a 10 m
  // pole at 13.7 m leaving a 100-degree frame at 16.9 m, magnified by the projection and cut
  // down the middle by the right edge. Moving the line out takes that crossing to 23.1 m, 37%
  // further, about 26% smaller on screen. Wires and contact shadows read the same constant.
  const poleX = -(ROAD_W / 2 + 14.5);
  {
    const poleGeo = mergeGeos([
      cyl(0.115, 0.2, 9.6, 7, 0, 4.8, 0),
      box(2.2, 0.1, 0.12, 0, 8.55, 0),
      box(0.09, 0.22, 0.09, -0.95, 8.72, 0),
      box(0.09, 0.22, 0.09, 0.95, 8.72, 0),
      box(0.09, 0.22, 0.09, 0, 8.72, 0),
    ]);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x6b5a45, roughness: 0.9 });
    const nPole = Math.floor(ROAD_LEN / 65) + 3;
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, nPole);
    poles.castShadow = true;
    const poleZ = [], poleS = [];
    let pz = -40;
    for (let i = 0; i < nPole; i++) {
      poleZ.push(pz);
      poleS.push(0.92 + hash(i * 4.7) * 0.16);           // poles are not all the same height
      pz += 52 + hash(i * 7.3) * 30;                      // nor evenly spaced
    }
    for (let i = 0; i < nPole; i++) {
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (hash(i * 9.1) - 0.5) * 0.16);
      m4.compose(new THREE.Vector3(poleX, 0, poleZ[i]), q4, new THREE.Vector3(1, poleS[i], 1));
      poles.setMatrixAt(i, m4);
      contactSpots.push({ x: poleX, z: poleZ[i], r: 0.85 });
    }
    poles.instanceMatrix.needsUpdate = true;
    group.add(poles);

    const wirePts = [];
    const sagAt2 = (t, h0, h1) => h0 + (h1 - h0) * t - 0.5 * Math.sin(Math.PI * t);
    for (let i = 0; i < nPole - 1; i++) {
      const z0 = poleZ[i], z1 = poleZ[i + 1];
      const h0 = 8.62 * poleS[i], h1 = 8.62 * poleS[i + 1];
      for (const off of [-0.8, 0.8]) {
        const segs = 6;
        for (let k = 0; k < segs; k++) {
          const t0 = k / segs, t1 = (k + 1) / segs;
          wirePts.push(poleX + off, sagAt2(t0, h0, h1), z0 + (z1 - z0) * t0);
          wirePts.push(poleX + off, sagAt2(t1, h0, h1), z0 + (z1 - z0) * t1);
        }
      }
    }
    const wireGeo = new THREE.BufferGeometry();
    wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
    group.add(new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x4a4239, transparent: true, opacity: 0.5, fog: true })));
  }

  // ---- lattice transmission pylons, further out on the far side -----------
  {
    const parts = [];
    const H = 30, b = 3.1, t = 1.05;
    const corner = (y) => {
      const k = 1 - (y / H) * (1 - t / b);
      return [[-b * k, y, -b * k], [b * k, y, -b * k], [b * k, y, b * k], [-b * k, y, b * k]];
    };
    const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);
    // legs
    const base = corner(0), top = corner(H);
    for (let i = 0; i < 4; i++) parts.push(bar(V(base[i]), V(top[i]), 0.17));
    // bracing
    const levels = [0, 10, 18, 24, 30];
    for (let l = 0; l < levels.length - 1; l++) {
      const a = corner(levels[l]), c = corner(levels[l + 1]);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        parts.push(bar(V(a[i]), V(c[j]), 0.075));
        parts.push(bar(V(a[j]), V(c[i]), 0.075));
        parts.push(bar(V(a[i]), V(a[j]), 0.075));
      }
    }
    // crossarms
    for (const [y, w] of [[22.5, 9.5], [25.8, 7.4], [29.0, 5.2]]) {
      parts.push(box(w, 0.24, 0.3, 0, y, 0));
      for (const s of [-1, 1]) {
        parts.push(box(0.16, 0.5, 0.16, s * (w / 2 - 0.35), y - 0.3, 0));
        parts.push(bar(new THREE.Vector3(0, y - 5.5, 0), new THREE.Vector3(s * (w / 2 - 0.35), y - 0.35, 0), 0.07));
      }
    }
    const pylonGeo = mergeGeos(parts);
    const pylonMat = new THREE.MeshStandardMaterial({ color: 0x8b8880, roughness: 0.85, metalness: 0.35 });
    const N = 6;
    const pylons = new THREE.InstancedMesh(pylonGeo, pylonMat, N);
    pylons.castShadow = true;
    const px = -(ROAD_W / 2 + 62);
    const pylonZ = [];
    let qz = -80;
    for (let i = 0; i < N; i++) { pylonZ.push(qz); qz += 230 + hash(i * 3.9) * 130; }
    for (let i = 0; i < N; i++) {
      const sc = 0.94 + hash(i * 6.1) * 0.12;
      m4.compose(new THREE.Vector3(px, 0, pylonZ[i]), new THREE.Quaternion(), new THREE.Vector3(1, sc, 1));
      pylons.setMatrixAt(i, m4);
    }
    pylons.instanceMatrix.needsUpdate = true;
    group.add(pylons);

    // conductors between the towers, sagging
    const pts = [];
    const sagAt = (y0, span, tt) => y0 - Math.sin(Math.PI * tt) * (span * 0.022);
    for (let i = 0; i < N - 1; i++) {
      const z0 = pylonZ[i], z1 = pylonZ[i + 1];
      const span = z1 - z0;
      for (const [off, y] of [[-3.9, 22.4], [3.9, 22.4], [0, 28.9]]) {
        const segs = 8;
        for (let k = 0; k < segs; k++) {
          const a0 = k / segs, a1 = (k + 1) / segs;
          pts.push(px + off, sagAt(y, span, a0), z0 + span * a0);
          pts.push(px + off, sagAt(y, span, a1), z0 + span * a1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x4d4740, transparent: true, opacity: 0.42, fog: true })));
  }
  step();

  // ---- distance: sheds, silos, a water tower, wind turbines ---------------
  {
    const parts = [];
    const cluster = (cx, cz, n, seed) => {
      for (let i = 0; i < n; i++) {
        const w = 8 + hash(seed + i * 3.1) * 16;
        const d = 8 + hash(seed + i * 5.3) * 14;
        const h = 3.5 + hash(seed + i * 7.7) * 5;
        const x = cx + (hash(seed + i * 9.1) - 0.5) * 90;
        const z = cz + (hash(seed + i * 11.3) - 0.5) * 90;
        parts.push(box(w, h, d, x, h / 2, z, hash(seed + i * 13.7) * 0.6));
      }
    };
    cluster(180, 520, 7, 1.3);
    cluster(-260, 1180, 9, 4.7);
    cluster(320, 1720, 6, 9.1);
    const shedGeo = mergeGeos(parts);
    const shedMat = new THREE.MeshStandardMaterial({ color: 0xb9b3a4, roughness: 0.95, metalness: 0.05 });
    const sheds = new THREE.Mesh(shedGeo, shedMat);
    sheds.castShadow = true;
    group.add(sheds);

    // silos beside the biggest cluster
    const siloParts = [];
    for (let i = 0; i < 4; i++) {
      const x = -300 + i * 11;
      siloParts.push(cyl(3.2, 3.2, 16, 10, x, 8, 1150));
      siloParts.push(cyl(0.1, 3.2, 3.4, 10, x, 17.7, 1150));
    }
    const siloGeo = mergeGeos(siloParts);
    const silos = new THREE.Mesh(siloGeo, new THREE.MeshStandardMaterial({ color: 0xc9c4b6, roughness: 0.9 }));
    silos.castShadow = true;
    group.add(silos);

    // wind turbines - tall, thin, and they read instantly at distance
    const turb = [];
    turb.push(cyl(0.9, 1.8, 52, 8, 0, 26, 0));
    turb.push(box(3.2, 2.2, 2.2, 0, 52.6, 0));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const g = new THREE.BoxGeometry(1.0, 26, 0.35);
      const mm = new THREE.Matrix4().makeRotationZ(a);
      const off = new THREE.Vector3(Math.sin(a) * 13, 52.6 + Math.cos(a) * 13, 0);
      mm.setPosition(off.x, off.y, off.z);
      turb.push({ geo: g, matrix: mm });
    }
    const turbGeo = mergeGeos(turb);
    const turbMat = new THREE.MeshStandardMaterial({ color: 0xdcdcd6, roughness: 0.8 });
    const turbines = new THREE.InstancedMesh(turbGeo, turbMat, 3);
    const spots = [[-620, 380, 0.4], [-760, 1420, 2.1], [700, 960, 1.2]];
    for (let i = 0; i < 3; i++) {
      const [x, z, ry] = spots[i];
      q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry);
      m4.compose(new THREE.Vector3(x, terrainH(x, z), z), q4, new THREE.Vector3(1, 1, 1));
      turbines.setMatrixAt(i, m4);
    }
    turbines.instanceMatrix.needsUpdate = true;
    group.add(turbines);
  }

  // ---- kilometre markers --------------------------------------------------
  {
    const parts = [box(0.06, 1.0, 0.06, 0, 0.5, 0)];
    const board = new THREE.BoxGeometry(0.62, 0.42, 0.05);
    const mm = new THREE.Matrix4().setPosition(0, 1.2, 0);
    parts.push({ geo: board, matrix: mm });
    const geo = mergeGeos(parts);
    const mat = new THREE.MeshStandardMaterial({ color: 0xf0ece1, roughness: 0.7 });
    const N = 4;
    const marks2 = new THREE.InstancedMesh(geo, mat, N);
    for (let i = 0; i < N; i++) {
      m4.makeTranslation(ROAD_W / 2 + 2.6, 0, 500 + i * 500);
      marks2.setMatrixAt(i, m4);
    }
    marks2.instanceMatrix.needsUpdate = true;
    group.add(marks2);
  }

  // ---- end of the road ----------------------------------------------------
  {
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 32;
    const cx = cv.getContext('2d');
    for (let i = 0; i < 16; i++) {
      cx.fillStyle = i % 2 ? '#e6e0d2' : '#b8331f';
      cx.fillRect(i * 16, 0, 16, 32);
    }
    const stripe = new THREE.CanvasTexture(cv);
    stripe.colorSpace = THREE.SRGBColorSpace;
    const barrier = new THREE.Mesh(
      new THREE.BoxGeometry(ROAD_W + 1.5, 0.34, 0.22),
      new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.6 })
    );
    barrier.position.set(0, 0.95, ROAD_LEN);
    barrier.castShadow = true;
    group.add(barrier);
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1, 0.16), new THREE.MeshStandardMaterial({ color: 0x555049, roughness: 0.8 }));
      leg.position.set(s * (ROAD_W / 2 + 0.4), 0.5, ROAD_LEN);
      group.add(leg);
    }
  }
  step();

  const sunWorld = new THREE.Vector3();

  killPropShadows(group);

  // ---- contact: a soft dark patch under each prop so it sits in the dirt ----
  if (contactSpots.length) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 64;
    const cx = cv.getContext('2d');
    const g = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(58,46,30,0.55)');
    g.addColorStop(0.55, 'rgba(58,46,30,0.28)');
    g.addColorStop(1, 'rgba(58,46,30,0)');
    cx.fillStyle = g;
    cx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    const quad = new THREE.PlaneGeometry(2, 2);
    quad.rotateX(-Math.PI / 2);
    const decals = new THREE.InstancedMesh(
      quad,
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.85, fog: true }),
      contactSpots.length
    );
    decals.renderOrder = 2;
    for (let i = 0; i < contactSpots.length; i++) {
      const c = contactSpots[i];
      const y = terrainH(c.x, c.z) + 0.025;
      m4.compose(new THREE.Vector3(c.x, y, c.z), new THREE.Quaternion(), new THREE.Vector3(c.r, 1, c.r));
      decals.setMatrixAt(i, m4);
    }
    decals.instanceMatrix.needsUpdate = true;
    group.add(decals);
  }

  // measurement hook for QA: base-geometry triangles per mesh, shadow casters, world total.
  // call window.__worldStats() in the page console; __worldGroup is the group itself.
  if (typeof window !== 'undefined') {
    window.__worldGroup = group;
    window.__worldRoad = () => ({ segments: ROAD_SEGMENTS, width: roadWidth });
    window.__worldStats = () => {
      const rows = []; let total = 0, casters = 0;
      group.traverse((o) => {
        const g = o.geometry;
        if (!g || !g.attributes || !g.attributes.position) return;
        const base = g.index ? g.index.count / 3 : g.attributes.position.count / 3;
        const n = o.isInstancedMesh ? base * o.count : base;
        total += n; if (o.castShadow) casters++;
        rows.push({
          kind: o.isInstancedMesh ? 'instanced' : 'mesh',
          instances: o.isInstancedMesh ? o.count : 1,
          perInstance: Math.round(base),
          triangles: Math.round(n),
        });
      });
      rows.sort((a, b) => b.triangles - a.triangles);
      return { worldTriangles: Math.round(total), shadowCasters: casters, meshes: rows };
    };
  }


  return {
    sun, sunDir, horizon: HAZE,
    road: { segments: ROAD_SEGMENTS, width: roadWidth, centre },
    barriers,
    centreQuery,
    update(truckPos, camPos) {
      sunWorld.copy(truckPos).addScaledVector(sunDir, 130);
      sun.position.copy(sunWorld);
      sun.target.position.copy(truckPos);
      sun.target.updateMatrixWorld();
      if (camPos) skyDome.position.copy(camPos);
    },
    dispose() { pmrem.dispose(); skyTex.dispose(); envTex.dispose(); ground.geometry.dispose(); },
  };
}
