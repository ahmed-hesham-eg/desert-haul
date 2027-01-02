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
  /* CORNER DIALS, from the 30 December measurement of his own frame: centres at 31.0 and 69.0
     percent of width and 97.4 / 96.5 percent of height, radius 2.94 percent of width, ring
     #581616 with brighter passages to #722A31, face #262526, numerals #E9E5E5 at 0.21 to 0.26 of
     the dial diameter, readout 0.120 of the face width, and 29.8 percent of the dial below the
     bottom edge. Screen-fixed, not world-fixed.
     WHAT THE RECORD DID NOT GIVE AND WHAT I CHOSE: the ring's stroke was never separated from his
     JPEG's antialiasing, so the ring is 0.06 of the radius and a full circle; tick marks are not
     in the record, so there are none; his dials were never seen at a standstill, so the needle
     rests at zero on a 240 degree sweep from 7 o'clock; the housing is 0.17 of the radius, the
     eyeball figure in the note. Behind them is what was already there - nothing was moved. */
  (function cornerDials() {
    if (document.getElementById('dhCorners')) return;
    const wrap = document.createElement('div');
    wrap.id = 'dhCorners';
    wrap.setAttribute('aria-hidden', 'true');
    const one = (id, label) =>
      '<div class="dh-corner" id="' + id + '"><svg viewBox="0 0 100 100">' +
        '<circle class="dh-corner__housing" cx="50" cy="50" r="56"/>' +
        '<circle class="dh-corner__ring" cx="50" cy="50" r="47.4"/>' +
        '<circle class="dh-corner__face" cx="50" cy="50" r="44.5"/>' +
        '<line class="dh-corner__needle" x1="50" y1="50" x2="50" y2="26"/>' +
        '<text class="dh-corner__label" x="50" y="32" text-anchor="middle">' + label + '</text>' +
        '<text class="dh-corner__val" x="50" y="70" text-anchor="middle">0</text>' +
      '</svg></div>';
    wrap.innerHTML = one('dhCornerL', 'KM/H') + one('dhCornerR', 'RPM');
    document.body.appendChild(wrap);
    const L = document.querySelector('#dhCornerL .dh-corner__needle');
    const R = document.querySelector('#dhCornerR .dh-corner__needle');
    const LV = document.querySelector('#dhCornerL .dh-corner__val');
    const RV = document.querySelector('#dhCornerR .dh-corner__val');
    const angle = (f) => -120 + 240 * Math.max(0, Math.min(1, f));
    let lastL = null, lastR = null;
    const tick = () => {
      const st = window.__STATS; if (!st) return;
      const kmh = (typeof st.speedKmh === 'number') ? st.speedKmh : Math.abs(st.speed || 0) * 3.6;
      const rpm = st.rpm || 0;
      const al = angle(kmh / 120), ar = angle(rpm / 2500);
      if (L && al !== lastL) { L.setAttribute('transform', 'rotate(' + al.toFixed(1) + ' 50 50)'); lastL = al; }
      if (R && ar !== lastR) { R.setAttribute('transform', 'rotate(' + ar.toFixed(1) + ' 50 50)'); lastR = ar; }
      if (LV) LV.textContent = String(Math.round(kmh));
      if (RV) RV.textContent = String(Math.round(rpm / 100));
    };
    setInterval(tick, 60);   /* the strip's own 60 ms timer, for the same reason: a readout must
                                not be hostage to the renderer */
    tick();
  })();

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
    /* Driven by a 60 ms timer, NOT by requestAnimationFrame. QA caught the
       gauge frozen on a right-turn reading for 1.4 s while the wheel turned
       left: an rAF callback only runs when a frame is produced, so in a heavy
       view the gauge updates at the render rate or slower and shows the
       opposite side of the last one. The strip's own mirror in this file
       already uses setInterval for exactly this reason - a readout must not be
       hostage to the renderer. 60 ms is about 16 Hz: faster than the eye needs,
       slower than the physics, and cheap because every write is guarded. */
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
    };
    /* THE GAUGE SAT ON TOP OF THE WHEEL. Its bottom offset was derived from a
       copy of the wheel's clamp (200 px) while the live wheel is 262 px at
       1280x720, so the arc landed across the rim and inside the left chevron.
       It now measures the wheel and sits above it, whatever the wheel's size -
       a copied constant was the bug, so the constant is gone. */
    const place = () => {
      const w = document.getElementById('wheel');
      if (!w) return;
      const r = w.getBoundingClientRect();
      if (!r.width) return;
      wrap.style.left = r.left + 'px';
      wrap.style.width = r.width + 'px';
      wrap.style.bottom = Math.max(0, Math.round(window.innerHeight - r.top) + 8) + 'px';
    };
    place();
    window.addEventListener('resize', place);
    frame();
    setInterval(() => { place(); frame(); }, 60);
  })();

  /* ---- 6e. end screen ---------------------------------------------------
     The run report, laid out to be read after the fact: what the job paid,
     what it cost in condition, the score, and every fault with the time it
     happened and what caused it. Data in, pixels out - no scoring here and no
     arithmetic the game does not do, so the screen cannot disagree with the
     run it describes.
     SEAM: DesertHud.showEnd(report) - a direct call, and the way the game opens
     this screen. 'dh:run-end' (detail = the report) is an ANNOUNCEMENT for other
     listeners, not the trigger the game relies on; it is heard on both document
     and window because a CustomEvent does not bubble by default and one
     dispatched on document never reaches a window listener.
     Fields read from run.finish(): title (falls back to job),
     payout, net, condition, score, floored, delivered/refused/accepted, and
     faults[{ at|t, kind, cause, detail, cost }]. Nothing is derived and
     anything absent is left out rather than zero-filled, so a missing number
     never reads as a real one. */
  (function endScreen() {
    let root = null, card = null;
    const num = (n, d) => (typeof n === 'number' && isFinite(n))
      ? n.toLocaleString('en-US', { maximumFractionDigits: d == null ? 0 : d }) : null;
    const clock = (t) => {
      if (typeof t === 'number') {
        const m = Math.floor(t / 60), sec = Math.floor(t % 60);
        return m + ':' + (sec < 10 ? '0' : '') + sec;
      }
      return typeof t === 'string' ? t : '';
    };
    const el = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };
    function build() {
      if (root) return;
      root = el('div', 'dh-end');
      root.id = 'dhEnd';
      card = el('div', 'dh-end__card');
      root.appendChild(card);
      root.addEventListener('click', (e) => { if (e.target === root) hide(); });
      document.body.appendChild(root);
    }
    function stat(label, value, cls, sub, unit) {
      if (value == null) return null;
      const w = el('div', 'dh-end__stat' + (cls ? ' ' + cls : ''));
      /* THE UNIT SITS BESIDE THE NUMBER, SMALLER, IN THE SAME ROW: the tiles are a flex
         column, so a unit appended as a sibling would drop onto its own line and change the
         card's height. The number keeps its size and its colour. */
      const row = el('div', 'dh-end__valrow');
      row.appendChild(el('b', null, value));
      if (unit) row.appendChild(el('span', 'dh-end__unit', unit));
      w.appendChild(row);
      w.appendChild(el('em', null, label));
      if (sub) w.appendChild(el('u', 'dh-end__sub', sub));
      return w;
    }
    function show(rep) {
      if (!rep || typeof rep !== 'object') return;
      build();
      card.textContent = '';
      /* Three outcomes, not two. A refused load is a decision; a run that never
         reached the drop is not a refusal and must not say so. The report says
         which with booleans, so the screen branches on those and only falls back
         to the status string. */
      const refused = rep.refused === true;
      const notDelivered = !refused && rep.delivered === false;
      const voidRun = refused || notDelivered;
      /* The outcome comes from the booleans, not from `status`: `status` is the
         mission's state and reads RUNNING while the run is live. Only when the
         report carries none of the three booleans does the string get a say. */
      const known = refused || notDelivered || rep.delivered === true || rep.accepted === true;
      const tag = refused ? 'LOAD REFUSED' : notDelivered ? 'NOT DELIVERED'
        : known ? 'DELIVERED' : String(rep.status || 'RUN OVER');
      const head = el('div', 'dh-end__head');
      // THE COLOUR HAS TO AGREE WITH THE NUMBER BESIDE IT. Green meant success, and a refused
      // load - the player ruined the cargo and still paid the fuel - was reading green next to a
      // red -17.86 LOSS. Three outcomes, three colours: delivered green, not delivered amber,
      // refused red.
      head.appendChild(el('span', 'dh-end__tag dh-end__tag--' + (refused ? 'bad' : notDelivered ? 'warn' : known ? 'ok' : 'ok'), String(tag)));
      const jobName = rep.title != null ? rep.title : rep.job;
      if (jobName != null) head.appendChild(el('span', 'dh-end__job', String(jobName)));
      card.appendChild(head);

      /* A void run pays nothing, and a ruined load can leave the net negative
         because the fuel and the toll were still paid. Both read as red, and a
         negative net is labelled a loss rather than a small payout. */
      const stats = el('div', 'dh-end__stats');
      const money = (n) => (n == null ? null : n.toLocaleString('en-US'));
      const loss = typeof rep.net === 'number' && rep.net < 0;
      const s1 = stat(loss ? 'loss' : 'net', rep.net != null ? money(rep.net) : null,
        (voidRun || loss) ? 'dh-end__stat--bad' : 'dh-end__stat--lead', null, 'EGP');
      /* A payout of 0 needs its denominator: "0 of 145" with the multipliers
         beside it is the difference between "you got nothing" and "you got
         nothing because the cargo was destroyed". Formatted, never multiplied. */
      const mult = (n) => (typeof n === 'number' && isFinite(n) ? String(+n.toFixed(2)) : null);
      const payTxt = rep.payout != null
        ? money(rep.payout) + (rep.payBase != null ? ' of ' + money(rep.payBase) : '') : null;
      const multTxt = [rep.timeFactor != null ? 'time ' + mult(rep.timeFactor) + 'x' : null,
        rep.conditionFactor != null ? 'cargo ' + mult(rep.conditionFactor) + 'x' : null]
        .filter(Boolean).join(' \u00b7 ') || null;
      const s2 = stat('payout', payTxt, null, multTxt, 'EGP');
      /* The condition is the number that explains a short net, so it carries the
         severity: red at zero, amber below half. A run that pays 118 of 235 with
         the cargo at 0 must read as "it paid what survived", not as a screen
         whose numbers disagree. */
      /* `condition` is the report's field, 0-100. `conditionPct` was a name I
         built against before the API was published and does not exist in it;
         it is kept only as a read alias so an older caller still renders. */
      const cond = rep.condition != null ? rep.condition : rep.conditionPct;
      const s3 = stat('condition', cond != null ? num(cond, 1) + '%' : null,
        cond == null ? null : (cond <= 0 ? 'dh-end__stat--bad' : (cond < 50 ? 'dh-end__stat--warn' : null)));
      /* The score is the facts and the payout is the money; the breakdown is
         printed verbatim beside it so a zero payout on a run that was on time
         and full distance reads as one story instead of two. Formatted, never
         summed - the panel does no arithmetic on the game's numbers. */
      const bd = rep.breakdown && typeof rep.breakdown === 'object' ? rep.breakdown : null;
      /* A zero score with a zero breakdown is not a breakdown, it is a void run:
         the note says why and the three zeros beside it would only be noise. */
      const bdZero = !!bd && ['condition', 'time', 'distance']
        .every((k) => bd[k] == null || bd[k] === 0);
      const bdTxt = bd && !(rep.score === 0 && bdZero) ? ['condition', 'time', 'distance']
        .filter((k) => bd[k] != null).map((k) => k + ' ' + num(bd[k])).join(' \u00b7 ') : null;
      const s4 = stat('score', rep.score != null ? num(rep.score) : null);
      [s1, s2, s3, s4].forEach((s) => { if (s) stats.appendChild(s); });
      if (stats.childNodes.length) card.appendChild(stats);
      /* THE BREAKDOWN GETS ITS OWN LINE AT THE CARD'S FULL WIDTH. Inside the score tile it
         had about 140 px, so at 667 it ran off the card and was clipped mid-word; wrapped
         inside the tile it took two cramped lines at every width. On its own line it is one
         line at 844 and 740 and two at 667, all of it inside the card. */
      if (bdTxt) card.appendChild(el('div', 'dh-end__bd', bdTxt));
      /* The note says what happened once, not twice: the tag already carries
         REFUSED / NOT DELIVERED. When the net is negative it says where the
         money went, because a loss with no payout needs an explanation. */
      /* `floored` means the payout came from the 50 percent delivery floor, not
         from the multipliers. Saying so is the difference between a number the
         player can account for and one that looks like arithmetic that failed. */
      if (!voidRun && rep.floored === true) {
        card.appendChild(el('p', 'dh-end__note dh-end__note--dim', 'Payout at the minimum delivery rate.'));
      }
      /* THE REASON IS THE MODEL'S SENTENCE, NOT THE PANEL'S GUESS. A refusal has
         four causes - cargo ruined, too slow, both, never arrived - and only the
         report knows which; composing one from `condition` told late drivers
         their cargo was at fault when it was untouched. `scoreNote` is printed
         verbatim when the report carries it. */
      if (rep.scoreNote) {
        card.appendChild(el('p', 'dh-end__note', String(rep.scoreNote)));
      } else if (voidRun) {
        const tolls = typeof rep.tolls === 'number' ? rep.tolls : 0;
        const why = loss
          ? (tolls > 0 ? ' - the fuel and the toll were still paid.' : ' - the fuel was still paid.')
          : ' - nothing was paid for this run.';
        card.appendChild(el('p', 'dh-end__note',
          (refused ? 'Load refused' : 'Not delivered') + why));
      }

      const faults = Array.isArray(rep.faults) ? rep.faults : [];
      /* A log, not a charge sheet: the run's own start and its delivery are
         rows in it, and calling all three "faults" told a clean driver they had
         committed three. The header counts the rows; the count of rows that
         actually cost something is the number that answers "did I damage it",
         and it only appears when it is smaller than the log. Counting rows is
         not arithmetic on the game's numbers. */
      const fl = el('div', 'dh-end__faults');
      const fh = el('div', 'dh-end__fh');
      /* The count comes from the report's own tally when it carries one: a
         header that counts rows the panel never received is the same defect as
         a payout that ignores its own floor. */
      const fc = rep.faultCounts && typeof rep.faultCounts === 'object' ? rep.faultCounts : null;
      const total = fc && typeof fc.total === 'number' ? fc.total : faults.length;
      fh.appendChild(el('span', null, 'log'));
      fh.appendChild(el('b', null, String(total)));
      fh.appendChild(el('span', null, total === 1 ? ' entry' : ' entries'));
      if (total > faults.length) {
        fh.appendChild(el('span', 'dh-end__fhcost',
          'showing ' + faults.length + ' of ' + total));
      }
      /* `faultCounts.withDamage` counts rows whose RAW damage was non-zero, which
         is not the same as rows that cost anything: once the cargo is gone every
         later hit costs 0 and still hit something. The panel printed its own
         cost-based count and called it damage - it now prints the report's. */
      const costRows = fc && typeof fc.withDamage === 'number' ? fc.withDamage : faults.filter((f) => {
        const c = f.cost != null ? f.cost : f.delta;
        return typeof c === 'number' && c !== 0;
      }).length;
      /* `cost` is condition damage, so this count says damage and nothing else.
         A missed deadline costs pay, not condition, and the screen has no field
         that would let it claim otherwise - so at zero the header says nothing
         rather than "nothing cost you", which would be a claim it cannot make. */
      if (costRows > 0) {
        fh.appendChild(el('span', 'dh-end__fhcost', ', ' + costRows + ' with damage'));
      }
      fl.appendChild(fh);
      if (!faults.length) {
        fl.appendChild(el('p', 'dh-end__none', 'clean run - nothing logged'));
      } else {
        const ul = el('ul', 'dh-end__list');
        faults.forEach((f) => {
          const li = el('li', 'dh-end__row');
          /* The loop's row is { at, kind, cause, detail, cost }; the older shape
             was { t, kind, desc, delta }. Both are read, so the screen does not
             have to be edited when the field names settle. */
          const at = f.at != null ? f.at : f.t;
          const cause = f.cause != null ? String(f.cause) : String(f.desc || '');
          const detail = f.detail ? String(f.detail) : '';
          const cost = f.cost != null ? f.cost : f.delta;
          li.appendChild(el('time', null, clock(at)));
          li.appendChild(el('i', 'dh-end__kind dh-end__kind--' + String(f.kind || 'x').toLowerCase(), String(f.kind || '')));
          li.appendChild(el('span', 'dh-end__desc', detail ? cause + ' (' + detail + ')' : cause));
          /* a zero cost is not information - START and DELIVERY carry one */
          if (cost != null && cost !== '' && !(typeof cost === 'number' && cost === 0)) {
            /* `cost` is CONDITION LOST, so it is damage and it reads negative: a destroyed
               load was showing "+100" next to the row that ruined it. */
            const d = typeof cost === 'number' ? (cost === 0 ? '0' : '-' + num(Math.abs(cost), 1)) : String(cost);
            li.appendChild(el('b', 'dh-end__delta', d));
          } else if (f.raw != null && typeof f.raw === 'number' && f.raw !== 0) {
            /* A hit after the cargo was already gone has cost 0 and a real raw
               figure. "-0" would be a lie and nothing hides the hit, so the raw
               number goes in dim: the hit happened, and it cost nothing because
               there was nothing left to take. */
            li.appendChild(el('b', 'dh-end__raw', num(f.raw) + ' raw'));
          }
          ul.appendChild(li);
        });
        fl.appendChild(ul);
      }
      card.appendChild(fl);
      /* CONTINUE USED TO ONLY HIDE THE CARD, which left the player on the title screen with no
         way to the board at all: #done is never displayed, so its Drive it again / Next job
         buttons are unreachable, and the start screen's Jobs button is gone. Measured: click
         CONTINUE -> end card hidden, #done display none, #start class "on", jobsOpen false.
         It now hands the next step to the game as well as closing itself. Two paths, because a
         documented seam is not a wired seam: the event, and a direct call if the game left one. */
      const go = el('button', 'dh-end__go', 'CONTINUE');
      go.type = 'button';
      go.addEventListener('click', () => {
        hide();
        try { document.dispatchEvent(new CustomEvent('dh:end-continue')); } catch (_) {}
        try { if (typeof window.__afterRun === 'function') window.__afterRun(); } catch (_) {}
      });
      card.appendChild(go);
      root.classList.add('on');
    }
    function hide() { if (root) root.classList.remove('on'); }
    /* Bound twice on purpose: immediately, so a caller in the same tick as this
       script can use it, and again on the next tick, because hud.js assigns
       window.DesertHud itself further down this file and that assignment drops
       anything hung on the earlier object. */
    const bindEnd = () => {
      const api = window.DesertHud = window.DesertHud || {};
      api.showEnd = show;
      api.hideEnd = hide;
      api.isEndOpen = () => !!(root && root.classList.contains('on'));
    };
    bindEnd();
    /* The microtask lands after this whole file has run - including hud.js's own
       window.DesertHud assignment - and before the next <script> tag, so a page
       that calls showEnd in its own inline script straight after this one works.
       The timeout is the belt for anything queued later still. */
    if (typeof queueMicrotask === 'function') queueMicrotask(bindEnd);
    setTimeout(bindEnd, 0);
    const onRunEnd = (e) => show(e && e.detail);
    document.addEventListener('dh:run-end', onRunEnd);
    window.addEventListener('dh:run-end', onRunEnd);
  })();

  /* ---- 6f. job board -----------------------------------------------------
     Three rows, one detail card, one green commit. The board renders what
     JobBoard.offer() hands it and derives nothing: every figure on screen is a
     field, formatted, and the only arithmetic is picking which one is loud.
     Seam: DesertJobs.open(jobs, { returnTo, clock }), DesertJobs.close(), and
     one 'dhjobs:pick' event carrying { id, weightT } - the weight rides along
     so main can put the load on the truck without looking the job up again.
     `clock` is the caller's formatter (src/run.js's formatClock); the local one
     below is a fallback for the harness only, never the two-lane answer. */
  (function jobBoard() {
    let root = null, listEl = null, cardEl = null;
    let jobs = [], sel = 0, returnTo = 'start', clockFn = null;
    const el = (tag, cls, text) => {
      const e = document.createElement(tag);
      if (cls) e.className = cls;
      if (text != null) e.textContent = text;
      return e;
    };
    const fmtClock = (sec) => {
      if (typeof clockFn === 'function') return clockFn(sec);
      const n = Math.max(0, Math.round(Number(sec) || 0));
      const m = Math.floor(n / 60), r = n % 60;
      return m + ':' + (r < 10 ? '0' : '') + r;
    };
    const cr = (n) => (typeof n === 'number' ? n.toLocaleString('en-US', { maximumFractionDigits: 0 }) : String(n == null ? '' : n));
    function build() {
      if (root) return;
      root = el('div', 'dh-jobs');
      root.id = 'dhJobs';
      const head = el('div', 'dh-jobs__head');
      const back = el('button', 'dh-jobs__back', 'BACK');
      back.type = 'button';
      back.addEventListener('click', close);
      head.appendChild(back);
      head.appendChild(el('h2', 'dh-jobs__title', 'JOBS'));
      /* the shop's only way in: the board is the one route that exists, so it
         gets one button rather than a second entry point somewhere else */
      const shop = el('button', 'dh-jobs__shop', 'SHOP');
      shop.type = 'button';
      shop.addEventListener('click', () => {
        if (window.DesertGarage && window.DesertGarage.open) {
          close();
          window.DesertGarage.open('shop');
        }
      });
      head.appendChild(shop);
      root.appendChild(head);
      const body = el('div', 'dh-jobs__body');
      listEl = el('div', 'dh-jobs__list');
      cardEl = el('div', 'dh-jobs__card');
      body.appendChild(listEl);
      body.appendChild(cardEl);
      root.appendChild(body);
      document.body.appendChild(root);
    }
    function row(job, i) {
      const b = el('button', 'dh-jobs__row' + (i === sel ? ' on' : ''));
      b.type = 'button';
      b.dataset.i = String(i);
      const bar = el('i', 'dh-jobs__bar');
      if (job.toll) bar.classList.add('dh-jobs__bar--toll');
      b.appendChild(bar);
      const name = el('span', 'dh-jobs__name', String(job.title || '').toUpperCase());
      const sub = el('em', null, cr(job.weightT) + ' t \u00b7 ' + (job.payPerTonne != null ? Number(job.payPerTonne).toFixed(1) : '-') + ' EGP/t');
      name.appendChild(sub);
      b.appendChild(name);
      const pay = el('b', 'dh-jobs__pay', cr(job.pay));
      pay.appendChild(el('i', null, 'EGP'));
      b.appendChild(pay);
      b.appendChild(el('time', 'dh-jobs__dl', fmtClock(job.deadlineSec)));
      b.addEventListener('click', () => { sel = i; paint(); });
      return b;
    }
    function field(label, value, cls, note) {
      const r = el('div', 'dh-jobs__field');
      r.appendChild(el('i', null, label));
      const b = el('b', cls || null, value);
      if (note) b.appendChild(el('em', null, note));
      r.appendChild(b);
      return r;
    }
    function paint() {
      if (!root) return;
      listEl.textContent = '';
      cardEl.textContent = '';
      if (!jobs.length) {
        listEl.appendChild(el('p', 'dh-jobs__empty', 'NO JOBS ON THE BOARD'));
        return;
      }
      jobs.forEach((j, i) => listEl.appendChild(row(j, i)));
      const job = jobs[Math.max(0, Math.min(sel, jobs.length - 1))];
      const head = el('div', 'dh-jobs__chead');
      const nm = el('div', 'dh-jobs__cname');
      nm.appendChild(el('b', null, String(job.title || '')));
      nm.appendChild(el('i', null, 'JOB ' + (sel + 1) + ' OF ' + jobs.length));
      head.appendChild(nm);
      cardEl.appendChild(head);
      const rows = el('div', 'dh-jobs__fields');
      rows.appendChild(field('CARGO', cr(job.weightT) + ' t ' + String(job.cargo || '').toLowerCase()));
      rows.appendChild(field('DEADLINE', fmtClock(job.deadlineSec), null,
        job.targetKmh ? Math.round(job.targetKmh) + ' km/h average' : null));
      rows.appendChild(field('PAY', cr(job.pay) + ' EGP'));
      rows.appendChild(field('TOLL', job.toll ? cr(job.toll) + ' EGP' : 'none', job.toll ? 'dh-jobs__toll' : 'dh-jobs__dim'));
      rows.appendChild(field('PAY PER TONNE', (job.payPerTonne != null ? Number(job.payPerTonne).toFixed(1) : '-') + ' EGP'));
      cardEl.appendChild(rows);
      if (job.note) cardEl.appendChild(el('p', 'dh-jobs__note', String(job.note)));
      const go = el('button', 'dh-jobs__go', 'TAKE JOB');
      go.type = 'button';
      go.addEventListener('click', () => {
        document.dispatchEvent(new CustomEvent('dhjobs:pick', { detail: { id: job.id, weightT: job.weightT } }));
      });
      cardEl.appendChild(go);
    }
    function open(js, opts) {
      build();
      jobs = Array.isArray(js) ? js : [];
      sel = 0;
      opts = opts || {};
      returnTo = opts.returnTo === 'done' ? 'done' : 'start';
      clockFn = typeof opts.clock === 'function' ? opts.clock : null;
      paint();
      document.body.classList.add('dh-jobs-open');
      root.classList.add('on');
      return true;
    }
    function close() {
      if (!root) return false;
      root.classList.remove('on');
      document.body.classList.remove('dh-jobs-open');
      document.dispatchEvent(new CustomEvent('dhjobs:closed', { detail: { returnTo: returnTo } }));
      return true;
    }
    window.DesertJobs = { open: open, close: close, isOpen: () => !!(root && root.classList.contains('on')) };
    document.addEventListener('keydown', (e) => {
      if (!root || !root.classList.contains('on')) return;
      if (e.key === 'Escape') { close(); return; }
      /* Space is the handbrake in the driving controls, so a focused row would
         otherwise do nothing on the key a button is supposed to answer to.
         Enter already works because the row is a real button. */
      if (e.key === ' ' || e.key === 'Spacebar') {
        const row = e.target && e.target.closest ? e.target.closest('.dh-jobs__row') : null;
        if (row) { e.preventDefault(); e.stopPropagation(); sel = Number(row.dataset.i) || 0; paint(); }
      }
    }, true);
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
    const m = mode === 'shop' ? 'shop' : 'trucks';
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
      btn.dataset.garage = 'shop';
      btn.setAttribute('aria-label', 'shop');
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
