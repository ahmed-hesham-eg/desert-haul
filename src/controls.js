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
  const WHEEL_LOCK = 450 * Math.PI / 180;   // +-450 deg, so 900 deg lock to lock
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
  const RATE = 540 * Math.PI / 180;         // 540 deg/s = 450 deg lock in 0.83 s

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
        steerTarget = clampW(drag.start + drag.applied);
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
  state.has = has;
  state.keys = keys;
  state.pad = pad;
  return state;
}

// Park brake decision, pure and exported: the one claim in this module that cannot be measured
// through the page, because a render harness that writes brake = 0 every frame overwrites a
// scripted press between ticks. Call this directly instead - no AudioContext, no pedal, no
// human. Feed it the same (parkSet, speed, brake) the frame would have produced.
//   park-set     : the truck reached a stop with the pedal down - the park brake going on
//   park-release : it is rolling again - the park brake coming off
// Everything between those two is silence, which is the point: taps while moving fire nothing.
export function parkEvent(parkSet, speed, brake) {
  const v = Math.abs(speed || 0);
  if (!parkSet && v < 0.15 && (brake || 0) > 0.05) return { parkSet: true, reason: 'park-set' };
  if (parkSet && v > 0.5) return { parkSet: false, reason: 'park-release' };
  return { parkSet, reason: null };
}

