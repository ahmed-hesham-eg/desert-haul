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

  /* ---- 4b. the minimap ------------------------------------------------
     The disc is drawn by the world's own module (src/minimap.js): it fits the
     real route centreline the road is built from, sizes itself from this box
     with a ResizeObserver, and has a test that fails if the map flattens.
     This file used to draw a straight-line schematic on the same canvas, so
     two renderers raced and whichever ran last won. The drawing is retired
     here; the canvas and its box stay, and hud.css owns the disc's size.
     drawMap() remains on the API as a no-op so any caller still finds it. */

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
        /* 44px floor: this copies the row's icon size, and if that ever
           resolves smaller the button would ship under the touch minimum */
        const sz = Math.max(44, Math.round(r.width));
        btn.style.width = sz + 'px';
        btn.style.height = sz + 'px';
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
    setRoute(points) { route = Array.isArray(points) ? points : null; },
    setRoad(r) {
      if (r && r.halfWidth) road.halfWidth = r.halfWidth;
      if (r && r.length) road.length = r.length;
    },
    drawMap() { /* retired: src/minimap.js owns #dhMapCanvas */ },
    openGarage
  };
})();
