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
  /* ---- 6d. steering-angle gauge -----------------------------------------
     A slow-manoeuvring aid, not a control and not furniture: it exists only
     while __STATS.slowManoeuvre is true - the integrator's own below-15 km/h
     flag - and is removed from the screen above it rather than dimmed.
     SOURCE: __STATS.steerAngle (radians of wheel rotation) sets the needle,
     __STATS.steerLockDeg sets where the arc ends are, and the 3D wheel reads
     the same steerAngle - so the arc's ends ARE the lock by construction and
     nothing here is tuned against the wheel by eye. The printed number is
     __STATS.roadDeg, degrees at the road wheels.
     Fallbacks, both the same rule rather than a new one: steerLockDeg absent ->
     __STATS.steer (-1..+1, the same ratio); slowManoeuvre absent -> speed < 15. */
  (function steeringGauge() {
    const hudEl = $('hud');
    if (!hudEl || document.getElementById('dhGauge')) return;
    const HALF = Math.PI * 50 / 2;            /* arc length of one half, r=50 */
    /* The ONE inferred number here: used only while __STATS.steerLockDeg is
       absent, i.e. on today's deployed build. When the integrator's lock
       reaches the page the arc and the printed degrees both come from it and
       this constant stops being read. */
    const LOCK_FALLBACK_DEG = 45;
    const wrap = document.createElement('div');
    wrap.id = 'dhGauge';
    wrap.className = 'dh-gauge';
    wrap.setAttribute('aria-hidden', 'true');
    wrap.innerHTML =
      '<svg viewBox="0 0 130 76">' +
        '<path class="dh-gauge__bg" d="M65 16 A50 50 0 0 0 15 66"/>' +
        '<path class="dh-gauge__bg" d="M65 16 A50 50 0 0 1 115 66"/>' +
        '<path class="dh-gauge__fill" id="dhGaugeL" d="M65 16 A50 50 0 0 0 15 66"/>' +
        '<path class="dh-gauge__fill" id="dhGaugeR" d="M65 16 A50 50 0 0 1 115 66"/>' +
        '<line class="dh-gauge__lock" x1="21" y1="66" x2="15" y2="66"/>' +
        '<line class="dh-gauge__lock" x1="109" y1="66" x2="115" y2="66"/>' +
        '<line class="dh-gauge__lock" x1="65" y1="20" x2="65" y2="26"/>' +
        '<line class="dh-gauge__needle" id="dhGaugeN" x1="65" y1="28" x2="65" y2="42"/>' +
        '<text class="dh-gauge__num" id="dhGaugeNum" x="65" y="60">0&#176;</text>' +
      '</svg>';
    hudEl.appendChild(wrap);
    const L = document.getElementById('dhGaugeL'), R = document.getElementById('dhGaugeR');
    const N = document.getElementById('dhGaugeN'), T = document.getElementById('dhGaugeNum');
    [L, R].forEach((p) => { p.style.strokeDasharray = HALF + ' ' + HALF; p.style.strokeDashoffset = HALF; });
    let shown = false, lastTxt = '';
    const frame = () => {
      const s = window.__STATS;
      if (s) {
        const lockRad = (typeof s.steerLockDeg === 'number' && s.steerLockDeg > 0)
          ? s.steerLockDeg * Math.PI / 180 : 0;
        let f = 0;                                   /* -1 .. +1 of the lock */
        if (lockRad > 0 && typeof s.steerAngle === 'number') f = s.steerAngle / lockRad;
        else if (typeof s.steer === 'number') f = s.steer;
        f = Math.max(-1, Math.min(1, f));
        const slow = typeof s.slowManoeuvre === 'boolean'
          ? s.slowManoeuvre
          : (typeof s.speed === 'number' ? s.speed < 15 : false);
        if (slow !== shown) { shown = slow; wrap.classList.toggle('on', slow); }
        if (slow) {
          N.setAttribute('transform', 'rotate(' + (f * 90).toFixed(1) + ',65,66)');
          L.style.strokeDashoffset = (f < 0 ? HALF * (1 + f) : HALF).toFixed(1);
          R.style.strokeDashoffset = (f > 0 ? HALF * (1 - f) : HALF).toFixed(1);
          const deg = typeof s.roadDeg === 'number'
            ? Math.round(s.roadDeg)
            : Math.round(f * (lockRad > 0 ? lockRad : LOCK_FALLBACK_DEG * Math.PI / 180) * 180 / Math.PI);
          const txt = Math.abs(deg) + '\u00b0' + (deg ? (deg > 0 ? ' R' : ' L') : '');
          if (txt !== lastTxt) { T.textContent = txt; lastTxt = txt; }
        }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  })();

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
      index: 0,
      trucks: [
        { brand: 'Moon', badge: 'MOON', model: 'THA 620', engineLabel: '620 hp', engineId: 'heavy' },
        { brand: 'Moon', badge: 'MOON', model: 'THA 440', engineLabel: '440 hp', engineId: 'stock' }
      ]
    },
  };

  function garageData(mode) {
    const live = window.__GARAGE_DATA;
    if (live && live[mode]) return live[mode];
    return GARAGE_FALLBACK[mode];
  }
  function openGarage(mode) {
    const g = window.DesertGarage;
    if (!g || typeof g.open !== 'function') return false;
    const m = 'trucks';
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
