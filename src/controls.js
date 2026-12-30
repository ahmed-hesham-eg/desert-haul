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
    if (saved.mode === 'wheel' || saved.mode === 'buttons' || saved.mode === 'tilt') CTRL.mode = saved.mode;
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
    const chevOn = CTRL.mode === 'buttons';
    const keySteer = (has('arrowright', 'd') ? 1 : 0) - (has('arrowleft', 'a') ? 1 : 0)
      + (chevOn && chev && chev.r ? 1 : 0) - (chevOn && chev && chev.l ? 1 : 0);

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
    state.handbrake = has(' ');
    return state;
  };
  state.setCtrl = (patch) => {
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

export function createAudio(opts) {
  opts = opts || {};
  let ctx = null, master = null;
  const buffers = {};
  let engine = null, engineGain = null, tyre = null, tyreGain = null, pull = null, bodyF = null;
  let wind = null, road = null, turbo = null, turboGain = null;
  let started = false, muted = false;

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
        load('air', './assets/air.ogg'),
      ]);
    } catch (e) {
      return;
    }

    // one real heavy-vehicle diesel loop, used twice: a body layer and a load layer
    const mkLoop = (buf, type, freq, q, gain, offset) => {
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.loop = true;
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = freq;
      f.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = gain;
      s.connect(f).connect(g).connect(master);
      s.start(0, offset || 0);
      return { s, f, g };
    };
    const body = mkLoop(buffers.engine, 'lowpass', 900, 0.7, 0, 0);
    const pull_ = mkLoop(buffers.engine, 'bandpass', 240, 1.1, 0, 1.7);
    const tyreL = mkLoop(buffers.tyre, 'lowpass', 1500, 0.7, 0, 0);   // the CC0 tyre file's energy is 120-400 Hz; the old 700 Hz bandpass took 13 dB out of it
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

  function update(rpm, load, speed, when) {
    if (!ctx || !engine) return;
    const t = (when === undefined) ? ctx.currentTime : when;
    const r = Math.min(1, Math.max(0, (rpm - 500) / 1900));   // governor is 2400 rpm now
    // one real big-diesel recording (firing note ~33 Hz at its own pitch). Idle sits
    // just above unity, the governor at 2.1x, so the note stays deep all the way up.
    engine.playbackRate.setTargetAtTime(0.95 + r * 1.25, t, 0.10);
    engineGain.gain.setTargetAtTime(0.27 + r * 0.20 + load * 0.13, t, 0.12);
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
  }

  function airBrake() {
    if (!ctx || !buffers.air) return;
    const s = ctx.createBufferSource();
    s.buffer = buffers.air;
    const g = ctx.createGain();
    g.gain.value = 0.5;
    s.connect(g).connect(master);
    s.start();
  }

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
