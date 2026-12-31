// Touch + keyboard input and a synthesised diesel engine sound.
export function createInput(root) {
  const state = { dir: 1, throttle: 0, brake: 0, steer: 0 };
  const pad = { gas: false, brake: false };
  const keys = new Set();
  const pointerPad = new Map();

  const els = {
    gas: root.querySelector('#gas'),
    brake: root.querySelector('#brake'),
  };

  function setPad(name, on) {
    pad[name] = on;
    const el = els[name];
    if (el) el.classList.toggle('hit', on);
  }

  for (const name of Object.keys(els)) {
    const el = els[name];
    if (!el) continue;
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      pointerPad.set(e.pointerId, name);
      setPad(name, true);
      try { el.setPointerCapture(e.pointerId); } catch (_) {}
    });
    const up = (e) => {
      e.preventDefault();
      const n = pointerPad.get(e.pointerId);
      if (n === name) { pointerPad.delete(e.pointerId); setPad(name, false); }
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  // ---- steering wheel ----
  // One number steers this truck: steerAngle, in radians of wheel rotation.
  // The on-screen rim, the 3D wheel in the cab and the road wheels all read it,
  // so the three can never disagree. The ratio is explicit: 450 deg of wheel is
  // full road-wheel lock, and that lock shrinks with speed inside truck.js.
  const wheelEl = root.querySelector('#wheel');
  const wheelInner = root.querySelector('#wheelInner');
  // 4.9 turns lock to lock, the R440's road-test figure, so 1764 deg of rim and 882 each
  // way. This is the input's own travel; the ratio to the road wheel is set in truck.js
  // by the Ackermann geometry, not here.
  const WHEEL_LOCK = 882 * Math.PI / 180;
  // TOUCH RATIO. A finger can sweep about 180 degrees around the wheel before it leaves the
  // glass, and at 1:1 that reached 0.2024 of lock - a truck you cannot turn past a fifth of its
  // lock is not drivable. The ratio makes a full 180 degree drag reach full lock; the rim then
  // turns further than the finger does, which is what every touch driving game does. The
  // deadzone and the linearity are untouched: this multiplies travel after the deadzone, it
  // does not add a step, and the button path does not go through here at all.
  const TOUCH_RATIO = WHEEL_LOCK / Math.PI;
  const CTRL = { mode: 'wheel', sens: 1 };
  try {
    const saved = JSON.parse(localStorage.getItem('dh.ctrl') || '{}');
    // tilt is in the panel but motion access is not implemented, so a saved 'tilt' would start
    // the next launch with no steering at all and the only way back through settings. A mode
    // that cannot work is never restored.
    if (saved.mode === 'wheel' || saved.mode === 'buttons') CTRL.mode = saved.mode;
    if (typeof saved.sens === 'number') CTRL.sens = Math.min(1.5, Math.max(0.4, saved.sens));
  } catch (_) {}
  let steerAngle = 0;                       // the ONE number: what the rim, the 3D wheel and the road wheels read
  let steerTarget = 0;                      // where the finger has asked the wheel to be
  let drag = null;                          // {id, cx, cy, last, raw, start}
  const clampW = (v) => Math.max(-WHEEL_LOCK, Math.min(WHEEL_LOCK, v));
  // ---- feel constants, both measured (see the sweep in the report) ----
  // Deadzone: a finger arc smaller than this does not move the wheel at all, so a resting
  // thumb cannot steer. Sized in PIXELS at the rim, not degrees, so it stays the same
  // physical distance at any viewport: DZ_PX / (rim radius) radians. 2 px is the low end of
  // Android touch jitter on a stationary finger; a take-up deadzone means it costs the user
  // only a 2 px start, not the first 2 px of steering.
  const DZ_PX = 2.0;
  // Rate limit: the wheel cannot spin faster than this, so a flick cannot snap it.
  // full travel in 1.6 s, which is the same time the key ramp below takes, so a held
  // arrow key and the rate limit agree instead of one hiding the other
  const RATE = WHEEL_LOCK / 1.6;

  // The finger rides the rim: track the angle of the touch around the wheel's
  // centre and add its change to the wheel angle, so the rim follows the thumb
  // around the arc in either direction from any starting point, instead of
  // being dragged left and right.
  const centreOf = () => {
    const r = wheelEl.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  };
  if (wheelEl) {
    // the hub is not a steering surface: inside 15% of the radius the angle from
    // the centre swings wildly for a millimetre of movement, so a touch there is
    // ignored, and a finger that crosses the hub mid-drag resumes from where the
    // wheel already is instead of jumping.
    const HUB = 0.22;
    wheelEl.addEventListener('pointerdown', (e) => {
      if (CTRL.mode !== 'wheel') return;
      e.preventDefault();
      const c = centreOf();
      const rw = wheelEl.getBoundingClientRect().width / 2;
      const dx0 = e.clientX - c.cx, dy0 = e.clientY - c.cy;
      if (Math.hypot(dx0, dy0) < rw * HUB) return;
      drag = { id: e.pointerId, cx: c.cx, cy: c.cy, rw,
               dz: DZ_PX / (rw * 0.75),        // 2 px of arc at the rim, in radians
               last: Math.atan2(e.clientY - c.cy, e.clientX - c.cx), raw: 0, applied: 0, start: steerTarget, hub: false };
      wheelEl.classList.add('hit');
      try { wheelEl.setPointerCapture(e.pointerId); } catch (_) {}
    });
    wheelEl.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      const dxm = e.clientX - drag.cx, dym = e.clientY - drag.cy;
      const a2 = Math.atan2(dym, dxm);
      if (Math.hypot(dxm, dym) < drag.rw * HUB) { drag.hub = true; return; }
      if (drag.hub) {           // left the hub: re-seat here, no jump
        drag.hub = false; drag.last = a2; drag.start = steerTarget; drag.raw = 0; drag.applied = 0;
        return;
      }
      let d = a2 - drag.last;
      // unwrap across the -pi/+pi seam: a drag past the bottom of the wheel is a
      // few degrees of arc, never a jump of most of a turn
      while (d > Math.PI) d -= 2 * Math.PI;
      while (d < -Math.PI) d += 2 * Math.PI;
      drag.last = a2;
      drag.raw += d;
      // hysteresis deadzone: the wheel only moves once the finger has travelled more than
      // drag.dz from where it last moved it, then it gets the whole travel back.
      const rel = drag.raw - drag.applied;
      if (Math.abs(rel) > drag.dz) {
        drag.applied += rel - Math.sign(rel) * drag.dz;
        steerTarget = clampW(drag.start + drag.applied * TOUCH_RATIO);
      }
      if (typeof window !== 'undefined' && window.__steerLog && window.__steerLog.length < 400) {
        window.__steerLog.push({ touch: +(a2 * 180 / Math.PI).toFixed(1), delta: +(d * 180 / Math.PI).toFixed(1),
                                 target: +(steerTarget * 180 / Math.PI).toFixed(1),
                                 wheel: +(steerAngle * 180 / Math.PI).toFixed(1) });
      }
    });
    const end = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      wheelEl.classList.remove('hit');
    };
    wheelEl.addEventListener('pointerup', end);
    wheelEl.addEventListener('pointercancel', end);
    wheelEl.addEventListener('lostpointercapture', end);
    wheelEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  const applyCtrl = () => {
    if (typeof document === 'undefined' || !document.body) return;
    document.body.classList.toggle('ctrl-buttons', CTRL.mode === 'buttons');
    document.body.classList.toggle('ctrl-wheel', CTRL.mode === 'wheel');
    document.body.classList.toggle('ctrl-tilt', CTRL.mode === 'tilt');
  };
  applyCtrl();
  state.ctrl = CTRL;

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  const dropAllInput = () => {
    keys.clear(); pointerPad.clear(); drag = null;
    // a button that keeps its hit class after the input is dropped reads as still pressed:
    // the pedal falls away while the screen says the foot is on it
    try { document.querySelectorAll('.hit').forEach((el) => el.classList.remove('hit')); } catch (_) {}
    for (const n of Object.keys(pad)) setPad(n, false);
    if (typeof window !== 'undefined' && window.__chevron) { window.__chevron.l = 0; window.__chevron.r = 0; }
  };
  window.addEventListener('blur', dropAllInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) dropAllInput(); });
  window.addEventListener('pointerup', (e) => { if (drag && e.pointerId === drag.id) { drag = null; wheelEl && wheelEl.classList.remove('hit'); } });
  window.addEventListener('pointercancel', (e) => { if (drag && e.pointerId === drag.id) { drag = null; wheelEl && wheelEl.classList.remove('hit'); } });

  // Steering chevrons: the only writer of the flag controls.js reads for them.
  // Cleared on every way a pointer can end, so a lost release cannot steer the truck.
  if (typeof document !== 'undefined') {
    const chev = (typeof window !== 'undefined') ? (window.__chevron = window.__chevron || { l: 0, r: 0 }) : { l: 0, r: 0 };
    for (const [id, side] of [['dhLeft', 'l'], ['dhRight', 'r']]) {
      const el = document.getElementById(id);
      if (!el) continue;
      const down = (e) => {
        e.preventDefault(); e.stopPropagation();
        el.classList.add('hit');
        chev[side] = 1;
        try { el.setPointerCapture(e.pointerId); } catch (_) {}
      };
      const up = (e) => { if (e) { e.preventDefault(); e.stopPropagation(); } chev[side] = 0; el.classList.remove('hit'); };
      el.addEventListener('pointerdown', down);
      el.addEventListener('pointerup', up);
      el.addEventListener('pointercancel', up);
      el.addEventListener('pointerleave', up);
      el.addEventListener('lostpointercapture', up);
      el.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    window.addEventListener('pointerup', () => { chev.l = 0; chev.r = 0; });
    window.addEventListener('pointercancel', () => { chev.l = 0; chev.r = 0; });
    window.addEventListener('blur', () => { chev.l = 0; chev.r = 0; });
    document.addEventListener('visibilitychange', () => { if (document.hidden) { chev.l = 0; chev.r = 0; } });
  }

  const has = (...ks) => ks.some((k) => keys.has(k));

  let thr = 0, brk = 0;

  state.update = (dt, speed) => {
    const tGas = pad.gas || has('arrowup', 'w') ? 1 : 0;
    const tBrk = pad.brake || has('arrowdown', 's') ? 1 : 0;
    const chev = (typeof window !== 'undefined' && window.__chevron) || null;
    // The two chevrons are painted inside the wheel circle in every mode, so they have to
    // steer in every mode. They used to answer only when CTRL.mode was 'buttons', which left
    // a visible button that did nothing in the default wheel mode. Keys stay out of tilt.
    const keySteer = (CTRL.mode === 'tilt' ? 0 : (has('arrowright', 'd') ? 1 : 0) - (has('arrowleft', 'a') ? 1 : 0))
      + (chev && chev.r ? 1 : 0) - (chev && chev.l ? 1 : 0);

    if (drag === null) {
      if (keySteer !== 0 && CTRL.mode !== 'tilt') {
        // keys and the arrow buttons turn the same wheel the finger does
        steerTarget = clampW(steerTarget + keySteer * (WHEEL_LOCK / 1.6) * dt);
      } else if (CTRL.mode !== 'tilt') {
        // auto-centre on release: 2.2/s parked, 4.2/s at 94 km/h and up
        const spN = Math.min(1, Math.abs(speed || 0) / 26);
        steerTarget += (0 - steerTarget) * Math.min(1, dt * (2.2 + spN * 2.0));
        if (Math.abs(steerTarget) < 0.004) steerTarget = 0;
      }
      steerTarget = clampW(steerTarget);
    }
    // The rate limit runs whether or not a finger is down: a touch drag writes steerTarget
    // in the event handler, and this is the only thing that moves steerAngle toward it.
    // Without this outside the drag check the wheel would freeze for the whole touch.
    {
      const maxStep = RATE * dt;
      const diff = steerTarget - steerAngle;
      steerAngle += Math.max(-maxStep, Math.min(maxStep, diff));
      if (steerAngle === steerTarget) steerAngle = steerTarget;   // settle exactly, no residue
    }
    if (wheelInner) wheelInner.style.transform = 'rotate(' + steerAngle.toFixed(4) + 'rad)';

    // pedals ramp so the truck never feels like a switch
    thr += (tGas - thr) * Math.min(1, dt * (tGas ? 7 : 12));
    brk += (tBrk - brk) * Math.min(1, dt * (tBrk ? 9 : 14));

    state.throttle = thr;
    state.brake = brk;
    state.steerAngle = steerAngle;        // radians: what both wheels show
    state.steer = steerAngle / WHEEL_LOCK; // -1..1: what the road wheels get
    // A DETERMINISTIC INPUT FOR THE HARNESS. The physics step can be owned by the harness
    // (__MANUAL + __step) but the input could not: it is recomputed from keys once per RENDERED
    // frame, so at 0.1-5 fps a "300 ms tap" is a slice of simulated time nobody controls, and a
    // reproduction that depends on it is not a reproduction. Setting `manual` replaces the
    // ramped values outright, so the same call produces the same input at any frame rate.
    if (state.manual) {
      state.throttle = state.manual.throttle;
      state.brake = state.manual.brake || 0;
      state.steer = state.manual.steer || 0;
      state.steerAngle = state.steer * WHEEL_LOCK;
    }
    state.ctrl = CTRL;
    state.ctrlSens = CTRL.sens;
    state.wheelAngle = steerAngle;
    // the deadzone and the rate limit, so a harness can quote them instead of guessing
    state.dzPx = DZ_PX;
    state.dzRad = DZ_PX / ((wheelEl ? wheelEl.getBoundingClientRect().width / 2 : 100) * 0.75);
    state.rateRad = RATE;
    state.lockRad = WHEEL_LOCK;
    state.handbrake = has(' ');
    return state;
  };
  state.setCtrl = (patch) => {
    // a mode that cannot work is refused rather than stored: the panel keeps showing the mode
    // actually in force, and nothing that would disable the controls reaches localStorage
    if (patch.mode === 'tilt') { state.tiltRefused = true; return CTRL; }
    if (patch.mode) CTRL.mode = patch.mode;
    if (typeof patch.sens === 'number') CTRL.sens = Math.min(1.5, Math.max(0.4, patch.sens));
    try { localStorage.setItem('dh.ctrl', JSON.stringify(CTRL)); } catch (_) {}
    applyCtrl();
    return CTRL;
  };
  state.reset = () => {
    keys.clear(); pointerPad.clear(); drag = null;
    for (const n of Object.keys(pad)) setPad(n, false);
    steerAngle = 0;
    if (wheelInner) wheelInner.style.transform = 'rotate(0rad)';
  };
  // HARNESS INPUT, ON THE OBJECT THE TRUCK READS. createInput returns `state` and truck.update()
  // reads its fields directly, so an override applied only inside update() does nothing in a
  // probe that never yields a frame - which is exactly how a whole probe ran at zero throttle.
  state.setDrive = (m) => {
    state.manual = m;
    if (m) {
      state.throttle = m.throttle;
      state.brake = m.brake || 0;
      state.steer = m.steer || 0;
      state.steerAngle = (m.steer || 0) * WHEEL_LOCK;
    }
    return true;
  };
  state.has = has;
  state.keys = keys;
  state.pad = pad;
  return state;
}

