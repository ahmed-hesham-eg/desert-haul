// Touch + keyboard input and a synthesised diesel engine sound.
export function createInput(root) {
  const state = { throttle: 0, brake: 0, steer: 0 };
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
  let ctx = null, master = null, engineGain = null, lp = null;
  let osc1 = null, osc2 = null, sub = null, windGain = null, windFilter = null;
  let started = false, muted = false;

  function start() {
    if (started) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    started = true;

    master = ctx.createGain();
    master.gain.value = 0.0;
    master.connect(ctx.destination);

    lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    lp.Q.value = 0.9;

    engineGain = ctx.createGain();
    engineGain.gain.value = 0.5;
    engineGain.connect(lp);
    lp.connect(master);

    osc1 = ctx.createOscillator(); osc1.type = 'sawtooth'; osc1.frequency.value = 34;
    osc2 = ctx.createOscillator(); osc2.type = 'sawtooth'; osc2.frequency.value = 34.6;
    sub = ctx.createOscillator(); sub.type = 'square'; sub.frequency.value = 17;
    const g1 = ctx.createGain(); g1.gain.value = 0.45;
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    const g3 = ctx.createGain(); g3.gain.value = 0.28;
    osc1.connect(g1).connect(engineGain);
    osc2.connect(g2).connect(engineGain);
    sub.connect(g3).connect(engineGain);
    osc1.start(); osc2.start(); sub.start();

    // wind + tyre noise
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = 0.97 * last + 0.03 * w;
      data[i] = last * 3.2;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf; noise.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 620;
    windFilter.Q.value = 0.6;
    windGain = ctx.createGain();
    windGain.gain.value = 0.0;
    noise.connect(windFilter).connect(windGain).connect(master);
    noise.start();

    master.gain.setTargetAtTime(muted ? 0 : 0.16, ctx.currentTime, 1.2);
  }

  function update(rpm, load, speed) {
    if (!ctx) return;
    const t = ctx.currentTime;
    const f = Math.max(12, (rpm / 60) * 3);
    osc1.frequency.setTargetAtTime(f, t, 0.06);
    osc2.frequency.setTargetAtTime(f * 1.007, t, 0.06);
    sub.frequency.setTargetAtTime(f * 0.5, t, 0.08);
    lp.frequency.setTargetAtTime(260 + load * 900 + Math.min(1, speed / 26) * 500, t, 0.1);
    engineGain.gain.setTargetAtTime(0.35 + load * 0.5, t, 0.1);
    windGain.gain.setTargetAtTime(Math.min(0.5, speed / 26 * 0.42), t, 0.2);
    windFilter.frequency.setTargetAtTime(420 + speed * 30, t, 0.2);
  }

  return {
    start,
    update,
    toggleMute() {
      muted = !muted;
      if (ctx) master.gain.setTargetAtTime(muted ? 0 : 0.16, ctx.currentTime, 0.08);
      return muted;
    },
    get muted() { return muted; },
  };
}
