/* ==========================================================================
   Desert Haul — HUD enhancer
   HUD/screens lane. Optional: the HUD itself is pure markup + CSS driven by
   main.js. This file only fills the gaps that markup cannot:

     - the tach readout (main.js prints rpm/10, the dial wants the real rpm)
     - the steering chevrons (steering lives in controls.js, so they drive it
       with the same key events the game already listens for)
     - the camera / settings / sound / reset / fullscreen buttons in the HUD
       (they click the real controls that already exist in the page)

   Nothing here touches the scene, the renderer or the physics.
   ========================================================================== */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const stats = () => window.__STATS || null;

  /* ---- 1. tach readout ------------------------------------------------ */
  const rpmEl = $('dhRpm');
  let shownRpm = -1;
  function tick() {
    const s = stats();
    if (s && s.dbg && typeof s.dbg.rpm === 'number' && rpmEl) {
      const r = Math.round(s.dbg.rpm / 10) * 10;
      if (r !== shownRpm) { shownRpm = r; rpmEl.textContent = r; }
    }
    setTimeout(tick, 90);
  }
  if (rpmEl) tick();

  /* ---- 2. steering chevrons ------------------------------------------- */
  // Chevrons write a flag that controls.js reads, instead of faking key events.
  // A synthesised keydown whose keyup goes missing (finger dragged off the button,
  // pointer capture refused, app backgrounded) leaves a key held down for ever,
  // and the truck then steers itself. A flag cleared by a window-level pointerup,
  // pointercancel, blur and visibilitychange cannot get stuck.
  const chev = window.__chevron = window.__chevron || { l: 0, r: 0 };
  const releaseChevrons = () => {
    chev.l = 0; chev.r = 0;
    for (const id of ['dhLeft', 'dhRight']) { const e = $(id); if (e) e.classList.remove('hit'); }
  };
  for (const [id, side] of [['dhLeft', 'l'], ['dhRight', 'r']]) {
    const el = $(id);
    if (!el) continue;
    const down = (e) => {
      e.preventDefault(); e.stopPropagation();
      el.classList.add('hit');
      chev[side] = 1;
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
    };
    const up = (e) => { e.preventDefault(); e.stopPropagation(); chev[side] = 0; el.classList.remove('hit'); };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  window.addEventListener('pointerup', releaseChevrons);
  window.addEventListener('pointercancel', releaseChevrons);
  window.addEventListener('blur', releaseChevrons);
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseChevrons(); });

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
    sndBtn.classList.toggle('on', m.textContent === '\u00d7');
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
})();