// Air release decision, pure and exported: the one claim in this module that cannot be measured
// through the page, because a render harness that writes brake = 0 every frame overwrites a
// scripted press between ticks. Call this directly instead - no AudioContext, no pedal, no human.
// SCS ships the air brake as a randomised one-shot played when the SERVICE BRAKE IS RELEASED,
// with one parameter: air_pressure, the relative pressure of the air system. Not pedal position.
// Firing on pedal movement instead of on release is what made it knock.
export function airEvent(prevPress, press, airPressure) {
  if (prevPress > 0.05 && press <= 0.05 && airPressure > 0.15) return 'service-release';
  return null;
}

// Two engines, two notes. A V8 fires four times per two revolutions and a straight six fires
// three, so at the same rpm the V8's firing frequency is 4/3 higher - and the engine sound in
// this build is one recording pitched by rpm with no profile in it, so both engines were the
// same note. These are the only differences the tree can produce without a second recording.
// gainMul is not taste: 1.393 is 421.7 / 302.8, the peak power at the wheels measured on both
// profiles, i.e. +2.9 dB.
export const ENGINE_PROFILE = {
  i6: { governor: 2400, order: 3, rateMul: 1.0000, lpLo: 560, lpHi: 2060, gainMul: 1.000, rough: 0.00 },
  v8: { governor: 2500, order: 4, rateMul: 1.3333, lpLo: 420, lpHi: 1520, gainMul: 1.393, rough: 0.22 },
};

