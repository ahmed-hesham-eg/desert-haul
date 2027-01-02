/* ==========================================================================
   Desert Haul — the shop screen
   HUD/screens lane. Self-contained: no imports, no framework, no build step.
   Loaded with <script defer>; exposes window.DesertGarage.

     DesertGarage.open('shop', { engineId, paint })
     DesertGarage.close()
     DesertGarage.isOpen()

   What the shop does, and all it does: pick one of the sim's own engine
   profiles and pick a paint colour, with the truck rendered in the screen so
   you can see both. No roster, no upgrade tree, no currency.

   Seams, and why they are these:
     - ENGINE goes out as the existing `garage:action` { action:'drive',
       engineId } that main.js already listens for. That handler is what calls
       truck.setEngine + the audio and mirror profiles, so the shop uses the
       one path that changes the truck instead of inventing a second.
     - PAINT is applied here, on the material named `Body_Atlas`. Measured on
       the live build by tinting candidate materials one at a time and looking
       at the render: `Body_Atlas` is the exterior cab's paint (8 meshes, a
       textured atlas, so the tint multiplies and the trim stays dark). The
       trailer body (`semi-truck_body1`), tyres, rims, bolts, glass, chrome and
       the interior atlas are separate materials and keep their own colours.
       `5___Default` looks like the cab colour by its hex but is not the
       visible panel - tinting it changes nothing on screen.
     - Both persist under one localStorage key, `dh.shop`, the way `dh.ctrl`
       and `dh.q` already persist.

   The viewport is a second renderer on the game's own scene, running only
   while the shop is open: it costs nothing on the road, and it is the only
   way to see the truck, because the exterior cab sits under the group the
   cockpit toggle hides (`cabInterior`) so the game's chase camera frames an
   invisible truck. The viewport makes those ancestors visible for its own
   render pass and puts them back, and hides the interior-only meshes so the
   paint is not seen through a dashboard.
   ========================================================================== */
