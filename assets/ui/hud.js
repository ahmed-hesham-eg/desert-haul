/* ==========================================================================
   Desert Haul — HUD enhancer
   HUD/screens lane. The HUD itself is markup + CSS driven by main.js. This
   file fills what markup cannot:

     - the tach readout (main.js prints rpm/10, the dial wants the real rpm)
     - the steering chevrons (steering lives in controls.js, so they drive it
       with the same key events the game already listens for)
     - camera / settings / sound / reset / fullscreen buttons (they click the
       real controls already in the page)
     - the minimap, drawn from the world's own road line and the truck's
       position, so it needs no route system to exist yet
     - the trip clock and the mission card's distance

   Public API for the gameplay lane:
     DesertHud.setMission({ job, objective, status })
     DesertHud.setRoute([[x, z], ...])      // draws the route line on the map
     DesertHud.setRoad({ halfWidth, length })  // defaults to the current road

   Nothing here touches the scene, the renderer or the physics.
   ========================================================================== */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const stats = () => window.__STATS || null;

  /* ---- 1. tach readout ------------------------------------------------ */
  const rpmEl = $('dhRpm');
  let shownRpm = -1;
  function tickRpm() {
    const s = stats();
    if (s && s.dbg && typeof s.dbg.rpm === 'number' && rpmEl) {
      // the digital readout shows the actual rpm, rounded to 10: 610 at idle, 1540 under load.
      // Printing rpm/100 to match the 0-25 dial face was wrong - a driver reading "6" at idle
      // cannot tell whether that means 600 rpm or 6, and the dial scale is the dial's business.
      const r = Math.round(s.dbg.rpm / 10) * 10;
      if (r !== shownRpm) { shownRpm = r; rpmEl.textContent = r; }
    }
    setTimeout(tickRpm, 90);
  }
  if (rpmEl) tickRpm();

  /* ---- 2. steering chevrons -------------------------------------------
     Direct flags only: window.__chevron = { l, r }, read by controls.js. No
     synthetic key events anywhere. (An earlier version dispatched ArrowLeft /
     ArrowRight; a lost keyup left the key in controls.js's held set and the
     truck steered itself.) Every release path clears the flag, and so do blur
     and a hidden tab, so the flag cannot stick. */
  const CH = () => (window.__chevron = window.__chevron || { l: false, r: false });
  const chevrons = [
    ['dhLeft', 'l'],
    ['dhRight', 'r']
  ];
  const releaseAll = () => {
    const c = CH();
    c.l = false; c.r = false;
    for (const [id] of chevrons) $(id)?.classList.remove('hit');
  };
  for (const [id, k] of chevrons) {
    const el = $(id);
    if (!el) continue;
    const down = (e) => {
      e.preventDefault();
      e.stopPropagation();
      // the chevrons are a steering method of their own. In Wheel mode they must not
      // drive the truck - the tester held the left arrow with the gas on, in Wheel mode,
      // and drove it off the shoulder.
      let mode = 'wheel';
      try { mode = (JSON.parse(localStorage.getItem('dh.ctrl') || '{}').mode) || 'wheel'; } catch (_) {}
      if (mode === 'wheel') return;
      CH()[k] = true;
      el.classList.add('hit');
    };
    const up = (e) => {
      if (e && e.cancelable) e.preventDefault();
      CH()[k] = false;
      el.classList.remove('hit');
    };
    el.addEventListener('pointerdown', down);
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave', 'lostpointercapture']) {
      el.addEventListener(ev, up);
    }
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  /* no pointer capture: sliding a thumb off the button must stop the steer */
  for (const ev of ['pointerup', 'pointercancel', 'mouseup', 'touchend']) {
    window.addEventListener(ev, releaseAll, true);
  }
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll(); });

  /* ---- 3. camera / settings / sound / reset / fullscreen ---------------- */
  const CAMS = ['chase', 'orbit', 'cockpit'];
  $('dhCam')?.addEventListener('click', () => {
    const cur = (stats() || {}).camMode || 'chase';
    const next = CAMS[(CAMS.indexOf(cur) + 1) % CAMS.length];
    const b = document.querySelector('#panel [data-cam="' + next + '"]');
    if (b) b.click();
  });
  $('dhSet')?.addEventListener('click', () => $('settingsBtn')?.click());

  const sndBtn = $('dhSnd');
  sndBtn?.addEventListener('click', () => {
    const m = $('mute');
    if (!m) return;
    m.click();
    const muted = m.textContent === '\u00d7';
    sndBtn.classList.toggle('on', !muted);
    sndBtn.setAttribute('aria-label', muted ? 'sound off' : 'sound on');
  });
  $('dhReset')?.addEventListener('click', () => $('resetBtn')?.click());
  $('dhFull')?.addEventListener('click', () => {
    const d = document;
    if (!d.fullscreenElement) {
      (d.documentElement.requestFullscreen || (() => {})).call(d.documentElement).catch(() => {});
      try { screen.orientation?.lock?.('landscape').catch(() => {}); } catch (_) {}
    } else {
      d.exitFullscreen?.().catch(() => {});
    }
  });

  /* ---- 4. minimap ------------------------------------------------------ */
  const mapEl = $('dhMap');
  const mapCv = $('dhMapCanvas');
  const ctx = mapCv ? mapCv.getContext('2d') : null;
  const road = { halfWidth: 4.2, length: 2000 };   // world: 8.4 m wide, 2 km long, x = 0
  let route = null;

  /* ---- 4b. the world's own path ----------------------------------------
     The map must never disagree with the road it maps, so it does not carry
     its own geometry: it samples the same pathPlace(along, lateral) the world
     builds the road from. If that function is not on the page yet the map
     falls back to the straight schematic it drew before, so nothing breaks
     before the world half lands.
     Contract used: pathPlace(along, lateral) -> a point with x and z (either
     {x,z} or {position:{x,z}} or [x,z]) and, for the centreline, a heading.
     Set window.__DH_PATH_MAP = false to turn the whole thing off. */
  const PATH_STEP = 5;        // metres: a 60 m radius corner reads as a curve
  const VIEW_AHEAD = 140, VIEW_BEHIND = 100;

  function pathPlaceFn() {
    if (window.__DH_PATH_MAP === false) return null;
    const p = window.__path || window.DesertWorld || null;
    return p && typeof p.pathPlace === 'function' ? p.pathPlace.bind(p) : null;
  }
  function normPoint(r) {
    if (!r) return null;
    if (Array.isArray(r)) return { x: +r[0], z: +r[1], h: +r[2] || 0 };
    const pos = r.position || r.pos || r.point || r;
    const x = pos && pos.x !== undefined ? +pos.x : (Array.isArray(pos) ? +pos[0] : NaN);
    const z = pos && pos.z !== undefined ? +pos.z : (pos && pos.y !== undefined ? +pos.y : (Array.isArray(pos) ? +pos[1] : NaN));
    const hRaw = r.heading !== undefined ? +r.heading : (r.h !== undefined ? +r.h : (r.yaw !== undefined ? +r.yaw : NaN));
    if (!isFinite(x) || !isFinite(z)) return null;
    return { x, z, h: isFinite(hRaw) ? hRaw : null };
  }
  function polyline(place, along0, along1, step, lateral) {
    const out = [];
    for (let a = along0; a <= along1 + 1e-6; a += step) {
      const p = normPoint(place(a, lateral));
      if (p) out.push({ a, x: p.x, z: p.z, h: p.h });
    }
    return out;
  }

  function drawMap() {
    if (!ctx) return;
    const s = stats();
    const S = mapCv.width, cx = S / 2, cy = S / 2, R = S / 2 - 1;
    const ppm = (S / 2) / 80;

    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#120f0c'; ctx.fillRect(0, 0, S, S);

    const place = pathPlaceFn();
    if (s && place) {
      /* the truck is placed by route distance on the polyline, never by
         projecting its world position onto a straight axis */
      const d = +(s.distance || 0);
      const a0 = Math.max(0, d - VIEW_BEHIND), a1 = Math.min(road.length, d + VIEW_AHEAD);
      const centre = polyline(place, a0, a1, PATH_STEP, 0);
      const truck = normPoint(place(d, 0)) || (centre.length ? centre[0] : null);
      if (truck && truck.h === null) truck.h = +(s.yaw || 0);
      if (truck && centre.length > 1) {
        const hw = road.halfWidth * 1.9;
        const left = polyline(place, a0, a1, PATH_STEP, -hw - 2.6);
        const right = polyline(place, a0, a1, PATH_STEP, hw + 2.6);
        const lIn = polyline(place, a0, a1, PATH_STEP, -hw);
        const rIn = polyline(place, a0, a1, PATH_STEP, hw);

        /* heading-up, handed correctly: world (x,z) -> canvas (x,-z) keeps a
           right-hander bending right, and forward points up the disc */
        ctx.translate(cx, cy);
        ctx.rotate(-(truck.h || 0));
        ctx.scale(ppm, -ppm);
        ctx.translate(-truck.x, -truck.z);

        const band = (L, Rr, fill) => {
          if (L.length < 2 || Rr.length < 2) return;
          ctx.beginPath();
          ctx.moveTo(L[0].x, L[0].z);
          for (let i = 1; i < L.length; i++) ctx.lineTo(L[i].x, L[i].z);
          for (let i = Rr.length - 1; i >= 0; i--) ctx.lineTo(Rr[i].x, Rr[i].z);
          ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
        };
        band(left, right, 'rgba(120,102,76,.92)');
        band(lIn, rIn, 'rgba(196,203,212,1)');

        // 100 m markers along the real path, drawn across it
        ctx.strokeStyle = 'rgba(40,42,46,.45)'; ctx.lineWidth = 0.7;
        for (let m = Math.ceil(a0 / 100) * 100; m <= a1; m += 100) {
          const l = normPoint(place(m, -hw)), r2 = normPoint(place(m, hw));
          if (!l || !r2) continue;
          ctx.beginPath(); ctx.moveTo(l.x, l.z); ctx.lineTo(r2.x, r2.z); ctx.stroke();
        }

        // the route: the centreline itself, not a straight segment
        ctx.strokeStyle = 'rgba(226,42,52,.82)'; ctx.lineWidth = 3.2; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.beginPath(); ctx.moveTo(centre[0].x, centre[0].z);
        for (let i = 1; i < centre.length; i++) ctx.lineTo(centre[i].x, centre[i].z);
        ctx.stroke();

        // route end, if the end is inside the window
        if (a1 >= road.length - 0.5) {
          const e = normPoint(place(road.length, 0));
          const el = normPoint(place(road.length, -hw - 1.5)), er = normPoint(place(road.length, hw + 1.5));
          if (e && el && er) {
            ctx.strokeStyle = 'rgba(255,74,61,.9)'; ctx.lineWidth = 2.4;
            ctx.beginPath(); ctx.moveTo(el.x, el.z); ctx.lineTo(er.x, er.z); ctx.stroke();
          }
        }
        ctx.restore();
      } else {
        ctx.restore();
        drawStraightMap(s, cx, cy, S, ppm);
      }
    } else if (s) {
      ctx.restore();
      drawStraightMap(s, cx, cy, S, ppm);
    } else {
      ctx.restore();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(0,0,0,.85)';
    ctx.lineWidth = S * 0.011;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -S * 0.105);
    ctx.lineTo(S * 0.072, S * 0.080);
    ctx.lineTo(0, S * 0.038);
    ctx.lineTo(-S * 0.072, S * 0.080);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  /* the pre-path schematic, kept as the fallback while no path is on the page */
  function drawStraightMap(s, cx, cy, S, ppm) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI + (s.yaw || 0));
    ctx.scale(ppm, ppm);
    ctx.translate(-(s.x || 0), -(s.distance || 0));
    const hw = road.halfWidth * 1.9;
    ctx.fillStyle = 'rgba(120,102,76,.92)';
    ctx.fillRect(-hw - 2.6, -80, hw * 2 + 5.2, road.length + 160);
    ctx.fillStyle = 'rgba(196,203,212,1)';
    ctx.fillRect(-hw, -80, hw * 2, road.length + 160);
    ctx.strokeStyle = 'rgba(40,42,46,.45)'; ctx.lineWidth = 0.7;
    for (let z = 0; z <= road.length; z += 100) {
      ctx.beginPath(); ctx.moveTo(-hw, z); ctx.lineTo(hw, z); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(226,42,52,.82)'; ctx.lineWidth = 3.2; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, -80); ctx.lineTo(0, road.length); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,74,61,.9)'; ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.moveTo(-hw - 1.5, road.length); ctx.lineTo(hw + 1.5, road.length); ctx.stroke();
    ctx.restore();
  }

  /* ---- 5. trip clock and mission distance ------------------------------ */
  const timeEl = $('dhTime');
  const statusEl = $('dhStatus');
  const objEl = $('dhObj');
  const hudEl = $('hud');
  let tripStart = 0;
  let mission = null;

  function fmtTrip(ms) {
    const t = Math.max(0, Math.floor(ms / 1000));
    const m = Math.floor(t / 60), s = t % 60;
    return m + ':' + String(s).padStart(2, '0');
  }

  function tickClock() {
    const s = stats();
    const live = hudEl && hudEl.classList.contains('on');
    if (s && s.started) {
      if (!tripStart) tripStart = performance.now();
      if (timeEl) timeEl.textContent = fmtTrip(performance.now() - tripStart);
    }
    if (statusEl) {
      const d = s && typeof s.distance === 'number' ? s.distance : 0;
      const left = Math.max(0, road.length - d);
      if (mission) {
        statusEl.textContent = mission.status != null ? mission.status : Math.round(left) + ' m';
      } else {
        statusEl.textContent = left <= 1 ? 'Arrived' : Math.round(left).toLocaleString('en-US') + ' m';
      }
      if (objEl && !mission) {
        objEl.textContent = left <= 1 ? 'Route complete' : 'Reach the end of the route';
      }
    }
    if (live) drawMap();
    setTimeout(tickClock, 250);
  }
  if (timeEl || statusEl || mapCv) tickClock();

  /* ---- 5b. mirror the gear into the cluster centre ---- */
  (function mirrorGear() {
    const src = $('gearsel'), dst = $('dhGearMid');
    if (src && dst) {
      const sync = () => { if (dst.textContent !== src.textContent) dst.textContent = src.textContent; };
      new MutationObserver(sync).observe(src, { childList: true, characterData: true, subtree: true });
      sync();
    }
  })();

  /* ---- 5c. integrated strip: mirror speed, rpm, gear ---- */
  (function strip() {
    const sp = $('spd'), rp = $('dhRpm'), gr = $('gearsel'), bar = $('dhStripBar');
    const S = $('dhStripSpd'), R = $('dhStripRpm'), G = $('dhStripGear');
    if (!S || !R || !G) return;
    const sync = () => {
      if (sp && S.textContent !== sp.textContent) S.textContent = sp.textContent;
      if (rp && R.textContent !== rp.textContent) R.textContent = rp.textContent;
      if (gr) { const on = gr.querySelector('button.on'); const g = on ? on.textContent.trim() : '';
        if (G.textContent !== g) G.textContent = g; }
      const v = rp ? parseFloat(rp.textContent) || 0 : 0;
      if (bar) bar.style.setProperty('--rpm-fill', Math.max(0, Math.min(100, v / 2500 * 100)).toFixed(1) + '%');
    };
    setInterval(sync, 120); sync();
  })();

  /* ---- 6. API ---------------------------------------------------------- */
  /* ---- 6c. quality choice ------------------------------------------------
     The row already works on the shipped build (qCap in main.js, honoured at
     setPixelRatio), but the pick is not kept across a reload. Store it, show
     it, and publish it as `dh-quality` with the button's own value: the game
     listens on document and caps the adaptive scaler from e.detail.q. Fired
     on tap and again on load, always with the value, never a click. */
  (function quality() {
    const KEY = 'dh.q';
    const all = () => Array.from(document.querySelectorAll('[data-q]'));
    const mark = (v) => all().forEach((b) => b.classList.toggle('on', b.dataset.q === String(v)));
    const publish = (v) => document.dispatchEvent(new CustomEvent('dh-quality', { detail: { q: Number(v) } }));
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-q]');
      if (!b) return;
      const v = b.dataset.q;
      try { localStorage.setItem(KEY, v); } catch (_) {}
      mark(v);
      publish(v);
    });
    let saved = null;
    try { saved = localStorage.getItem(KEY); } catch (_) {}
    if (saved != null && all().some((b) => b.dataset.q === String(saved))) {
      mark(saved);
      publish(saved);
    }
  })();

  /* ---- 7b. garage entry -------------------------------------------------
     assets/ui/garage.js ships a complete screen and a documented API, but
     nothing in the build ever called it, so the garage could not be opened
     from the game. The entry point is a button in the top-right icon row,
     created here so the change stays inside this file. Set
     window.__DH_GARAGE = false to remove it. */
  const GARAGE_FALLBACK = {
    trucks: {
      balance: 45177, index: 0,
      trucks: [
        { brand: 'Moon', badge: 'MOON', code: 'THA', model: 'THA', chassis: '4x2', engine: '310 hp', torque: '1550 Nm', base: 9000, total: 9000 },
        { brand: 'Stream', badge: 'STREAM', code: 'ST', model: 'ST', chassis: '4x2', engine: '370 hp', torque: '1900 Nm', base: 36000, total: 36000 },
        { brand: 'Moon', badge: 'MOON', code: 'M2', model: 'M2', chassis: '6x4', engine: '420 hp', torque: '2100 Nm', base: 27500, total: 27500 },
        { brand: 'Stream', badge: 'STREAM', code: 'S3', model: 'S3', chassis: '6x4', engine: '500 hp', torque: '2100 Nm', base: 48500, total: 48500 }
      ]
    },
    trailers: {
      balance: 45177, index: 0, page: 1,
      trailers: [
        { name: 'Lowbed - 6x0', kind: 'lowbed', axles: 6, weight: '23,000 kg', driver: 'CourteousAres103', garage: 'Milano', total: 42000 },
        { name: 'Curtain Side', kind: 'curtain', axles: 3, weight: '18,400 kg', driver: '-', garage: 'Nancy', total: 4000 },
        { name: 'Double Open', kind: 'open', axles: 3, weight: '19,200 kg', driver: '-', garage: 'Stuttgart', total: 6500 },
        { name: 'Oversize - 2x0', kind: 'oversize', axles: 4, weight: '26,800 kg', driver: '-', garage: 'Milano', total: 11200 }
      ]
    },
    trailer: {
      balance: 45177, index: 0,
      trailers: [
        { name: 'Curtain Side', kind: 'curtain', axles: 3, weight: '18,400 kg', total: 4000 },
        { name: 'Double Open', kind: 'open', axles: 3, weight: '19,200 kg', total: 6500 }
      ]
    }
  };

  function garageData(mode) {
    const live = window.__GARAGE_DATA;
    if (live && live[mode]) return live[mode];
    return GARAGE_FALLBACK[mode];
  }
  function openGarage(mode) {
    const g = window.DesertGarage;
    if (!g || typeof g.open !== 'function') return false;
    const m = (mode === 'trailers' || mode === 'trailer') ? mode : 'trucks';
    g.open(m, garageData(m));
    return true;
  }

  (function wireGarage() {
    if (window.__DH_GARAGE === false) return;
    const row = document.querySelector('.dh-top');
    if (row && !document.getElementById('dhGarage')) {
      /* the icon row is a fixed grid, so a sixth child would land on top of
         the first icon. Sit beside the row instead, sized from it. */
      const ref = row.querySelector('.dh-rnd') || row;
      const btn = document.createElement('button');
      btn.className = 'dh-rnd';
      btn.id = 'dhGarage';
      btn.dataset.garage = 'trucks';
      btn.setAttribute('aria-label', 'garage');
      btn.innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 17V9.6L6 6h7l1.6 2H21v9"/><circle cx="7.5" cy="17.6" r="1.7"/><circle cx="16.5" cy="17.6" r="1.7"/></svg>';
      const place = () => {
        const r = ref.getBoundingClientRect();
        if (!r.width) return;
        /* directly under the icon row, right margin 16 px: the row is a
           fixed grid and anything inserted beside it lands under an icon */
        btn.style.position = 'fixed';
        btn.style.width = r.width + 'px';
        btn.style.height = r.height + 'px';
        btn.style.right = '16px';
        btn.style.left = 'auto';
        btn.style.top = Math.round(r.bottom + 10) + 'px';
      };
      document.body.appendChild(btn);
      /* the tap is bound to the button itself: a document-level bubble
         listener misses it if anything in the HUD stops propagation */
      btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openGarage(btn.dataset.garage); });
      place();
      setTimeout(place, 120); setTimeout(place, 600);
      window.addEventListener('resize', place);
      window.addEventListener('orientationchange', place);
    }
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-garage]');
      if (!b) return;
      e.preventDefault();
      openGarage(b.dataset.garage);
    });
    /* garage.js toggles the nav and fires the event but never re-renders, so
       without this the tab bar is inert. Only tabs that have a screen are
       wired: 'garages' and 'drivers' have no page in garage.js at all. */
    document.addEventListener('garage:action', (e) => {
      const d = e.detail || {};
      if (d.action === 'drive') {
        const g = window.DesertGarage;
        if (g && typeof g.close === 'function') g.close();
        return;
      }
      if (d.action === 'tab' && (d.value === 'trucks' || d.value === 'trailers')) {
        openGarage(d.value);
        return;
      }
      if (d.action === 'dealer') openGarage('trailer');
    });
  })();

  window.DesertHud = {
    setMission(m) {
      mission = m || null;
      if (m) {
        if ($('dhJob') && m.job != null) $('dhJob').textContent = m.job;
        if (objEl && m.objective != null) objEl.textContent = m.objective;
        if (statusEl && m.status != null) statusEl.textContent = m.status;
      }
    },
    setRoute(points) { route = Array.isArray(points) ? points : null; drawMap(); },
    setRoad(r) {
      if (r && r.halfWidth) road.halfWidth = r.halfWidth;
      if (r && r.length) road.length = r.length;
      drawMap();
    },
    drawMap,
    openGarage
  };
})();
