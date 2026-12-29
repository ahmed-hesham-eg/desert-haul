import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { buildCab } from './interior.js';


const MASS = 36000;
const G = 9.81;
const WHEEL_R = 0.52;
const WHEELBASE = 5.45;
const TRAILER_LEN = 7.4;
const GEARS = [5.6, 3.5, 2.4, 1.75, 1.3, 1.0];
const FINAL = 4.3;
const DRIVE_TOP = 25.0;        // m/s, governor
const BRAKE_DECEL = 3.1;       // m/s^2 at full pedal

function torqueAt(rpm) {
  // Nm at the flywheel of a big diesel
  const t = Math.min(1, Math.max(0, (rpm - 550) / 550));
  const peak = 1900 * Math.pow(t, 0.6);
  const fall = rpm > 1450 ? 1 - (rpm - 1450) / 1500 : 1;
  return Math.max(600, peak * Math.max(0.55, fall));
}

function contactShadow() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = S; cv.height = S;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.62)');
  g.addColorStop(0.5, 'rgba(0,0,0,0.30)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(cv);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 25),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0.85 })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(0, 0.038, -2.0);
  mesh.renderOrder = 2;
  return mesh;
}

export class Truck {
  constructor() {
    this.root = new THREE.Group();
    this.pos = new THREE.Vector3(0, 0, 6);
    this.yaw = 0;
    this.speed = 0;
    this.steer = 0;
    this.rpm = 600;
    this.gear = 1;
    this.shiftT = 0;
    this.trailerYaw = 0;
    this.roll = 0; this.pitch = 0; this.bob = 0;
    this.wheelSpin = 0;
    this.distance = 0;
    this.accel = 0;
    this.offroad = false;
    this.wheels = [];
    this.time = 0;
  }

