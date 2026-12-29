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

  // ---- steering wheel: drag it like a real wheel, it self-centres on release ----
  const wheelEl = root.querySelector('#wheel');
  const wheelInner = root.querySelector('#wheelInner');
  const WHEEL_MAX = 1.9;               // radians of visual lock at full steer
  let wheelAngle = 0;
  let dragging = null, dragStartX = 0, dragStartAngle = 0;

  if (wheelEl) {
    wheelEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      dragging = e.pointerId;
      dragStartX = e.clientX;
      dragStartAngle = wheelAngle;
      wheelEl.classList.add('hit');
      try { wheelEl.setPointerCapture(e.pointerId); } catch (_) {}
    });
    wheelEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== dragging) return;
      const dx = e.clientX - dragStartX;
      wheelAngle = Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, dragStartAngle + dx * 0.0092));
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
  window.addEventListener('blur', () => { keys.clear(); pointerPad.clear(); for (const n of Object.keys(pad)) setPad(n, false); dragging = null; });

  const has = (...ks) => ks.some((k) => keys.has(k));

  let thr = 0, brk = 0, str = 0;

  state.update = (dt) => {
    const tGas = pad.gas || has('arrowup', 'w') ? 1 : 0;
    const tBrk = pad.brake || has('arrowdown', 's') ? 1 : 0;
    const keySteer = (has('arrowright', 'd') ? 1 : 0) - (has('arrowleft', 'a') ? 1 : 0);

    if (dragging === null) {
      wheelAngle += (0 - wheelAngle) * Math.min(1, dt * 7.0);
      if (Math.abs(wheelAngle) < 0.003) wheelAngle = 0;
    }
    if (wheelInner) wheelInner.style.transform = 'rotate(' + wheelAngle.toFixed(3) + 'rad)';

    let tSteer = keySteer;
    if (dragging !== null) tSteer = wheelAngle / WHEEL_MAX;
    else if (keySteer === 0) tSteer = wheelAngle / WHEEL_MAX;

    // pedals ramp so the truck never feels like a switch
    thr += (tGas - thr) * Math.min(1, dt * (tGas ? 7 : 12));
    brk += (tBrk - brk) * Math.min(1, dt * (tBrk ? 9 : 14));
    str += (tSteer - str) * Math.min(1, dt * 16);

    state.throttle = thr;
    state.brake = brk;
    state.steer = str;
    state.wheelAngle = wheelAngle;
    state.handbrake = has(' ');
    return state;
  };
  state.reset = () => {
    keys.clear(); pointerPad.clear(); dragging = null;
    for (const n of Object.keys(pad)) setPad(n, false);
    wheelAngle = 0;
  };
  state.has = has;
  state.keys = keys;
  state.pad = pad;
  return state;
}

export function createAudio() {
  let ctx = null, master = null;
  const buffers = {};
  let engine = null, engineGain = null, tyre = null, tyreGain = null, pull = null, bodyF = null;
  let started = false, muted = false;

  async function start() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    started = true;
    ctx = new AC();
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

    master.gain.setTargetAtTime(muted ? 0 : 0.26, ctx.currentTime, 0.9);
  }

  function update(rpm, load, speed) {
    if (!ctx || !engine) return;
    const t = ctx.currentTime;
    const r = Math.min(1, Math.max(0, (rpm - 500) / 1700));
    engine.playbackRate.setTargetAtTime(0.66 + r * 0.94, t, 0.10);
    engineGain.gain.setTargetAtTime(0.20 + r * 0.15 + load * 0.10, t, 0.12);
    if (bodyF) bodyF.frequency.setTargetAtTime(560 + r * 1500, t, 0.15);
    if (pull) {
      pull.s.playbackRate.setTargetAtTime(0.58 + r * 1.08, t, 0.10);
      pull.g.gain.setTargetAtTime(0.015 + load * 0.24, t, 0.12);
    }
    if (tyre) {
      const sp = Math.min(1, speed / 26);
      tyre.s.playbackRate.setTargetAtTime(0.8 + sp * 0.55, t, 0.25);
      tyre.g.gain.setTargetAtTime(sp * 0.40, t, 0.3);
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
