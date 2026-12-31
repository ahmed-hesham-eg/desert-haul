// Route minimap: the whole 2 km route, drawn from the road's own centreline.
//
// The route is a real curve - 460 m of lateral excursion over 2,003 m, about 21 degrees of
// heading change - but over any local window it looks straight, so a scrolling "road ahead"
// strip would hide the one thing this map exists to show. This draws the whole route at once,
// fitted to the canvas, with the truck on it.
//
// It reads the world, it does not own it: window.__worldRoad().centre is the same array the
// road ribbon, the barriers, the furniture and the traffic are all placed from, so the map
// cannot drift out of step with the road. No imports, no three.js, no allocation per frame.

const SKIN = {
  bg: '#141210',
  rim: 'rgba(220,214,198,0.16)',
  road: 'rgba(222,214,196,0.55)',
  edge: 'rgba(222,214,196,0.22)',
  driven: 'rgba(255,205,140,0.85)',
  truck: '#ff5a3c',
  truckDark: '#2a0f0a',
  label: 'rgba(236,230,214,0.55)',
  end: 'rgba(255,214,150,0.9)',
};

export function createMinimap(opts) {
  const o = opts || {};
  const canvas = o.canvas || (typeof document !== 'undefined' ? document.getElementById('dhMapCanvas') : null);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const dpr = Math.max(1, Math.min(2.5, (typeof window !== 'undefined' && window.devicePixelRatio) || 1));
  // SIZE FROM THE BOX THE PAGE ACTUALLY GIVES US, not from the width attribute. The HUD's CSS
  // caps the disc, and a canvas drawn at its 260 px attribute and then displayed at 108 px has
  // its 3.4 px route line scaled down to 1.4 px and its 11 px label to 4.6 px - correct drawing,
  // unreadable on screen. This is the bug that made the map a black disc.
  let cssW = 108, cssH = 108;
  function measure() {
    let w = 0, h = 0;
    if (canvas.getBoundingClientRect) {
      const r = canvas.getBoundingClientRect();
      w = r.width; h = r.height;
    }
    if (!w || !h) { w = o.size || canvas.clientWidth || canvas.width || 108;
                    h = o.size || canvas.clientHeight || w; }
    cssW = Math.max(48, Math.round(w));
    cssH = Math.max(48, Math.round(h || w));
    const bw = Math.round(cssW * dpr), bh = Math.round(cssH * dpr);
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    return true;
  }
  measure();
  // a phone rotates and the viewport changes; the disc has to re-fit rather than keep drawing at
  // the size it was born with
  if (typeof ResizeObserver !== 'undefined') {
    try {
      new ResizeObserver(() => { measure(); fit = null; path2d = null; lastLen = null; draw(); }).observe(canvas);
    } catch (e) { /* older engines: the per-frame signature check still covers a route change */ }
  }

  const PAD = 16;
  let fit = null;          // {sx, sy, ox, oz} world -> canvas, computed once from the centreline
  let path2d = null;       // the route as a Path2D, rebuilt only when the centreline changes
  let lastLen = null;
  let lastT = 0;
  let fps = o.fps || 12;

  const route = () => {
    const w = (typeof window !== 'undefined') ? window : null;
    const road = w && w.__worldRoad ? w.__worldRoad() : null;
    return road && road.centre && road.centre.length > 1 ? road.centre : null;
  };

  function buildFit(C) {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of C) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    const w = cssW - PAD * 2, h = cssH - PAD * 2;
    const sx = w / Math.max(1, maxX - minX);
    const sy = h / Math.max(1, maxZ - minZ);
    const s = Math.min(sx, sy);
    // centre the fitted route in the canvas
    const ox = PAD + (w - (maxX - minX) * s) / 2 - minX * s;
    // the route runs towards +z, and a map reads with the destination up
    const oz = PAD + (h - (maxZ - minZ) * s) / 2 + maxZ * s;
    return { s, ox, oz };
  }

  const toCanvas = (x, z) => [fit.ox + x * fit.s, fit.oz - z * fit.s];

  function buildPath(C) {
    const p = new Path2D();
    for (let i = 0; i < C.length; i++) {
      const q = toCanvas(C[i].x, C[i].z);
      if (i === 0) p.moveTo(q[0], q[1]); else p.lineTo(q[0], q[1]);
    }
    return p;
  }

  function truckState(C) {
    const w = (typeof window !== 'undefined') ? window : null;
    const tk = w && w.__truck ? w.__truck : null;
    if (!tk) return null;
    const pos = tk.renderPos || tk.pos;
    if (!pos) return null;
    // nearest centreline point, so the map knows both where the truck is and how far along
    let bi = 0, bd = Infinity;
    for (let i = 0; i < C.length; i++) {
      const dx = C[i].x - pos.x, dz = C[i].z - pos.z;
      const d = dx * dx + dz * dz;
      if (d < bd) { bd = d; bi = i; }
    }
    return { x: pos.x, z: pos.z, i: bi, along: C[bi].dist, yaw: tk.renderYaw || tk.yaw || 0 };
  }

  function draw() {
    const C = route();
    if (!C || !ctx) return false;
    // Re-fit on a signature of the route's shape, not just its length: the world can fill the
    // centreline in place, and a map fitted to the first version of it drew a straight line for
    // a curved road. The endpoints and the midpoint are enough to catch that.
    const total = C[C.length - 1].dist;
    const mid = C[C.length >> 1];
    const sig = total.toFixed(1) + '|' + C[0].x.toFixed(1) + ',' + C[0].z.toFixed(1)
              + '|' + mid.x.toFixed(1) + ',' + mid.z.toFixed(1)
              + '|' + C[C.length - 1].x.toFixed(1) + ',' + C[C.length - 1].z.toFixed(1);
    if (sig !== lastLen) { fit = buildFit(C); path2d = buildPath(C); lastLen = sig; }
    if (!fit) return false;

    const W = canvas.width, H = canvas.height;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);

    // panel
    ctx.fillStyle = SKIN.bg;
    ctx.beginPath();
    const r = 14;
    ctx.moveTo(r, 0); ctx.lineTo(cssW - r, 0); ctx.quadraticCurveTo(cssW, 0, cssW, r);
    ctx.lineTo(cssW, cssH - r); ctx.quadraticCurveTo(cssW, cssH, cssW - r, cssH);
    ctx.lineTo(r, cssH); ctx.quadraticCurveTo(0, cssH, 0, cssH - r);
    ctx.lineTo(0, r); ctx.quadraticCurveTo(0, 0, r, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = SKIN.rim; ctx.lineWidth = 1; ctx.stroke();

    // the route: a wide soft casing and a bright core, so it reads at phone size
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const lw = Math.max(2.2, Math.min(3.4, cssW / 60));
    ctx.strokeStyle = SKIN.edge; ctx.lineWidth = lw * 2.05; ctx.stroke(path2d);
    ctx.strokeStyle = SKIN.road; ctx.lineWidth = lw; ctx.stroke(path2d);

    const t = truckState(C);
    // the part already driven, drawn over the route from the start
    if (t) {
      const q = new Path2D();
      for (let i = 0; i <= t.i; i++) {
        const p = toCanvas(C[i].x, C[i].z);
        if (i === 0) q.moveTo(p[0], p[1]); else q.lineTo(p[0], p[1]);
      }
      ctx.strokeStyle = SKIN.driven; ctx.lineWidth = lw; ctx.stroke(q);
    }

    // the end of the route
    const e = toCanvas(C[C.length - 1].x, C[C.length - 1].z);
    ctx.fillStyle = SKIN.end;
    ctx.beginPath(); ctx.arc(e[0], e[1], 3.2, 0, 6.283); ctx.fill();

    // the truck: a heading triangle, in world space so it points the way it is actually going
    if (t) {
      const p = toCanvas(t.x, t.z);
      // world +z is up the map, world +x is to the right, and yaw is atan2(x, z)
      const a = Math.atan2(Math.sin(t.yaw), Math.cos(t.yaw));
      const dx = Math.sin(a), dz = Math.cos(a);          // forward, in world
      const rx = dz, rz = -dx;                            // right, in world
      // the marker scales with the disc: 7.5 px is right at 260 and a blob at 108
      const sc = Math.max(0.55, Math.min(1, cssW / 200));
      const L = 7.5 * sc, Wd = 4.6 * sc;
      ctx.beginPath();
      ctx.moveTo(p[0] + dx * L, p[1] - dz * L);
      ctx.lineTo(p[0] - dx * L * 0.55 + rx * Wd, p[1] + dz * L * 0.55 - rz * Wd);
      ctx.lineTo(p[0] - dx * L * 0.55 - rx * Wd, p[1] + dz * L * 0.55 + rz * Wd);
      ctx.closePath();
      ctx.fillStyle = SKIN.truck; ctx.fill();
      ctx.strokeStyle = SKIN.truckDark; ctx.lineWidth = 1.2; ctx.stroke();
    }

    // How far along, bottom left, in the same voice as the rest of the HUD - but only when the
    // disc is big enough to read it. At 108 px an 11 px label is the whole lower third of the
    // map, so it is dropped rather than shrunk to a smudge; the marker still shows progress.
    if (t && cssW >= 120) {
      // The disc is a CIRCLE: the HUD rounds this canvas off, so a label in the bottom-left
      // corner is clipped by the shape before it is clipped by the canvas. "1,203 / 2003 m"
      // lost its leading digit that way on the live build. The label is centred, raised to where
      // the circle is wide enough for it, and it falls back to the short form, then to nothing,
      // rather than being cut.
      const fs = cssW >= 160 ? 11 : 10;
      ctx.font = '600 ' + fs + 'px system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      ctx.fillStyle = SKIN.label;
      const R = cssW / 2;
      const y = cssH - Math.max(12, Math.round(cssW * 0.10));
      const dy = (cssH / 2) - (y - fs);                 // from the centre up to the text's top
      const chord = 2 * Math.sqrt(Math.max(0, R * R - dy * dy)) - 10;   // usable width there
      const full = Math.round(t.along) + ' / ' + Math.round(total) + ' m';
      const short = Math.round(t.along) + ' m';
      const w = (s2) => { try { return ctx.measureText(s2).width; } catch (e) { return s2.length * fs * 0.55; } };
      const text = w(full) <= chord ? full : (w(short) <= chord ? short : null);
      if (text) ctx.fillText(text, cssW / 2, y);
    }
    return true;
  }

  // a slow loop: this is a route overview, not a speedometer, and 12 fps is invisible to the eye
  // while costing almost nothing on a phone
  function loop(now) {
    if (now - lastT >= 1000 / fps) { lastT = now; draw(); }
    requestAnimationFrame(loop);
  }

  // redraw(): re-measure the box first. The HUD can resize the disc without a window resize.
  function redraw() { measure(); fit = null; path2d = null; lastLen = null; return draw(); }

  return { draw, redraw, canvas, get ready() { return !!fit; }, start() { requestAnimationFrame(loop); } };
}

// Install: index.html already carries <canvas id="dhMapCanvas" width="260" height="260">, and
// the HUD styles #dhMap. Nothing else needs to change - this finds the canvas, waits for the
// world's centreline to exist, and draws.
export function install() {
  const m = createMinimap({});
  if (!m) return null;
  const tick = () => { if (m.draw()) return; setTimeout(tick, 120); };
  m.draw();
  m.start();
  setTimeout(tick, 120);
  return m;
}

if (typeof window !== 'undefined' && !window.__minimapInstalled) {
  window.__minimapInstalled = true;
  const boot = () => { window.__minimap = install(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
}