  async load(renderer, onProgress) {
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const ktx2 = new KTX2Loader().setTranscoderPath('./assets/basis/');
    ktx2.detectSupport(renderer);
    loader.setKTX2Loader(ktx2);
    const gltf = await new Promise((res, rej) =>
      loader.load('./assets/semi.glb', res, onProgress, rej));
    const model = gltf.scene;
    const casters = /body|trailer_mesh|trailer_fittings|door_/;
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = casters.test(o.name || '');
      o.receiveShadow = true;
      o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m) { m.envMapIntensity = 1.15; }
    });
    const find = (n) => model.getObjectByName(n);

    // The tractor's bodywork sits under a pivot so it can roll and pitch.
    const cabPivot = new THREE.Group();
    cabPivot.name = 'cabPivot';
    model.add(cabPivot);
    const bodyParts = [find('body'), find('door_L'), find('door_R')].filter(Boolean);
    for (const n of bodyParts) { if (n.parent) n.parent.remove(n); cabPivot.add(n); }
    const fittings = find('fittings');
    if (fittings && fittings.parent) { fittings.parent.remove(fittings); cabPivot.add(fittings); bodyParts.push(fittings); }

    this.wheels = [];
    const addWheel = (name, steer) => {
      const n = find(name);
      if (!n) return;
      n.rotation.order = 'YXZ';
      this.wheels.push({ node: n, mesh: n, steer });
    };
    addWheel('wheel_FL', true);
    addWheel('wheel_FR', true);
    for (const n of ['wheel_ML', 'wheel_MR', 'wheel_RL', 'wheel_RR',
      'trailer_wheel_1L', 'trailer_wheel_1R', 'trailer_wheel_2L', 'trailer_wheel_2R',
      'trailer_wheel_3L', 'trailer_wheel_3R']) addWheel(n, false);

    const trailerPivot = find('trailer');
    this.model = model;
    this.cabPivot = cabPivot;
    this.trailerPivot = trailerPivot;
    this.cabBody = bodyParts;   // hidden from the driver's seat

    const cab = buildCab();
    cab.group.position.set(0, 1.32, 7.10);
    cab.group.scale.setScalar(0.72);
    cab.group.visible = false;
    model.add(cab.group);
    this.cab = cab;

    this.eye = new THREE.Object3D();
    this.eye.position.set(0.374, 2.46, 6.95);
    cabPivot.add(this.eye);
    this.eyeTarget = new THREE.Object3D();
    this.eyeTarget.position.set(0.288, 1.90, 10.60);
    cabPivot.add(this.eyeTarget);

    this.root.add(this.model);
    this.root.add(contactShadow());
    this.root.position.copy(this.pos);
    return this;
  }

  reset() {
    this.pos.set(0, 0, 6);
    this.yaw = 0; this.speed = 0; this.steer = 0; this.gear = 1;
    this.trailerYaw = 0; this.distance = 0; this.roll = 0; this.pitch = 0;
    this.rpm = 600; this.shiftT = 0;
  }

  update(dt, input) {
    this.time += dt;
    const steps = Math.min(4, Math.max(1, Math.ceil(dt / (1 / 60))));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.step(h, input);

    // visuals
    this.root.position.set(this.pos.x, this.bob, this.pos.z);
    this.root.rotation.y = this.yaw;
    if (this.cabPivot) {
      this.cabPivot.rotation.z = this.roll;
      this.cabPivot.rotation.x = this.pitch;
    }
    if (this.trailerPivot) this.trailerPivot.rotation.y = this.trailerYaw - this.yaw;
    if (this.cab) {
      this.cab.wheel.rotation.z = -this.steer * 25.0;
      const kmh = this.speed * 3.6;
      this.cab.rpmNeedle.rotation.z = 2.356 - (this.rpm / 2100) * 4.712;
      this.cab.spdNeedle.rotation.z = 2.356 - (kmh / 120) * 4.712;
    }
    for (const w of this.wheels) {
      if (w.steer) w.node.rotation.y = -this.steer;
      w.mesh.rotation.x = -this.wheelSpin;
    }
  }

  step(h, input) {
    const throttle = input.throttle;
    const brake = input.brake;
    const dir = input.dir === undefined ? 1 : input.dir;

    // --- gearbox ---
    if (this.shiftT > 0) this.shiftT -= h;
    const wheelRpm = (Math.abs(this.speed) / (2 * Math.PI * WHEEL_R)) * 60;
    const ratio = GEARS[this.gear - 1] * FINAL;
    let rpm = wheelRpm * ratio;
    if (this.shiftT > 0) rpm = Math.max(rpm, 900);
    this.rpm = THREE.MathUtils.clamp(rpm, 600, 2100);

    if (this.shiftT <= 0) {
      if (this.rpm > 1780 && this.gear < GEARS.length) { this.gear++; this.shiftT = 0.55; }
      else if (this.rpm < 1000 && this.gear > 1) { this.gear--; this.shiftT = 0.45; }
    }

    // --- longitudinal ---
    const gearRatio = GEARS[this.gear - 1] * FINAL;
    let drive = 0;
    if (this.shiftT <= 0 && throttle > 0 && dir !== 0) {
      const torque = torqueAt(this.rpm) * throttle;
      if (dir < 0) {
        drive = -(torque * GEARS[0] * FINAL * 1.35 * 0.92) / WHEEL_R;
        if (this.speed < -3.4) drive = 0;
      } else {
        drive = (torque * gearRatio * 0.92) / WHEEL_R;
        if (this.speed > DRIVE_TOP) drive = 0;
      }
    }
    const drag = 0.5 * 1.2 * 0.62 * 8.9 * this.speed * Math.abs(this.speed);
    const rollRes = (this.offroad ? 0.032 : 0.0072) * MASS * G * Math.sign(this.speed);
    const engineBrake = throttle < 0.02 && Math.abs(this.speed) > 0.2 ? 0.055 * MASS * G : 0;
    const brakeForce = brake * BRAKE_DECEL * MASS;

    let net = drive - drag - rollRes - engineBrake - Math.sign(this.speed) * brakeForce;
    const accel = net / MASS;
    const prev = this.speed;
    this.speed += accel * h;
    if (prev !== 0 && Math.sign(this.speed) !== Math.sign(prev) && brake > 0) this.speed = 0;
    if (this.speed < 0) this.speed = 0;
    if (this.speed > DRIVE_TOP) this.speed = DRIVE_TOP;
    this.accel = (this.speed - prev) / h;
    this.dbg = { drive: Math.round(drive), drag: Math.round(drag), roll: Math.round(rollRes),
      eb: Math.round(engineBrake), bf: Math.round(brakeForce), acc: +accel.toFixed(3), h: +h.toFixed(4),
      thr: +throttle.toFixed(2), shiftT: +this.shiftT.toFixed(2), rpm: Math.round(this.rpm) };

    // --- steering ---
    const sp = Math.abs(this.speed);
    const maxSteer = THREE.MathUtils.lerp(0.62, 0.075, THREE.MathUtils.clamp(sp / 26, 0, 1));
    const target = input.steer * maxSteer;
    const rate = 2.2 - 1.2 * THREE.MathUtils.clamp(sp / 26, 0, 1);
    this.steer += THREE.MathUtils.clamp(target - this.steer, -rate * h, rate * h);

    const yawRate = (this.speed * Math.tan(this.steer)) / WHEELBASE;
    this.yaw -= yawRate * h; // positive steer = to the driver's right on screen

    // --- position ---
    this.pos.x += Math.sin(this.yaw) * this.speed * h;
    this.pos.z += Math.cos(this.yaw) * this.speed * h;
    this.distance = Math.max(0, this.pos.z);

    // --- trailer ---
    const dYaw = (this.speed / TRAILER_LEN) * Math.sin(this.yaw - this.trailerYaw);
    this.trailerYaw += dYaw * h;
    if (Math.abs(this.speed) < 0.05) this.trailerYaw += (this.yaw - this.trailerYaw) * Math.min(1, h * 3);

    // --- body motion ---
    const latAccel = this.speed * yawRate;
    const rollTarget = THREE.MathUtils.clamp(-latAccel * 0.0075, -0.055, 0.055);
    this.roll += (rollTarget - this.roll) * Math.min(1, h * 5.5);
    const pitchTarget = THREE.MathUtils.clamp(this.accel * 0.0042, -0.032, 0.032);
    this.pitch += (pitchTarget - this.pitch) * Math.min(1, h * 4.5);
    const bump = Math.sin(this.time * 7.5) * 0.004 + Math.sin(this.time * 17.3) * 0.0022;
    this.bob = bump * THREE.MathUtils.clamp(sp / 14, 0, 1) + (this.offroad ? Math.sin(this.time * 23) * 0.012 : 0);

    this.wheelSpin += (this.speed / WHEEL_R) * h;
    this.offroad = Math.abs(this.pos.x) > 5.6;
  }
}
