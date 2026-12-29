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
  // The on-screen control shows it, the 3D wheel in the cab turns by it, and
  // the road wheels follow it. Nothing else keeps its own copy, so the control
  // and the wheel can never disagree and nothing can jump.
  const wheelEl = root.querySelector('#wheel');
  const wheelInner = root.querySelector('#wheelInner');
  const WHEEL_LOCK = Math.PI;          // travel each way: a full turn in total
  const DRAG_PER_PX = WHEEL_LOCK / 300; // 300 px of finger travel = full lock
  const DEAD_PX = 20;                   // 20 px (~3 mm on his phone) does nothing at all
  let steerAngle = 0;
  let dragging = null, dragStartX = 0, dragStartAngle = 0;

  if (wheelEl) {
    wheelEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = e.pointerId;
      dragStartX = e.clientX;
      dragStartAngle = steerAngle;     // grab it where it is: no jump
      wheelEl.classList.add('hit');
      try { wheelEl.setPointerCapture(e.pointerId); } catch (_) {}
    });
    wheelEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== dragging) return;
      const dx = e.clientX - dragStartX;
      const eff = Math.sign(dx) * Math.max(0, Math.abs(dx) - DEAD_PX);
      steerAngle = Math.max(-WHEEL_LOCK, Math.min(WHEEL_LOCK, dragStartAngle + eff * DRAG_PER_PX));
    });
    const end = (e) => {
      if (e.pointerId !== dragging) return;
      dragging = null;
      wheelEl.classList.remove('hit');
    };
    wheelEl.addEventListener('pointerup', end);
    wheelEl.addEventListener('pointercancel', end);
    wheelEl.addEventListener('lostpointercapture', end);
    wheelEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    const k = e.key.toLowerCase();
    keys.add(k);
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  });
  window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
  const dropAllInput = () => {
    keys.clear(); pointerPad.clear(); dragging = null;
    for (const n of Object.keys(pad)) setPad(n, false);
    if (typeof window !== 'undefined' && window.__chevron) { window.__chevron.l = 0; window.__chevron.r = 0; }
  };
  window.addEventListener('blur', dropAllInput);
  document.addEventListener('visibilitychange', () => { if (document.hidden) dropAllInput(); });
  window.addEventListener('pointerup', (e) => { if (dragging !== null && e.pointerId === dragging) dragging = null; });
  window.addEventListener('pointercancel', (e) => { if (dragging !== null && e.pointerId === dragging) dragging = null; });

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

  state.update = (dt) => {
    const tGas = pad.gas || has('arrowup', 'w') ? 1 : 0;
    const tBrk = pad.brake || has('arrowdown', 's') ? 1 : 0;
    const chev = (typeof window !== 'undefined' && window.__chevron) || null;
    const keySteer = (has('arrowright', 'd') ? 1 : 0) - (has('arrowleft', 'a') ? 1 : 0)
      + (chev && chev.r ? 1 : 0) - (chev && chev.l ? 1 : 0);

    if (dragging === null) {
      if (keySteer !== 0) {
        // keys turn the same wheel the finger does, at a hand-over-hand rate
        steerAngle += keySteer * (WHEEL_LOCK / 0.85) * dt;
      } else {
        steerAngle += (0 - steerAngle) * Math.min(1, dt * 2.8);
        if (Math.abs(steerAngle) < 0.004) steerAngle = 0;
      }
      steerAngle = Math.max(-WHEEL_LOCK, Math.min(WHEEL_LOCK, steerAngle));
    }
    if (wheelInner) wheelInner.style.transform = 'rotate(' + steerAngle.toFixed(4) + 'rad)';

    // pedals ramp so the truck never feels like a switch
    thr += (tGas - thr) * Math.min(1, dt * (tGas ? 7 : 12));
    brk += (tBrk - brk) * Math.min(1, dt * (tBrk ? 9 : 14));

    state.throttle = thr;
    state.brake = brk;
    state.steerAngle = steerAngle;        // radians: what both wheels show
    state.steer = steerAngle / WHEEL_LOCK; // -1..1: what the road wheels get
    state.wheelAngle = steerAngle;
    state.handbrake = has(' ');
    return state;
  };
  state.reset = () => {
    keys.clear(); pointerPad.clear(); dragging = null;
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
    const tyreL = mkLoop(buffers.tyre, 'bandpass', 700, 0.5, 0, 0);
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
    const r = Math.min(1, Math.max(0, (rpm - 500) / 1700));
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
