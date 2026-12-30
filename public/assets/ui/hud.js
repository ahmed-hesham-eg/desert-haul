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
      // the face is a 0-25 dial, so the number under it is rpm/100, not raw rpm:
      // 600 rpm prints 6, 1540 prints 15. The raw value contradicted the face.
      const r = Math.round(s.dbg.rpm / 100);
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

  function drawMap() {
    if (!ctx) return;
    const s = stats();
    const S = mapCv.width, cx = S / 2, cy = S / 2, R = S / 2 - 1;
    const ppm = (S / 2) / 80;            // 80 m across the radius: the ground either side shows

    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = '#120f0c'; ctx.fillRect(0, 0, S, S);

    if (s) {
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI + (s.yaw || 0));      // truck heading points up
      ctx.scale(ppm, ppm);
      ctx.translate(-(s.x || 0), -(s.distance || 0));

      // schematic: the asphalt is drawn 1.4x wider than it is so it stays
      // readable at phone size
      const hw = road.halfWidth * 1.9;
      ctx.fillStyle = 'rgba(120,102,76,.92)';
      ctx.fillRect(-hw - 2.6, -80, hw * 2 + 5.2, road.length + 160);
      ctx.fillStyle = 'rgba(196,203,212,1)';
      ctx.fillRect(-hw, -80, hw * 2, road.length + 160);

      ctx.strokeStyle = 'rgba(40,42,46,.45)';
      ctx.lineWidth = 0.7;
      for (let z = 0; z <= road.length; z += 100) {
        ctx.beginPath(); ctx.moveTo(-hw, z); ctx.lineTo(hw, z); ctx.stroke();
      }

      // the route, drawn the way the reference map draws it: one bold red line
      ctx.strokeStyle = 'rgba(226,42,52,.82)';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(0, -80); ctx.lineTo(0, road.length); ctx.stroke();

      ctx.strokeStyle = 'rgba(255,74,61,.9)';
      ctx.lineWidth = 2.4;
      ctx.beginPath(); ctx.moveTo(-hw - 1.5, road.length); ctx.lineTo(hw + 1.5, road.length); ctx.stroke();

      if (route && route.length > 1) {
        ctx.strokeStyle = 'rgba(255,74,61,.9)';
        ctx.lineWidth = 3.6;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(route[0][0], route[0][1]);
        for (let i = 1; i < route.length; i++) ctx.lineTo(route[i][0], route[i][1]);
        ctx.stroke();
      }
    }
    ctx.restore();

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
      // The trip clock is the simulation's, published by the game loop, so the card and the
      // route-complete panel cannot disagree. It used to keep its own wall clock, started on
      // the first HUD frame and never reset, which is how the same run read 2:09 here and
      // 2:03 on the panel. The local clock stays only as a fallback for a page that loads
      // this file without the game.
      const secs = (typeof window.__simSeconds === 'function')
        ? window.__simSeconds()
        : (performance.now() - tripStart) / 1000;
      if (timeEl) timeEl.textContent = fmtTrip(secs * 1000);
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
    const sp = $('spd'), gr = $('gearsel'), bar = $('dhStripBar');   // NOT dhRpm: that is the dial, already /100
    const S = $('dhStripSpd'), R = $('dhStripRpm'), G = $('dhStripGear');
    if (!S || !R || !G) return;
    const sync = () => {
      if (sp && S.textContent !== sp.textContent) S.textContent = sp.textContent;
      // the strip shows a real figure; the dial shows rpm/100 on a 0-25 face. Reading the
      // dial's text here printed '6 RPM'.
      const raw = (window.__STATS && window.__STATS.dbg) ? window.__STATS.dbg.rpm : 0;
      const rt = String(Math.round(raw / 10) * 10);
      if (R.textContent !== rt) R.textContent = rt;
      if (gr) { const on = gr.querySelector('button.on'); const g = on ? on.textContent.trim() : '';
        if (G.textContent !== g) G.textContent = g; }
      const v = (window.__STATS && window.__STATS.dbg) ? window.__STATS.dbg.rpm : 0;
      if (bar) bar.style.setProperty('--rpm-fill', Math.max(0, Math.min(100, v / 2500 * 100)).toFixed(1) + '%');
    };
    setInterval(sync, 120); sync();
  })();

  /* ---- 6. API ---------------------------------------------------------- */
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
    drawMap
  };
})();