(() => {
  'use strict';

  const KEY = 'dh.shop';

  /* the sim's own profiles, from src/driveline.js: ENGINES + DEFAULT_ENGINE */
  const ENGINES = [
    { id: 'heavy', label: '620', sub: 'DC16 V8', badge: 'HEAVY' },
    { id: 'stock', label: '440', sub: 'DC13 i6', badge: 'STOCK' }
  ];
  const DEFAULT_ENGINE = 'heavy';

  /* factory colour is the cab's own 0x225565, measured off the live build */
  const PAINTS = [
    { id: 'factory', label: 'Factory blue', short: 'FACTORY', hex: 0x225565 },
    { id: 'red', label: 'Red', short: 'RED', hex: 0xa8281f },
    { id: 'ochre', label: 'Ochre', short: 'OCHRE', hex: 0xd09b2c },
    { id: 'green', label: 'Green', short: 'GREEN', hex: 0x2f5d46 }
  ];
  const PAINT_MATERIAL = 'Body_Atlas';
  const TRUCK_MATCH = /Scania_R440objcleanermergergles|Sketchfab_model/;
  const INTERIOR_MATERIALS = /^(Interior_Atlas|Gauge_Faces|Needle|Interior_Detail|Wheel_Leather|0___Default)$/;
  const INTERIOR_NODE = /interior|dashboard|dash_|steer|gauge|needle|seat|bunk|mirror_glass/i;

  function h(tag, cls, html) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (html != null) el.innerHTML = html;
    return el;
  }

  const I = {
    left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    check: '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6.5"/></svg>'
  };

  /* ------------------------------- state -------------------------------- */
  function load() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (_) {}
    const engine = v && ENGINES.some((e) => e.id === v.engine) ? v.engine : DEFAULT_ENGINE;
    const paint = v && PAINTS.some((p) => p.id === v.paint) ? v.paint : PAINTS[0].id;
    return { engine, paint };
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify({ engine: state.engine, paint: state.paint })); } catch (_) {}
  }
  const state = { mode: null, engine: DEFAULT_ENGINE, paint: PAINTS[0].id, dirty: false };
  /* names the shop's render pass must never draw (see hideInView) */
  const extraHide = new Set();

  /* ------------------------------- markup ------------------------------- */
  const root = h('div');
  root.id = 'dhGarageRoot';

  const sShop = h('div', 'dh-screen dh-shop');
  sShop.id = 'dhShop';
  sShop.innerHTML = `
    <button class="dh-tab dh-tab--exit" data-act="exit">${I.left} Exit</button>
    <div class="dh-shop__view"><canvas id="dhShopView"></canvas></div>
    <div class="dh-shop__panel">
      <div class="dh-shop__title">SHOP <i id="dhShopBadge">HEAVY</i></div>
      <div class="dh-shop__group">
        <span class="dh-shop__label">ENGINE</span>
        <div class="dh-shop__engines" id="dhShopEngines"></div>
      </div>
      <div class="dh-shop__group">
        <span class="dh-shop__label">PAINT</span>
        <div class="dh-shop__paints" id="dhShopPaints"></div>
      </div>
      <div class="dh-shop__spec" id="dhShopSpec"></div>
      <button class="dh-btn dh-btn--green dh-shop__go" data-act="apply">${I.check} Take it</button>
    </div>`;

  root.append(sShop);
  document.body.appendChild(root);

  const q = (sel, r = root) => r.querySelector(sel);

  /* ------------------------------- render ------------------------------- */
  function paintDef(id) { return PAINTS.find((p) => p.id === id) || PAINTS[0]; }
  function engineDef(id) { return ENGINES.find((e) => e.id === id) || ENGINES[0]; }

  function renderShop() {
    const eng = q('#dhShopEngines');
    eng.innerHTML = '';
    ENGINES.forEach((e) => {
      const b = h('button', 'dh-shop__engine' + (e.id === state.engine ? ' on' : ''));
      b.dataset.act = 'engine';
      b.dataset.engine = e.id;
      b.innerHTML = `<b>${e.label}</b><i>hp</i><span>${e.sub}</span>`;
      eng.appendChild(b);
    });
    const pt = q('#dhShopPaints');
    pt.innerHTML = '';
    PAINTS.forEach((p) => {
      const b = h('button', 'dh-shop__paint' + (p.id === state.paint ? ' on' : ''));
      b.dataset.act = 'paint';
      b.dataset.paint = p.id;
      b.title = p.label;
      b.setAttribute('aria-label', p.label + ' paint');
      /* the swatch says its own name: the first one IS the factory colour and
         nothing on the screen said so */
      b.innerHTML = '<i>' + p.short + '</i>';
      /* the swatch colour is data, not a style attribute: it is set as a
         custom property so no colour literal lands in a style="" */
      b.style.setProperty('--sw', '#' + p.hex.toString(16).padStart(6, '0'));
      pt.appendChild(b);
    });
    q('#dhShopBadge').textContent = engineDef(state.engine).badge;
    const ed = engineDef(state.engine), pd = paintDef(state.paint);
    q('#dhShopSpec').innerHTML =
      '<div class="dh-shop__taking">TAKING</div>' +
      '<div class="dh-shop__srow"><span>ENGINE</span><b>' + ed.label + ' hp ' + ed.sub + '</b></div>' +
      '<div class="dh-shop__srow"><span>PAINT</span><b>' + pd.label + '</b></div>';
  }

  /* ------------------------- the truck viewport -------------------------- */
  let vp = null;
  const THREE = () => window.__THREE;
  const scene = () => window.__scene;

  function truckRoot() {
    const s = scene();
    if (!s) return null;
    const all = [];
    s.traverse((o) => { if (TRUCK_MATCH.test(o.name || '')) all.push(o); });
    if (!all.length) return null;
    /* prefer a copy that is visible as the game leaves it: the hidden copy is
       the one under Sketchfab_Scene, and forcing it visible is what put the
       dashboard and its two displays out on the cab roof */
    const clear = all.find((o) => { let n = o; while (n) { if (n.visible === false) return false; n = n.parent; } return true; });
    return clear || all[0];
  }

  function ensureViewport() {
    if (vp || !THREE() || !scene()) return vp;
    const canvas = q('#dhShopView');
    if (!canvas) return null;
    const T = THREE();
    const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setClearAlpha(0);
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    const camera = new T.PerspectiveCamera(38, 16 / 9, 0.4, 400);
    vp = { canvas, renderer, camera, raf: 0, tmp: new T.Vector3(), box: new T.Box3() };
    window.__shopCam = camera;   /* debug handle: lets a probe raycast the shop's own view */
    return vp;
  }

  /* Box3.setFromObject counts invisible children too, and the truck carries a
     hidden interior copy at a different place - which pushed the framing off
     centre and shrank the truck. Measure the visible meshes only. */
  function cabBox(root3, T, out) {
    out.makeEmpty();
    const tmp = new T.Box3();
    root3.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      if (!m || m.name !== PAINT_MATERIAL) return;
      let vis = true;
      for (let n = o; n; n = n.parent) { if (n.visible === false) { vis = false; break; } if (n === root3) break; }
      if (!vis) return;
      tmp.setFromObject(o);
      if (isFinite(tmp.min.x)) out.union(tmp);
    });
    return out;
  }

  function visibleBox(root3, T, out) {
    out.makeEmpty();
    const tmp = new T.Box3();
    root3.traverse((o) => {
      if (!o.isMesh || !o.geometry) return;
      let vis = true;
      for (let n = o; n; n = n.parent) { if (n.visible === false) { vis = false; break; } if (n === root3) break; }
      if (!vis) return;
      tmp.setFromObject(o);
      if (isFinite(tmp.min.x)) out.union(tmp);
    });
    return out;
  }

  /* a studio floor for the viewport: the game's own ground is out of shot at
     this framing, and a truck floating in a void reads as a cut-out. Built
     once, added for the render, removed after - the road never sees it. */
  function studioFloor(T) {
    const cv = document.createElement('canvas');
    cv.width = cv.height = 256;
    const g = cv.getContext('2d');
    const rg = g.createRadialGradient(128, 128, 8, 128, 128, 126);
    rg.addColorStop(0, 'rgba(96,88,76,1)');
    rg.addColorStop(0.55, 'rgba(64,58,50,1)');
    rg.addColorStop(1, 'rgba(26,24,22,0)');
    g.fillStyle = rg; g.fillRect(0, 0, 256, 256);
    const map = new T.CanvasTexture(cv);
    const floor = new T.Mesh(new T.PlaneGeometry(64, 64),
      new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    floor.rotation.x = -Math.PI / 2;

    const sc = document.createElement('canvas');
    sc.width = sc.height = 128;
    const g2 = sc.getContext('2d');
    const rg2 = g2.createRadialGradient(64, 64, 4, 64, 64, 62);
    rg2.addColorStop(0, 'rgba(0,0,0,0.62)');
    rg2.addColorStop(0.6, 'rgba(0,0,0,0.28)');
    rg2.addColorStop(1, 'rgba(0,0,0,0)');
    g2.fillStyle = rg2; g2.fillRect(0, 0, 128, 128);
    const smap = new T.CanvasTexture(sc);
    const shadow = new T.Mesh(new T.PlaneGeometry(9, 5.4),
      new T.MeshBasicMaterial({ map: smap, transparent: true, depthWrite: false }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.renderOrder = 2;
    return { floor, shadow };
  }

  function tickView() {
    const v = vp;
    if (!v || !state.mode) return;
    const T = THREE();
    const s = scene();
    const root3 = truckRoot();
    const rect = v.canvas.getBoundingClientRect();
    const w = Math.max(2, Math.round(rect.width));
    const hh = Math.max(2, Math.round(rect.height));
    if (v.canvas.width !== w * v.renderer.getPixelRatio() || v.canvas.height !== hh * v.renderer.getPixelRatio()) {
      v.renderer.setSize(w, hh, false);
      v.camera.aspect = w / hh;
      v.camera.updateProjectionMatrix();
    }
    if (!T || !s || !root3) { v.raf = requestAnimationFrame(tickView); return; }

    const hid = [];
    root3.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const m = Array.isArray(o.material) ? o.material[0] : o.material;
      /* interior by SUBTREE, not by material name: the name list missed parts
         that share the numbered white materials, and one of them was a large
         flat plate hanging off the cab's side in the viewport */
      let inside = false;
      for (let n2 = o; n2 && n2 !== root3; n2 = n2.parent) {
        if (INTERIOR_NODE.test(n2.name || '')) { inside = true; break; }
      }
      if (o.visible && (inside || extraHide.has(o.name || '') || (m && INTERIOR_MATERIALS.test(m.name || '')))) { o.visible = false; hid.push(o); }
    });

    visibleBox(root3, T, v.box);
    if (v.box.isEmpty()) v.box.setFromObject(root3);
    /* aim at the cab, not at the middle of the chassis: the cab is what is
       being painted, and aiming at the whole rig's centre left the truck
       sitting left of centre with empty floor beside it */
    const cab = cabBox(root3, T, new T.Box3());
    const c = v.box.getCenter(v.tmp.clone());
    const aim = cab.isEmpty() ? c.clone() : cab.getCenter(new T.Vector3());

    if (!v.studio) v.studio = studioFloor(T);
    const floorY = v.box.min.y - 0.01;
    v.studio.floor.position.set(c.x, floorY, c.z);
    v.studio.shadow.position.set(c.x, floorY + 0.012, c.z);
    s.add(v.studio.floor); s.add(v.studio.shadow);
    /* the allowlist above runs before this and would otherwise hide them */
    v.studio.floor.visible = true; v.studio.shadow.visible = true;
    const span = Math.max(2, v.box.max.y - v.box.min.y);
    /* framed so the whole cab and the trailer's shoulder sit inside the canvas
       with margin: the earlier pass used d = span*2.1 and cropped the cab off
       the left edge and the wheels off the bottom */
    const d = span * 2.29;
    /* from the cab's far side: the near side has a world prop (a grey gantry
       slab) that clipped the left edge of every earlier frame */
    v.camera.position.set(aim.x - d * 0.84, aim.y + span * 0.30, aim.z + d * 0.94);
    /* the aim sits a little above the cab's centre so the tyres clear the
       bottom edge of the canvas */
    const lookY = aim.y + span * 0.02;
    v.camera.lookAt(aim.x, lookY, aim.z);
    /* centre by measurement, not by a hand-tuned offset: project the rig's
       visible box, read how far its centre lands from the middle of the
       canvas, and slide the whole view sideways by that much. A pure
       translation of camera and target moves the image by exactly the shift,
       so one pass lands it on centre and it stays there as the rig changes. */
    v.camera.updateMatrixWorld();
    let ndcL = 2, ndcR = -2, ndcB = 2, ndcT = -2;
    const p3 = new T.Vector3();
    for (let i = 0; i < 8; i++) {
      p3.set(i & 1 ? v.box.max.x : v.box.min.x, i & 2 ? v.box.max.y : v.box.min.y, i & 4 ? v.box.max.z : v.box.min.z).project(v.camera);
      if (p3.x < ndcL) ndcL = p3.x;
      if (p3.x > ndcR) ndcR = p3.x;
      if (p3.y < ndcB) ndcB = p3.y;
      if (p3.y > ndcT) ndcT = p3.y;
    }
    const offX = (ndcL + ndcR) / 2;
    const offY = (ndcB + ndcT) / 2;
    if (Math.abs(offX) > 0.002 || Math.abs(offY) > 0.002) {
      const right = new T.Vector3().setFromMatrixColumn(v.camera.matrixWorld, 0);
      const up = new T.Vector3().setFromMatrixColumn(v.camera.matrixWorld, 1);
      const halfH = d * Math.tan((v.camera.fov * Math.PI) / 360);
      const sx = offX * halfH * v.camera.aspect;
      /* the box's bottom edge hangs below the tyre contact - it is an
         axis-aligned box around rotated wheel geometry - so the aim is lifted
         by a twentieth of the rig's height to give the silhouette itself even
         margins above and below */
      const sy = offY * halfH + span * 0.05;
      v.camera.position.addScaledVector(right, sx).addScaledVector(up, sy);
      v.camera.lookAt(aim.x + right.x * sx + up.x * sy,
                      lookY + right.y * sx + up.y * sy,
                      aim.z + right.z * sx + up.z * sy);
    }

    /* the shop's own key light: the world's sun leaves the cab in shadow at
       some times of day and the paint stops reading. Added for this pass only,
       never left in the scene, so the road's lighting is untouched. */
    if (!v.key) {
      /* flat, even light: a strong hemisphere against a gentle key, so the
         cab reads as one colour instead of a bright side and a dark one */
      v.key = new T.DirectionalLight(0xfff4e2, 1.15);
      v.fill = new T.HemisphereLight(0xeef4fa, 0x9c8a6c, 3.1);
    }
    const key = v.key, fill = v.fill;
    s.add(key); s.add(fill); s.add(key.target);
    /* the shop's own sun direction, high and in front of the cab: inheriting
       the world's low sun is what put the truck in shadow */
    key.position.set(c.x - 10, c.y + 18, c.z + 14);
    key.target.position.set(c.x, c.y + 1, c.z);
    /* flat product light: the truck stops receiving shadows for this pass, so
       the cab does not sit in the trailer's or its own shade */
    /* the dash stack is a top-level scene object, not part of the truck model:
       the dashboard, its two displays and the bracket they hang on. The game
       only ever shows it from inside the cab, so in the shop's exterior view it
       reads as a plate floating off the roof. Hidden for this pass only. */
    /* The shop viewport draws the truck and the ground, nothing else. The scene
       carries rigs built for other views - the dash stack (dashboard, its two
       displays and their bracket), the mirror rig, roadside props - and any of
       them left in shot reads as geometry hanging off the cab. Hiding them by
       name one at a time did not settle it, so the pass keeps an allowlist
       instead: the world's ground and ridges, and the truck's own subtree. */
    const KEEP = /terrain|ridge|sky|sun|light|ground/i;
    let keepTop = root3;
    while (keepTop && keepTop.parent && keepTop.parent !== s) keepTop = keepTop.parent;
    const worldHid = [];
    const hide = (o) => { if (o.visible && !o.isLight) { o.visible = false; worldHid.push(o); } };
    s.children.forEach((ch) => {
      if (ch === keepTop) return;
      if (v.studio && (ch === v.studio.floor || ch === v.studio.shadow)) return;
      if (ch.isLight || ch.type === 'DirectionalLight' || ch.type === 'HemisphereLight' || ch.type === 'AmbientLight') return;
      if (KEEP.test(ch.name || '')) return;
      hide(ch);
    });
    /* the cab-interior model is its own glTF scene, whose root group is named
       'Scene'. Its dashboard panel hangs in front of the cab in an exterior
       view, so anything under a 'Scene' group that is not the truck or the
       trailer is out of shot too. */
    s.traverse((o) => {
      if (!o.isMesh) return;
      let underScene = false, underTruck = false;
      for (let q = o; q; q = q.parent) {
        if (q.name === 'Scene') underScene = true;
        if (/Sketchfab|Scania|semi-truck/.test(q.name || '')) underTruck = true;
      }
      if (underScene && !underTruck) hide(o);
    });
    /* the cockpit's dash stack is rebuilt as a fresh group, so hiding the copy
       that existed when the pass first ran left the next copy in shot: that
       was the dark speck floating beside the cab. Swept by name every frame,
       wherever it sits, so a rebuilt copy is caught in the same frame. */
    s.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      for (let q = o; q; q = q.parent) {
        if (/^dash/i.test(q.name || '')) { hide(o); return; }
      }
    });
    const recv = [];
    root3.traverse((o) => { if (o.isMesh && o.receiveShadow) { o.receiveShadow = false; recv.push(o); } });
    v.renderer.render(s, v.camera);

    s.remove(key); s.remove(fill); s.remove(key.target);
    s.remove(v.studio.floor); s.remove(v.studio.shadow);
    worldHid.forEach((o) => { o.visible = true; });
    recv.forEach((o) => { o.receiveShadow = true; });
    hid.forEach((o) => { o.visible = true; });
    v.raf = requestAnimationFrame(tickView);
  }

  function startView() {
    if (!ensureViewport()) {
      /* the scene may still be booting: retry a few times, then give up quietly */
      if ((state._tries = (state._tries || 0) + 1) < 20) setTimeout(startView, 250);
      return;
    }
    if (!vp.raf) vp.raf = requestAnimationFrame(tickView);
  }
  function stopView() {
    if (vp && vp.raf) { cancelAnimationFrame(vp.raf); vp.raf = 0; }
  }

  /* -------------------------------- paint ------------------------------- */
  function applyPaint(hex) {
    const s = scene();
    if (!s) return 0;
    let n = 0;
    s.traverse((o) => {
      if (!o.isMesh) return;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      ms.forEach((m) => { if (m && m.name === PAINT_MATERIAL && m.color) { m.color.setHex(hex); n++; } });
    });
    return n;
  }

  /* ------------------------------- open/close ---------------------------- */
  function open(mode, data) {
    const st = load();
    state.engine = (data && data.engineId) || st.engine;
    state.paint = (data && data.paint) || st.paint;
    state.mode = 'shop';
    renderShop();
    sShop.classList.add('on');
    document.body.classList.add('dh-garage-open');
    applyPaint(paintDef(state.paint).hex);
    startView();
  }

  function close() {
    state.mode = null;
    sShop.classList.remove('on');
    document.body.classList.remove('dh-garage-open');
    stopView();
  }

  /* ------------------------------- actions ------------------------------- */
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn || !state.mode) return;
    const act = btn.dataset.act;
    if (act === 'engine') {
      state.engine = btn.dataset.engine;
      renderShop();
      save();
      return;
    }
    if (act === 'paint') {
      state.paint = btn.dataset.paint;
      applyPaint(paintDef(state.paint).hex);
      renderShop();
      save();
      return;
    }
    if (act === 'apply') {
      save();
      /* the one path that actually changes the truck: main.js listens for this
         and calls truck.setEngine + the audio and mirror profiles */
      document.dispatchEvent(new CustomEvent('garage:action', {
        detail: { action: 'drive', engineId: state.engine, mode: 'shop', paint: paintDef(state.paint).hex }
      }));
      close();
      return;
    }
    if (act === 'exit' || act === 'back') { close(); return; }
  });

  window.addEventListener('keydown', (e) => {
    if (!state.mode) return;
    if (e.key === 'Escape') close();
  });

  /* --------------------------- persistence on load ---------------------- */
  /* Paint: wait for the scene and the material, then put the saved colour on.
     Engine: main.js's handler needs the truck to exist, so re-emit until the
     boot flag says the world is up, then once more after it. */
  function restorePaint(tries) {
    const st = load();
    const def = paintDef(st.paint);
    if (def.id === PAINTS[0].id) return;             /* factory: nothing to do */
    if (applyPaint(def.hex) > 0) return;
    if (tries < 40) setTimeout(() => restorePaint(tries + 1), 250);
  }
  function restoreEngine(tries) {
    const st = load();
    if (st.engine === DEFAULT_ENGINE) return;
    if (window.__READY === true || tries > 20) {
      document.dispatchEvent(new CustomEvent('garage:action', {
        detail: { action: 'drive', engineId: st.engine, mode: 'restore' }
      }));
      return;
    }
    if (tries < 60) setTimeout(() => restoreEngine(tries + 1), 250);
  }
  setTimeout(() => restorePaint(0), 600);
  setTimeout(() => restoreEngine(0), 600);

  window.DesertGarage = {
    open, close,
    debug: () => (vp ? {
      calls: vp.renderer.info.render.calls, tris: vp.renderer.info.render.triangles,
      cam: vp.camera.position.toArray().map((n) => +n.toFixed(1)),
      canvas: [vp.canvas.width, vp.canvas.height],
      ctxLost: vp.renderer.getContext().isContextLost()
    } : null),
    isOpen: () => !!state.mode,
    hideInView: (names) => { extraHide.clear(); (names || []).forEach((n) => extraHide.add(n)); },
    state: () => ({ engine: state.engine, paint: state.paint })
  };

  /* --------------------------- preview hook ----------------------------- */
  const want = new URLSearchParams(location.search).get('garage');
  if (want === 'shop') {
    const start = () => open('shop', load());
    if (document.readyState === 'complete') setTimeout(start, 400);
    else window.addEventListener('load', () => setTimeout(start, 400));
  }
})();