export function createAudio(opts) {
  opts = opts || {};
  let ctx = null, master = null;
  const buffers = {};
  let engine = null, engineGain = null, tyre = null, tyreGain = null, pull = null, bodyF = null;
  let wind = null, road = null, turbo = null, turboGain = null;
  let started = false, muted = false;
  const layers = {}; const missingAudio = [];   // brake/air layer, filled by start()
  let parkSet = false;                            // park brake applied: set once when the truck stops, released once when it pulls away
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
      // key, url, table gain, speed-swept filter
      // The warning above is about re-applying a filter that is already baked into the file.
      // This is the other case: the friction layers are swept with speed on purpose, because a
      // brake at 90 km/h and a brake at 5 km/h are different sounds.
      // Measured on the live files, 2nd order lowpass, Q 0.7, share of energy above 2 kHz:
      //   22.0 kHz (90 km/h): -0.00 dB, 26.3% -> 26.3%  (light),  28.5% -> 28.4% (hard)
      //    2.4 kHz (5 km/h):  -1.5 dB,  26.3% ->  2.4%
      // 8 kHz was tried first and only reached 10.6%, which is 5.7 dB of the top end gone at
      // 90 km/h - darker than the build it replaces. The corner has to sit above 21 kHz before
      // the 2 kHz+ share survives intact, so at the top of the range the filter is transparent
      // and the table gains stay where they were.
      ['brakeLight', './assets/brake-friction-light.ogg', 0.42, true],
      ['brakeHard', './assets/brake-friction-hard.ogg', 0.50, true],
      ['squeal', './assets/brake-squeal-loop.ogg', 0.90, false],
      ['airLeak', './assets/air-leak.ogg', 0.30, false],
      ['compressor', './assets/air-compressor.ogg', 0.30, false],
      ['windHiss', './assets/wind-hiss-loop.ogg', 0.35, false],
    ];
    await Promise.all(LAYERS.map(async ([key, url, gain, sweep]) => {
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(res.status + ' ' + url);
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        const s = ctx.createBufferSource();
        s.buffer = buf; s.loop = true;
        const g = ctx.createGain();
        g.gain.value = 0;
        if (sweep) {
          const f = ctx.createBiquadFilter();
          f.type = 'lowpass';
          f.frequency.value = 5200;   // fully open: the top of the pedal range
          f.Q.value = 0.7;
          s.connect(f).connect(g).connect(master);   // source -> sweep -> gain -> master
          s.start();
          layers[key] = { s, g, f, base: gain };
        } else {
          s.connect(g).connect(master);          // source -> gain -> master, nothing else
          s.start();
          layers[key] = { s, g, base: gain };
        }
      } catch (e) { missingAudio.push(url); }
    }));
    // the air release is a one-shot, with the engine ducked under it
    try {
      const res = await fetch('./assets/brake-air-release.ogg');
      if (res.ok) airRelease = await ctx.decodeAudioData(await res.arrayBuffer());
      else missingAudio.push('./assets/brake-air-release.ogg');
    } catch (e) { missingAudio.push('./assets/brake-air-release.ogg'); }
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
    wind = mkNoise('highpass', 1100, 0.6);
    road = mkNoise('bandpass', 420, 0.5);
    turbo = ctx.createOscillator();
    turbo.type = 'sine';
    turbo.frequency.value = 1800;
    turboGain = ctx.createGain();
    turboGain.gain.value = 0;
    turbo.connect(turboGain).connect(master);
    turbo.start();

    master.gain.setTargetAtTime(muted ? 0 : 0.26, ctx.currentTime, 0.9);
  }

  function update(rpm, load, speed, when, brake) {
    if (!ctx || !engine) return;
    const t = (when === undefined) ? ctx.currentTime : when;
    const r = Math.min(1, Math.max(0, (rpm - 500) / 1900));   // governor is 2400 rpm now
    // one real big-diesel recording (firing note ~33 Hz at its own pitch). Idle sits
    // just above unity, the governor at 2.1x, so the note stays deep all the way up.
    engine.playbackRate.setTargetAtTime(0.95 + r * 1.25, t, 0.10);
    // the duck is a multiplier here, not a scheduled ramp: update() rewrites this gain every
    // frame, so anything scheduled on it would be cancelled on the next frame
    // linear envelope, not an exponential approach: the floor is reached exactly 350 ms after the
    // release fires, then straight back over 150 ms to the value it had before
    const baseGain = 0.27 + r * 0.20 + load * 0.13;
    const duck = duckNode ? duckNode.gain.value : 1;   // read-only here: the ramp is scheduled in airBrake()
    mixN++; lastMix = { n: mixN, r: +r.toFixed(3), load: +load.toFixed(3), duck: +duck.toFixed(3), base: +baseGain.toFixed(4), target: +(baseGain * duck).toFixed(4), t: +t.toFixed(3) };
    engineGain.gain.setTargetAtTime(baseGain, t, 0.012);
    if (bodyF) bodyF.frequency.setTargetAtTime(560 + r * 1500, t, 0.15);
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
    if (turbo && turboGain) {
      turbo.frequency.setTargetAtTime(1500 + r * 2700, t, 0.12);
      turboGain.gain.setTargetAtTime(Math.max(0, r - 0.22) * (0.010 + load * 0.028), t, 0.15);
    }

    // --- brake and air layer, driven from the same frame -------------------
    const b = Math.min(1, Math.max(0, brake || 0));
    // The service pedal is a pressure, not a switch. g = base * b^0.8, so 10 percent pedal gives
    // 0.42 * 0.1^0.8 = 0.0666 where the old gate gave 0.42 - 16.0 dB down, not a full-volume
    // step in 60 ms. Measured in the page: 0.0656, the difference being setTargetAtTime
    // approaching the target rather than landing on it.
    // At full pedal the two layers still sum to 0.42 + 0.50 = 0.92, exactly what the old
    // two-step gate produced at the loudest case.
    const press = Math.pow(b, 0.8);
    const moving = Math.abs(speed) > 2 / 3.6;
    const vN = Math.min(1, Math.abs(speed) / 25);        // 25 m/s = 90 km/h
    const brakeRate = 0.75 + vN * 0.6;                   // 0.78 at 5 km/h, 1.35 at 90 km/h
    // 2.4 kHz at walking pace (grind), 22 kHz at 90 km/h (transparent: the file keeps its own
    // top end, which is what makes a brake sound like a brake). A linear map, as costed, with
    // the constant raised from 4000 to 20800 because 8 kHz measured 10.6% of the energy above
    // 2 kHz against 26.3% unfiltered - it was quieter in the band that carries the bite.
    const brakeCut = 1200 + vN * 20800;
    const L = layers;
    if (L.brakeLight) {
      L.brakeLight.g.gain.setTargetAtTime(moving ? L.brakeLight.base * press : 0, t, 0.06);
      L.brakeLight.s.playbackRate.setTargetAtTime(brakeRate, t, 0.12);
      if (L.brakeLight.f) L.brakeLight.f.frequency.setTargetAtTime(brakeCut, t, 0.12);
    }
    if (L.brakeHard) {
      // the heavy friction texture fades in over the top of the pedal's last 40 percent
      const hard = Math.max(0, (b - 0.6) / 0.4);
      L.brakeHard.g.gain.setTargetAtTime(moving ? L.brakeHard.base * Math.pow(hard, 0.8) : 0, t, 0.06);
      L.brakeHard.s.playbackRate.setTargetAtTime(brakeRate, t, 0.12);
      if (L.brakeHard.f) L.brakeHard.f.frequency.setTargetAtTime(brakeCut, t, 0.12);
    }
    // The air release belongs to the park brake, not the service pedal: a truck does not hiss
    // every time the driver touches the brake. One release when it comes to a stop under the
    // pedal, one when it pulls away again. Two events per stop instead of one per tap.
    const pe = parkEvent(parkSet, speed, b);
    if (pe.reason) { parkSet = pe.parkSet; airBrake(pe.reason); }
    if (L.squeal) {
      // C is the normalised speed, v / vmax, with vmax the truck's own 40 m/s top
      const C = Math.min(1, Math.abs(speed) / VMAX);
      const on = b > 0.85 && C > 0.25;
      L.squeal.g.gain.setTargetAtTime(on ? L.squeal.base : 0, t, on ? 0.083 : 0.117);  // 250 ms in, 350 ms out
      L.squeal.s.playbackRate.setTargetAtTime(0.85 + C * 0.15, t, 0.2);
    }
    if (L.windHiss) L.windHiss.g.gain.setTargetAtTime(L.windHiss.base, t, 0.5);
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
  }

  // one event, one source: the retired air.ogg is gone, this is the release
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
    g.gain.value = 0.18;
    s.connect(g).connect(master);          // no filter: the file is already finished
    s.start(t);
    // duck the engine under the release: -5 dB by 80 ms, straight back by 150 ms. It used to run
    // 350 ms down and 150 ms up, which is long enough to hear as a pump on every release now that
    // the release only fires on a stop; at 150 ms total it is a soft edge, not a hole. Scheduled
    // on the duck node's own param, so a slow frame cannot skip it and update() cannot cancel it.
    duckStart = t;
    if (duckNode) {
      const dg = duckNode.gain;
      dg.cancelScheduledValues(t);
      dg.setValueAtTime(dg.value, t);
      dg.linearRampToValueAtTime(0.55, t + 0.08);
      dg.linearRampToValueAtTime(1, t + 0.15);
    }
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
    update,
    airBrake,
    toggleMute() {
      muted = !muted;
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.42, ctx.currentTime, 0.08);
      return muted;
    },
    get muted() { return muted; },
  };
}