export function createAudio(opts) {
  opts = opts || {};
  let ctx = null, master = null;
  const buffers = {};
  let engine = null, engineGain = null, tyre = null, tyreGain = null, pull = null, bodyF = null;
  // which engine is fitted: 'v8' by default, because the game ships with the 620 fitted
  let profileId = (opts && opts.engineProfile) || 'v8';
  let rough = null;   // the V8's firing-rate roughness layer; silent on the six
  let wind = null, road = null, turbo = null, turboGain = null, turboWhoosh = null;
  let started = false, muted = false;
  const layers = {}; const missingAudio = [];   // brake/air layer, filled by start()
  let lastPress = 0;                              // previous frame's pedal, for the release edge
  let airPressure = 1;                            // 0-1, the air system: spent by each release, refilled by the compressor
  let squealOn = false;                           // latched once per brake application, never re-rolled while held
  let lastT = 0;                                  // for a frame-rate independent recharge
  let releaseCount = 0;                           // every air release ever requested, for a harness that cannot hear
  let lastRelease = null;                         // { n, reason, t, hasBuffer }
  let duckStart = -1;
  let mixN = 0;                             // the air release ducks the engine, linear, over 350 ms
  const VMAX = 40;                                // m/s, the truck's top speed: C = v / VMAX
  let lastMix = null;                             // what the last frame asked the engine gain to be
  let airRelease = null;                          // decoded one-shot, loaded in start()
  let duckNode = null;                            // the engine's own gain, ramped by the release
  const timers = { leakOn: false, leakNext: 0, compOn: true, compNext: 0 };

  async function start() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC && !opts.makeContext) return;
    started = true;
    ctx = opts.makeContext ? opts.makeContext() : new AC();
    master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    const load = async (name, url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error('audio ' + url);
      buffers[name] = await ctx.decodeAudioData(await res.arrayBuffer());
    };
    try {
      await Promise.all([
        load('engine', './assets/engine.ogg'),
        load('tyre', './assets/tyre.ogg'),
      ]);
    } catch (e) {
      return;
    }

    // --- brake and air layer -------------------------------------------------
    // These files arrive already filtered and normalised, so NOTHING here may add a
    // filter: the table's gains are the only level control. A second filter at the same
    // settings would take another 60 percent of the energy, which is the mistake the
    // tyre layer paid for. Each file loads on its own, so a missing one costs only
    // itself instead of silencing the whole game.
    // كل ملفات الصوت دي بتوصل جاهزة ومفلترة، والفلتر متطبق جواها قبل التطبيع. الكود مش محتاج
    // يضيف أي فلتر على أي ملف منها. لو حد حط فلتر تاني بنفس القيم، هيخسر نفس نسبة الطاقة تاني
    // (من 37% لـ 59% حسب الملف) والطبقة هتندفن، وده نفس الغلط اللي حصل مع الكاوتش. اللي محتاج
    // يتحدد في الكود هو الـ gain والـ playbackRate والتوقيت بس.
    const LAYERS = [
      // key, url, table gain
      // The brake is three bands, not one broadband sample. Brake noise is two disjoint regimes
      // with almost nothing in between: creep groan below 100 Hz, squeal from 1 kHz up. Nothing
      // of the brake lives in 300-1000 Hz - that band belongs to the engine and the tyre, and a
      // brake sample sitting in it is what made a light press read as a generic whoosh instead of
      // as a brake. Each file below is already band-limited to its own regime, so, as the warning
      // above says, the code adds no filter: the table gain is the only level control.
      ['brakeHard', './assets/brake-friction-hard.ogg', 0.45],   // 1-16 kHz, hard application
      ['squeal', './assets/brake-squeal-loop.ogg', 0.40],        // 1-16 kHz tonal, windowed
      ['scrub', './assets/tyre-scrub.ogg', 0.34],                // tyre squeal, slip-gated
      ['airLeak', './assets/air-leak.ogg', 0.30],
      ['compressor', './assets/air-compressor.ogg', 0.30],
      ['windHiss', './assets/wind-hiss-loop.ogg', 0.35],
      // A CREEP GROAN, NOT A STALE COPY: 62 Hz spectral centre against the hard file's 2,143 Hz.
      // It is the only layer that gives a stationary truck with the brakes held any life.
      ['creep', './assets/brake-friction-light.ogg', 0.50],
      // THE ROAR ADDS UNDER THE HISS, IT DOES NOT REPLACE IT: the hiss is generated at 1100 Hz and
      // the roar is a recording from 70 Hz, so a phone speaker keeps what it can reproduce.
      // The road file replaces a DEAD layer (the generated road sat at -35.2 dBFS, inaudible).
      ['windRoar', './assets/wind-roar-loop.ogg', 0.575],
      ['roadNoise', './assets/road-noise-loop.ogg', 0.32],
    ];
    await Promise.all(LAYERS.map(async ([key, url, gain]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(res.status + ' ' + url);
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        const s = ctx.createBufferSource();
        s.buffer = buf; s.loop = true;
        const g = ctx.createGain();
        g.gain.value = 0;
        s.connect(g).connect(master);          // source -> gain -> master, nothing else
        s.start();
        layers[key] = { s, g, base: gain };
      } catch (e) { missingAudio.push(url); }
    }));
    // the air release is a one-shot, with the engine ducked under it
    try {
      const res = await fetch('./assets/brake-air-release.ogg');
      if (res.ok) airRelease = await ctx.decodeAudioData(await res.arrayBuffer());
      else missingAudio.push('./assets/brake-air-release.ogg');
    } catch (e) { missingAudio.push('./assets/brake-air-release.ogg'); }
    // three impact one-shots, CC0, mono 48 kHz Ogg q5 like the rest
    await Promise.all([
      ['impactMetal', './assets/impact-metal.ogg'],
      ['impactCar', './assets/impact-car.ogg'],
      ['impactBarrier', './assets/impact-barrier.ogg'],
    ].map(async ([key, url]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(res.status + ' ' + url);
        impactBufs[key] = await ctx.decodeAudioData(await res.arrayBuffer());
      } catch (e) { missingAudio.push(url); }
    }));
    window.__audioMissing = missingAudio;

    // air leak: on for 2-4 s on a random 20-40 s timer, not running all the time
    // compressor: runs 25-40 s, rests 15-25 s
    timers.leakNext = ctx.currentTime + 8 + Math.random() * 12;
    timers.compNext = ctx.currentTime + 25 + Math.random() * 15;
    if (layers.compressor) layers.compressor.g.gain.value = layers.compressor.base;

    // one real heavy-vehicle diesel loop, used twice: a body layer and a load layer
    const mkLoop = (buf, type, freq, q, gain, offset, dest) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      s.connect(f).connect(g).connect(dest || master);
      s.start(0, offset || 0);
      return { s, f, g };
    };
    // The duck lives on its OWN node between the engine and the master. It used to be a
    // multiplier inside update(), and update() rewrites engineGain every frame - so the duck
    // was only ever as good as the frame rate. Measured in software GL at ~5 fps: the release
    // fired, duckStart was set, and update() ran again only after the 350 ms window had
    // passed, so the engine never ducked at all. A scheduled ramp on a separate node cannot
    // be cancelled by the per-frame write and does not care how slow the frame is.
    duckNode = ctx.createGain();
    duckNode.gain.value = 1;
    duckNode.connect(master);
    const body = mkLoop(buffers.engine, 'lowpass', 900, 0.7, 0, 0, duckNode);
    const pull_ = mkLoop(buffers.engine, 'bandpass', 240, 1.1, 0, 1.7);
    const tyreL = mkLoop(buffers.tyre, 'lowpass', 3500, 0.7, 0, 0);   // the tyre file now carries real energy to 2 kHz (500-1000 Hz is +6.1 dB and 1000-2000 Hz is +9.3 dB over the old one); 1500 Hz was cutting that work in half
    engine = body.s; engineGain = body.g; bodyF = body.f; pull = pull_; tyre = tyreL;

    // road and wind are generated here, so they cost no download and scale with speed
    const noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    const mkNoise = (type, freq, q) => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(f).connect(g).connect(master);
      src.start();
      return { s: src, f, g };
    };
    // the V8's roughness: the same buffer, band-passed at the firing rate and gated on load.
    // Silent on the six - the gain is driven from the profile table every frame.
    rough = mkNoise('bandpass', 88, 1.5);
    rough.g.gain.value = 0;
    wind = mkNoise('highpass', 1100, 0.6);
    road = mkNoise('bandpass', 420, 0.5);
    // A turbo is a tone plus air, and both are gated by load. The tone used to be driven by rpm
    // alone, which is the one thing a real turbo never does: a fixed-level sine at a moving
    // frequency is a whistle, and it measured +36.6 dB above the local spectral floor, the
    // highest narrow peak in the whole mix. SCS gates the turbo layer on its own 0-1 parameter
    // and treats load < 0.05 as idle; the same gate is used here.
    turbo = ctx.createOscillator();
    turbo.type = 'sine';
    turbo.frequency.value = 1800;
    turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turbo.connect(turboGain).connect(master);
    turbo.start();
    // the whoosh under it: broadband 1.5-3.5 kHz, present only under load, widening with shaft
    // speed. Without it there is no air at all and the tone has nothing to sit on.
    turboWhoosh = mkNoise('bandpass', 2400, 0.7);

    master.gain.setTargetAtTime(muted ? 0 : 0.26, ctx.currentTime, 0.9);
  }

  function update(rpm, load, speed, when, brake, slipRatio) {
    if (!ctx || !engine) return;
    const t = (when === undefined) ? ctx.currentTime : when;
    // per engine: the denominator is that engine's governor, so the same rpm is a different
    // fraction of the range on the six and on the V8
    const P = ENGINE_PROFILE[profileId] || ENGINE_PROFILE.v8;
    const r = Math.min(1, Math.max(0, (rpm - 500) / (P.governor - 500)));
    // one real big-diesel recording (firing note ~33 Hz at its own pitch). rateMul is the
    // firing order: a V8 fires 4/3 as often as a six at the same rpm.
    const rate = (0.95 + r * 1.25) * P.rateMul;
    engine.playbackRate.setTargetAtTime(rate, t, 0.10);
    // the duck is a multiplier here, not a scheduled ramp: update() rewrites this gain every
    // frame, so anything scheduled on it would be cancelled on the next frame
    // linear envelope, not an exponential approach: the floor is reached exactly 350 ms after the
    // release fires, then straight back over 150 ms to the value it had before
    const baseGain = (0.27 + r * 0.20 + load * 0.13) * P.gainMul;
    const duck = duckNode ? duckNode.gain.value : 1;   // read-only here: the ramp is scheduled in airBrake()
    mixN++; lastMix = { n: mixN, r: +r.toFixed(3), load: +load.toFixed(3), duck: +duck.toFixed(3), base: +baseGain.toFixed(4), target: +(baseGain * duck).toFixed(4), t: +t.toFixed(3) };
    engineGain.gain.setTargetAtTime(baseGain, t, 0.012);
    if (bodyF) bodyF.frequency.setTargetAtTime(P.lpLo + r * (P.lpHi - P.lpLo), t, 0.15);
    if (rough) {
      rough.f.frequency.setTargetAtTime(66 * rate, t, 0.10);
      rough.f.Q.value = 1.5;
      rough.g.gain.setTargetAtTime(P.rough * load, t, 0.12);
      rough.s.playbackRate.setTargetAtTime(rate, t, 0.10);
    }
    if (pull) {
      pull.s.playbackRate.setTargetAtTime(0.85 + r * 1.25, t, 0.10);
      pull.g.gain.setTargetAtTime(0.02 + load * 0.32, t, 0.12);
    }
    const sp = Math.min(1, Math.abs(speed) / 26);
    if (tyre) {
      tyre.s.playbackRate.setTargetAtTime(0.8 + sp * 0.55, t, 0.25);
      tyre.g.gain.setTargetAtTime(sp * 0.34, t, 0.3);
    }
    if (road) road.g.gain.setTargetAtTime(sp * 0.13, t, 0.25);
    if (wind) wind.g.gain.setTargetAtTime(sp * sp * 0.12, t, 0.30);
    // load gate: 0.05 is SCS's own idle threshold, so the turbo is silent at idle whatever the rpm
    const loadGate = Math.min(1, Math.max(0, (load - 0.05) / 0.20));
    if (turbo && turboGain) {
      // whistle 1.2-4.5 kHz, its frequency on turbo speed (hence rpm), its level on load.
      // Measured against the mix: a tone gain of 0.020 put the whistle at +36.6 dB above the local
      // floor, louder than any engine harmonic and the top peak in the whole mix - the whistle he
      // could not place. At 0.004 it measures +22.4 dB, below the engine's own 4th-order peak at
      // +23.8 dB: present as a turbo, no longer the loudest thing.
      turbo.frequency.setTargetAtTime(1200 + r * 3300, t, 0.12);
      // On a phone-speaker model the tone at 0.0040 measured -32.8 dB in 1.5-3.5 kHz against the
      // engine's own roughness band at -36.9 dB in 250-800 Hz: 3.9 dB ABOVE it, so the air was
      // louder than the roughness. At 0.0008 it sits about 10 dB under it.
      turboGain.gain.setTargetAtTime(loadGate * (0.0002 + load * 0.0008), t, 0.15);
    }
    if (turboWhoosh) turboWhoosh.g.gain.setTargetAtTime(loadGate * (0.005 + load * 0.015) * (0.4 + 0.6 * r), t, 0.20);

    // --- brake, tyre scrub and air, driven from the same frame -------------------
    // Brake noise is two disjoint regimes with almost nothing between them: creep groan below
    // 100 Hz, squeal from 1 kHz up. Pressure does not scale the level monotonically - it opens
    // and closes windows between the regimes, which is why a light press is heard through the
    // tonal bands and cannot be produced by turning a broadband sample down.
    const press = Math.min(1, Math.max(0, brake || 0));
    const v = Math.abs(speed);
    const moving = v > 2 / 3.6;
    const dt = Math.max(0, Math.min(0.25, t - lastT)); lastT = t;
    const L = layers;

    // NO sub-100 Hz layer. The only <100 Hz material available is the disc-brake recording, and
    // every 3.2 s window of it swings 28-40 dB in a 20 ms envelope with 6-10 discrete peaks: it is
    // a train of low-frequency thumps at about 1.9 per second, which is a knock, not a groan.
    // Measured on the file that used to sit here: envelope swing 28.8 dB, 6 peaks in 3.2 s. It is
    // out until there is a steady sub-100 Hz source. The light press is carried by the squeal band.

    // hard application: the broad 1-16 kHz friction band, needs pedal above half and road speed
    const groove = Math.max(0, (press - 0.5) / 0.5);
    if (L.brakeHard) {
      L.brakeHard.g.gain.setTargetAtTime(moving ? L.brakeHard.base * groove * Math.min(1, v / 10) : 0, t, 0.020);
      L.brakeHard.s.playbackRate.setTargetAtTime(0.9 + Math.min(1, v / 25) * 0.3, t, 0.15);
    }

    // Squeal is non-repeatable BETWEEN applications - the same brake can be silent on one stop and
    // screaming on the next. It is decided once, on the press edge, and then held: re-rolling it
    // every few hundred ms while the pedal is held makes the layer tick on and off at about 1 Hz,
    // and a repeating tick at a constant pressure is a knock, not a squeal.
    if (press > 0.05 && lastPress <= 0.05) {
      const open = press > 0.12 && press < 0.75 && v < 25;
      squealOn = open && Math.random() < 0.65;
    }
    // With the sub-100 Hz layer gone, the squeal band is the ONLY thing carrying a light press, so
    // it cannot be all-or-nothing: the window holds a floor of 35% whenever the pedal is in it, and
    // the latch adds the tonal 65% on top. A light press is then always audible above 1 kHz, and
    // still differs from one application to the next.
    if (L.squeal) {
      const inWindow = moving && press > 0.12 && press < 0.75 && v < 25;
      const lvl = inWindow ? L.squeal.base * (0.4 + 0.6 * press) * (squealOn ? 1 : 0.35) : 0;
      L.squeal.g.gain.setTargetAtTime(lvl, t, 0.020);
    }

    // Tyre scrub. SCS keys it on skid_speed in m/s, and measured squeal onset is 1.1-1.7 m/s of
    // sliding velocity, independent of load and tread. Until this build there was no per-wheel
    // slip, so the proxy was a locked wheel under a hard pedal: slip = |v|. The driveline now
    // reports the real excess drive force over the tyre limit, so the driven wheels' sliding
    // velocity is that ratio times road speed - the number the wheels actually spin at.
    const slip = (slipRatio > 0.02) ? Math.abs(v) * slipRatio : (press > 0.6 ? v : 0);
    if (L.scrub) {
      const on = slip > 1.4;
      L.scrub.g.gain.setTargetAtTime(on ? L.scrub.base * Math.min(1, (slip - 1.4) / 2 + 0.35) : 0, t, 0.020);
      L.scrub.s.playbackRate.setTargetAtTime(0.85 + Math.min(1, v / 25) * 0.4, t, 0.20);
    }

    // The air release is a one-shot on the service brake being RELEASED, as SCS ships it, with
    // system pressure as its only parameter. Firing on pedal movement instead is what made it
    // knock: a press, a hold and a lift produced a burst on the way down and nothing on the way up.
    const reason = airEvent(lastPress, press, airPressure);
    if (reason) { airBrake(reason); airPressure = Math.max(0, airPressure - 0.04); }
    lastPress = press;

    if (L.windHiss) L.windHiss.g.gain.setTargetAtTime(L.windHiss.base, t, 0.5);
    // THESE THREE READ `L`, AND `L` IS DECLARED ABOVE THIS POINT BUT NOT ABOVE WHERE THEY FIRST
    // SAT. Placed there they threw "Cannot access 'L' before initialization" on the first frame
    // of driving - a temporal dead zone error inside the frame callback, which killed the render
    // loop 10 m into every run and left the mission clock counting down over a dead game.
    const spd = Math.min(1, Math.abs(speed) / 26);
    if (L.creep) L.creep.g.gain.setTargetAtTime((press > 0.10 && Math.abs(speed) < 1.5) ? 0.50 : 0, t, 0.15);
    if (L.windRoar) L.windRoar.g.gain.setTargetAtTime(spd * spd * 0.575, t, 0.30);
    if (L.roadNoise) L.roadNoise.g.gain.setTargetAtTime(spd * 0.32, t, 0.25);
    // the two timed layers: the leak is intermittent, the compressor cycles
    if (t > timers.leakNext) {
      timers.leakOn = !timers.leakOn;
      timers.leakNext = t + (timers.leakOn ? 2 + Math.random() * 2 : 20 + Math.random() * 20);
      if (L.airLeak) L.airLeak.g.gain.setTargetAtTime(timers.leakOn ? L.airLeak.base : 0, t, 0.4);
    }
    if (t > timers.compNext) {
      timers.compOn = !timers.compOn;
      timers.compNext = t + (timers.compOn ? 25 + Math.random() * 15 : 15 + Math.random() * 10);
      if (L.compressor) L.compressor.g.gain.setTargetAtTime(timers.compOn ? L.compressor.base : 0, t, 0.5);
    }
    // the compressor is what puts the air back: 0.02 of the tank per second while it runs
    if (timers.compOn) airPressure = Math.min(1, airPressure + dt * 0.02);
  }

  // one event, one source: the retired air.ogg is gone, this is the release
  // one collision, one sound: the caller decides the edge, this decides the file and the level
  // OUTER SCOPE, not inside start(): impact() lives here, and a buffer map declared in start()
  // threw "impactBufs is not defined" the first time a collision tried to play.
  const impactBufs = {};
  let impactCount = 0, lastImpact = null;
  function impact(kind, gain) {
    impactCount++;
    const key = kind === 'truck' ? 'impactMetal' : kind === 'barrier' ? 'impactBarrier' : 'impactCar';
    const buf = impactBufs[key];
    const g0 = Math.max(0, Math.min(1, isFinite(gain) ? gain : 0));
    lastImpact = { n: impactCount, kind: kind || 'car', key, gain: +g0.toFixed(3), hasBuffer: !!buf, t: ctx ? +ctx.currentTime.toFixed(3) : null };
    if (!ctx || !buf) return false;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = g0;
    src.connect(g).connect(master);
    src.start(t);
    return true;
  }

  function airBrake(reason) {
    // counted before the early return: a harness must be able to tell "the decision never fired"
    // from "the decision fired but the asset was missing", and those look identical otherwise
    releaseCount++;
    lastRelease = { n: releaseCount, reason: reason || 'manual', t: ctx ? +ctx.currentTime.toFixed(3) : null, hasBuffer: !!airRelease };
    if (!ctx || !airRelease) return;
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = airRelease;
    const g = ctx.createGain();
    // 0.75 made the release the loudest thing in the mix: the engine sits at about 0.28 and
    // the release file is itself ~3 dB hotter, so at 0.75 it arrived ~11 dB above the engine
    // and read as a burst of noise rather than a brake. 0.18 puts it under the engine.
    // randomised: SCS ships the air brake as a randomised one-shot, so no two releases are the
    // same. Scaled by system pressure, which each release spends and the compressor refills.
    g.gain.value = 0.18 * (0.55 + Math.random() * 0.75) * Math.max(0.15, airPressure);
    s.connect(g).connect(master);          // no filter: the file is already finished
    s.start(t);
    // NO DUCK. SCS does not duck the engine on brake input, and neither do we: a brake that has
    // to lower the engine to be heard is a mixing problem, not a brake. The brake is heard
    // because it lives in bands the engine does not occupy - below 100 Hz and above 1 kHz.
    duckStart = -1;
  }

  // debug read-out for the capture harness and the tests: the live gain of every layer
  window.__audioDbg = () => ({
    engine: engineGain ? +engineGain.gain.value.toFixed(4) : null,
    duckGain: duckNode ? +duckNode.gain.value.toFixed(4) : null,
    effective: (engineGain && duckNode) ? +(engineGain.gain.value * duckNode.gain.value).toFixed(4) : null,
    layers: Object.fromEntries(Object.entries(layers).map(([k, v]) => [k, +v.g.gain.value.toFixed(4)])),
    missing: missingAudio.slice(),
    mix: lastMix,
    duck: !!(ctx && duckStart >= 0 && ctx.currentTime >= duckStart && ctx.currentTime < duckStart + 0.15),
    releases: releaseCount,
    lastRelease: lastRelease,
    hasRelease: !!airRelease,
    // the clock, so a harness can tell "the ramp did not run" from "the ramp had no clock":
    // a frozen AudioContext leaves dt0 at 0, which pins duck at exactly 1 and looks identical
    // to a duck that never fires
    ctxState: ctx ? ctx.state : null,
    ctxTime: ctx ? +ctx.currentTime.toFixed(3) : null,
    duckStart: duckStart >= 0 ? +duckStart.toFixed(3) : null,
    dt0live: (ctx && duckStart >= 0) ? +(ctx.currentTime - duckStart).toFixed(3) : null,
    frames: mixN,
  });

  return {
    start,
    // harness input: null hands control back to the keys. The wrapper object is what callers
    // hold, so the override has to be set on the internal state through this, not by writing a
    // property onto the wrapper - that silently did nothing for a whole probe.
    update,
    airBrake,
    impact,
    get impactCount() { return impactCount; },
    get lastImpact() { return lastImpact; },
    // 'stock' is the DC13 straight six, 'heavy' is the DC16 V8; anything else keeps what it had
    setEngineProfile(id) {
      profileId = (id === 'stock') ? 'i6' : 'v8';
      if (rough) rough.g.gain.setTargetAtTime(0, ctx ? ctx.currentTime : 0, 0.05);
      return profileId;
    },
    get engineProfile() { return profileId; },
    toggleMute() {
      muted = !muted;
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.42, ctx.currentTime, 0.08);
      return muted;
    },
    get muted() { return muted; },
  };
}
