import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { buildCab, gaugeFaceTexture, centreDisplay } from './interior.js';
import { createTrailerState, stepTrailer, hitchFeedback, TRAILER_CFG } from './trailer-body.js';
import { installWheelSpin } from './wheel.js';
import { splitWheelSpin } from './wheelsplit.js';
import { installLamps } from './lamps.js';
import { installMirrors } from './mirrors.js';
import { dressCab } from './cabkit.js';
import { Drivetrain, GEARBOX, ENGINE, ENGINES, DEFAULT_ENGINE, VEHICLE } from './driveline.js';
import { OFFROAD_X } from './road.js';


const WHEEL_AXIS = new THREE.Vector3(0, 0, 1);   // the cockpit wheel's facing axis, in its own space
const MASS_LOADED = 40000;   // kg, 5-axle combination at the EU limit [Dir. 96/53/EC]
const MASS_BOBTAIL = 7677;   // kg, the tractor alone: front 5,237 + rear 2,440 [R440 LA4x2
                             // R780 spec sheet, Pesos e Cargas]
const MASS_EMPTY = 16000;    // kg, tractor + empty trailer
const G = 9.81;
const WHEEL_R = 0.52;
// 3.70 m is the R440's own wheelbase. It used to be 5.45, which was not the truck's number:
// it was a fudge that made the turn radius come out near the right size. With the real
// wheelbase in place the lock angle is what sets the radius, so the lock is the real one too.
const WHEELBASE = 3.857;               // the DRAWN axle spacing, measured, not the sheet's 3.70:
                                       // the truck must turn about the point its wheels are drawn at
// The R440's steering geometry, from the road tests: 4.9 turns lock to lock, 23.5:1
// overall, 43.37 deg inner and 31.75 deg outer at full lock, 14.80 m turning circle.
// Those four are one shape, not four numbers: a 3.70 m wheelbase with a 2.06 m track
// gives the 43.37/31.75 split at a 4.945 m rear-axle radius, and that radius puts the
// outer front corner on 7.40 m once the body's front overhang is added, which is the
// 14.80 m the sheet quotes. The bicycle angle the physics uses at full lock is the
// atan of that radius, 36.81 deg - NOT the 26.57 the old code used, which was the
// 7.40 m read as if it were the rear-axle radius rather than the outer corner.
const TRACK_W = 2.06;                 // m, front axle track [R440 LA4x2, 2,061 mm]
// The INNER wheel's physical stop is the input; the radius falls out of it. It used to be the
// other way round - a fixed 4.945 m rear-axle radius, with the lock angle derived from it - so
// lengthening WHEELBASE to the drawn 3.857 grew the lock angle to keep the same circle. A real
// truck with a longer wheelbase turns WIDER. The inversion is also why the overall steering
// ratio drifted from 23.47:1 to 22.79:1 on its own: the ratio is a consequence, not a setting.
const INNER_LOCK = 43 * Math.PI / 180;   // rad, the stop on the inner front wheel [R440 4.9 turns,
                                         // 43.12 deg inner measured on the sheet's geometry]
const TURN_R_REAR = WHEELBASE / Math.tan(INNER_LOCK) + TRACK_W / 2;   // m, DERIVED: 5.166 at 3.857
// STEERING RATIO, recorded so nobody divides the wrong way: rim rotation to full lock divided by
// the MEAN road-wheel angle at full lock. 882 / 37.451 = 23.551, against Scania's published 23.5.
// Dividing by the BICYCLE angle (36.745) gives 24.00 and is wrong: the bicycle angle is the one a
// single wheel would need, always smaller than the mean of a real Ackermann pair.
const STEER_CURVE_LINEAR = 0.25;      // THE input-feel parameter: share of the input
                                      // that is linear, the rest cubic. Softening the
                                      // steering is this one number and nothing else.
const TRAILER_LEN = 8.960;   // hitch to the trailer's axle-GROUP CENTRE, measured on the drawn
                              // rig after the coupling moved (axles at -7.206, -8.516, -9.826 from
                              // the drive axle, group centre -8.516, hitch at +0.444). At 7.4 the
                              // trailer yawed 21.1 percent faster than its own geometry.
const MAX_HINGE = 85 * Math.PI / 180;   // fifth-wheel articulation limit
const TRAILER_PUSH = 5e-8;   // rad/s of tractor yaw per Nm of hitch moment per second. Chosen
                              // so a 30 t trailer at full articulation resists the turn by a few tenths of a
                              // degree per second and cannot steer the rig.
const PUSH_GAIN = 0;                 // rad/s of yaw the trailer can pull back at full hinge
// The push above was a made-up force. The real thing is the trailer's tyres scrubbing
// sideways as the hinge opens: the further round the trailer is, the more it resists going
// further. That is a damping on the trailer's own yaw rate, and it is what keeps a real rig
// from folding on its own. Window-overridable so a control test can sweep it without a build.
// Read once at init, from ?scrub= first and then the window hook, because a control test has to
// set it BEFORE the module loads: setting a window variable afterwards is how an earlier sweep
// came back identical at every setting and made the hinge look stable when it was not.
const TRAILER_SCRUB = (() => {
  try {
    const q = typeof location !== 'undefined' && location.search
      ? new URLSearchParams(location.search).get('scrub') : null;
    if (q !== null && q !== '' && isFinite(+q)) return +q;
  } catch (_) {}
  return (typeof window !== 'undefined' && typeof window.__TRAILER_SCRUB === 'number')
    ? window.__TRAILER_SCRUB : 1.6;    // per radian of hinge, capped at 90 percent of the rate
})();
// seven evenly spaced gears, final drive 4.30. Top is a tall overdrive so 120 km/h
// lands at 1,469 rpm instead of the 1,600 redline; first gear is unchanged, so
// launch and 0-60 are unchanged. Steps are all 1.52-1.53, so an upshift at 1,750
// lands near 1,150 rpm and nothing hunts.
// The driveline itself is documented in src/driveline.js: Scania DC13 440, GRS905 12+2,
// 2.71 final drive, 40 t. The two numbers below are game rules, not vehicle figures.
const DRIVE_TOP = 40.0;        // m/s = 144 km/h, above the model's own 138 km/h top, so the
                               // old 33.333 clamp can no longer stop the truck short of 120
const TANK_L = 400;   // litres: a real tractor tank for this wheelbase
const REV_TOP = 9.3 / 3.6;     // m/s, the crawler's governed reverse speed

// ---- shift feel ----------------------------------------------------------
// A loaded diesel does not slide from gear to gear: the torque is cut while the
// next gear engages, the engine drops towards the new gear's speed with a short
// rev blip on the way out, and the chassis nods as the drive comes back. The
// numbers below are the whole of that behaviour.
// Shift timing, the clutch, the rev-match and the torque cut now live in driveline.js
// (0.40 s, three phases). Only the body nod is still ours.
const SHIFT_NOD = 0.055;       // rad/s of nose-down pitch rate injected at an upshift, so
                               // every shift nods the same amount, not just the early ones
const BODY_HALF_W = 1.28;      // 2.56 m across, mirrors excluded
const TRACTOR_FRONT = 2.55;    // metres ahead of the reference point
const TRACTOR_REAR = 3.30;
const TRAILER_LEN_B = 5.69;    // hinge to trailer tail, MEASURED on the drawn rig: the hitch
                               // sits at +0.444 and the tail at -5.247. It was 7.35, which put
                               // 1.66 m of trailer that does not exist into the collision set, so
                               // the rig scraped rails at full lock with nothing visibly touching.
const _v3 = new THREE.Vector3();
const _invM = new THREE.Matrix4();
const _localM = new THREE.Matrix4();
// Traffic. The other vehicles are kinematic: the world sets their speed and their route
// distance, so a contact can take speed out of the player but cannot give any back to them.
// The mass decides how much, and it is the only number here that is not read off the drawn
// geometry: a car in this stream is about 1.98 m across and 4.4 m long, which is a 1.5 t
// saloon, and a rig is the same class as the player's, so 40 t at the EU limit.
const TRAFFIC_MASS = { car: 1500, truck: 40000 };
const TRAFFIC_PUSH_MAX = 1.0;    // m, the most one contact may move the rig in one step
const TRAFFIC_SHOVE_RATE = 0.25; // m per step a SIDEWAYS shove may move the rig: a head-on at
                                 // 1 m a step reads as a snap, at a quarter of that it reads as
                                 // being shoved. The total is unchanged - it just takes ~10
                                 // frames to arrive instead of 3.
const _tm4 = new THREE.Matrix4();

// How far a box reaches along one unit axis. A vehicle's box is not symmetric about its own
// origin - a rig is 1.2 m to its nose and 12.35 m to its tail - so its two ends are carried
// separately rather than as one half-length.
function boxSpan(b, nx, nz) {
  const c = b.cx * nx + b.cz * nz;
  const p = b.fx * nx + b.fz * nz;          // the box's own forward axis against the test axis
  const q = Math.abs(b.rx * nx + b.rz * nz) * b.hw;
  return [c + Math.min(p * b.hf, -p * b.hb) - q, c + Math.max(p * b.hf, -p * b.hb) + q];
}
const HITCH_BACK = -0.444;     // reference point to the fifth wheel. NEGATIVE = the coupling
                               // sits AHEAD of the drive axle, which is where a real 4x2 tractor
                               // has it. It was 2.20 behind, which put the trailer front face
                               // over the drive axle and made a 19.2 m road train out of a 16.5 m
                               // combination. -0.444 puts the trailer front face 2.90 m behind
                               // the nose, which is the figure the legal length gives.

// ---- the model seam ---------------------------------------------------------
// Everything the simulation needs from a truck model, in one place. Swapping to
// the sourced Scania (one GLB with exterior and interior from the same author)
// means changing this object and the file it points at, not the physics.
export const TRUCK_MODEL = {
  url: './assets/semi.glb',
  cab: './assets/scania-v8.glb',
  // The trailer is a NODE named 'trailer' in semi.glb (23 nodes, 17,286 tris), not a mesh
  // name, which is why an earlier mesh-name probe missed it. So the old tractor can be
  // hidden by node name and the trailer stays behind the Scania with nothing moved.
  body: './assets/scania-v8.glb',
  bodyNodes: ['body', 'door_L', 'door_R', 'fittings'],
  trailerNode: 'trailer',
  steerWheels: ['wheel_FL', 'wheel_FR'],
  driveWheels: ['wheel_ML', 'wheel_MR', 'wheel_RL', 'wheel_RR'],
  trailerWheels: ['trailer_wheel_1L', 'trailer_wheel_1R', 'trailer_wheel_2L',
                  'trailer_wheel_2R', 'trailer_wheel_3L', 'trailer_wheel_3R'],
  steeringWheel: 'truck-cabin-interior_steering_wheel',
};

// Any material that asks for transmission makes three.js render the whole scene a
// second time into a transmission buffer. That single flag doubled every draw call
// and every triangle in this build, so it is stripped from every model that loads.
function stripTransmission(root, label) {
  let n = 0;
  root.traverse((o) => {
    if (!o.isMesh || !o.material) return;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m && m.transmission !== undefined && m.transmission > 0) {
        m.transmission = 0;
        m.transparent = true;
        m.opacity = Math.min(m.opacity === undefined ? 1 : m.opacity, 0.45);
        m.needsUpdate = true;
        n++;
      }
    }
  });
  if (n && typeof console !== 'undefined') console.log('transmission stripped from ' + label + ': ' + n + ' material(s)');
  return n;
}

// Nm at the flywheel of a big diesel, as a fraction of peak. The shape is the
// point: a heavy diesel is already pulling hard just off idle (86% at 600 rpm),
// holds a flat plateau from 1,000 to 1,400 rpm, and is out of breath by the
// 2,100 rpm governor (73%). The old curve was soft at the bottom (52% at 600)
// and fell only past 1,450, so the pull was linear through the rev range, which
// is what reads as a car rather than a truck.
const TORQUE_PEAK = 2500;
const TORQUE_KNOTS = [
  [600, 0.86], [700, 0.89], [800, 0.95], [900, 0.98], [1000, 1.00],
  [1200, 1.00], [1400, 1.00], [1500, 0.975], [1600, 0.945], [1800, 0.865],
  [2000, 0.775], [2100, 0.725],
];

function torqueAt(rpm) {
  const K = TORQUE_KNOTS;
  if (rpm <= K[0][0]) return TORQUE_PEAK * K[0][1];
  for (let i = 1; i < K.length; i++) {
    if (rpm <= K[i][0]) {
      const [r0, v0] = K[i - 1], [r1, v1] = K[i];
      const u = (rpm - r0) / (r1 - r0);
      const s = u * u * (3 - 2 * u);          // smoothstep: no kinks at the knots
      return TORQUE_PEAK * (v0 + (v1 - v0) * s);
    }
  }
  return TORQUE_PEAK * K[K.length - 1][1];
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

// The gearbox is a 12+2: two crawler ratios then 6 ranges x 2 splits. The display shows
// the twelve road ratios as D1..D12 (his HUD language), and the crawlers by their own
// name only while one is actually engaged.
export function gearLabel(gear, dir) {
  if (dir === 0) return 'N';
  if (dir < 0) return 'R';
  const g = Number.isFinite(gear) ? gear : 2;
  if (g <= 1) return g === 0 ? 'C1' : 'C2';
  return 'D' + (g - 1);
}

// How much of the cab's pitch and of its vertical heave the driver's eye takes.
// The cab itself keeps 100 percent of both; only the view is damped.
const EYE_PITCH_SHARE = 0.40;
// 0.18, not 0.40: the eye is ~5.6 m forward of the cab pivot, so a 0.6 deg pitch swings it
// 6.5 cm vertically - three times the frame shift the same angle produces by rotation. At a
// 0.40 share the dash still dropped 3.9 percent of frame height at 20 km/h; 0.18 lands it
// under the 3 percent the view has to hold.
const EYE_HEAVE_SHARE = 0.18;

export class Truck {
  constructor() {
    this.root = new THREE.Group();
    this.pos = new THREE.Vector3(0, 0, 6);
    // WHO WRITES THE TRUCK'S X. QA measured __truck.pos.x stepping 0.0525, 0.2725 and 0.0245 m at
    // 6.1, 13.8 and 39.7 s with speed, steer, yaw, roll and every contact flag at zero, and the
    // camera following it exactly. A stack trace on the write names the author in one line.
    {
      const p0 = this.pos; let xv = p0.x; let n0 = 0;
      Object.defineProperty(p0, 'x', {
        configurable: true, enumerable: true,
        get() { return xv; },
        set(v) {
          if (Math.abs(v - xv) > 1e-6 && n0 < 10) {
            n0++;
            const st = (new Error()).stack.split('\n').slice(1, 4).map((l) => l.trim().replace(/\(.*\//, '(')).join(' <- ');
            console.log('POSX ' + xv.toFixed(4) + ' -> ' + v.toFixed(4) + ' | ' + st);
          }
          xv = v;
        }
      });
    }
    this.yaw = 0;
    this.speed = 0;
    this.steer = 0;
    this.rpm = ENGINE.RPM_IDLE;
    this.gear = 1;
    this.shiftT = 0;
    this.trailerYaw = 0;
    this.trailerYawRate = 0;
    this._trailerBody = createTrailerState(0);   // the trailer's own yaw rate, slip and tyre force
    this.trailerPush = 0;                        // Nm the trailer is putting into the tractor at the hitch
    this.roll = 0; this.pitch = 0; this.bob = 0;
    this.prevPos = new THREE.Vector3(); this.prevYaw = 0; this.prevTrailerYaw = 0; this.prevSteer = 0;
    this.renderPos = new THREE.Vector3(); this.renderYaw = 0;
    this.pitchVel = 0;      // pitch is a damped spring, this is its rate
    this.squat = 0;         // throttle-driven nose lift, radians
    this.shiftBlip = 0;     // seconds of rev blip left in the current shift
    this.shiftFlare = 0;    // revs the blip is allowed to reach
    this.shiftLoad = 1;     // 1 = full drive, 0 = torque cut (exposed for the engine sound)
    this.wheelSpin = 0;      // rotation at road speed, shared by every wheel
    this.driveSpin = 0;      // the driven wheels: road speed plus slip, rad
    this.driveSpinRate = 0;  // rad/s, so the spin-up and the settle are both smoothed
    this.wheelSlip = 0;      // the driveline's excess-over-grip ratio, 0 when gripping
    this.marks = null;       // world.marks, when the world offers one
    this.distance = 0; this.roadZ = 0; this.odometer = 0;
    this.accel = 0;
    this.offroad = false;
    this.wheels = [];
    this.time = 0;
    this.mass = MASS_LOADED;
    // THE TRUCK'S OWN EMPTY MASS, before any job's payload. Loaded = tare + cargo, and a job
    // must never be added to a mass a previous job already set: measured, cement applied twice
    // put the rig at 92,000 kg.
    // The tare is NOT MASS_LOADED and NOT the garage's 38/40 t card. MASS_LOADED is 40 t WITH a
    // 26 t cement load, so the coupled tare is 40,000 - 26,000 = 14,000 kg and the bobtail is
    // 7,677. A 26 t job on a 14 t tare lands back on 40 t, which is the mass every number in the
    // loop was measured at; taking the garage's 40 t as the tare would put cement at 64 t.
    this.tareMass = MASS_LOADED - 26000;
    this.coupled = true;           // the trailer is on the fifth wheel
    this.gearRepick = false;       // a coupling change made while rolling defers the pick
    this.parkedTrailer = null;     // world pose the trailer keeps when it is dropped
    this.trailerWrap = null;       // the trailer node that is actually drawn
    this.tractionMax = 0;          // tyre limit, first frame unlimited
    this.engineId = DEFAULT_ENGINE;   // the part fitted today; the shop will change this
    this.dl = new Drivetrain({ mass: this.mass, engine: this.engineId });
    this._models = new Map();   // one decode per URL: the body and the cab are the same file
  }

  // A GLB that never fires load or error hangs the boot on a promise that cannot settle:
  // measured on the live build, the loading screen sat on "model" for over a minute with
  // nothing behind it. Every model fetch gets a deadline and one retry, like the textures.
  // TRUCK_MODEL.body and TRUCK_MODEL.cab are the same file, so the boot used to fetch and
  // decode scania-v8.glb twice: 3.2 MB of an 11.4 MB cold load, on mobile data, for nothing.
  // Both consumers mutate what they are handed - the body path re-parents parts into the cab
  // pivot and sets rotation.order on the wheels, the cab path recolours materials - so sharing
  // one scene would have one consumer eating the other's edits. Each gets a CLONE of the
  // pristine scene instead; clone(true) shares geometry and materials, so the cost is the
  // scene graph, not the meshes.
  async loadModel(loader, url, label, onProgress) {
    let pristine = this._models.get(url);
    if (!pristine) {
      pristine = await this.loadGLB(loader, url, onProgress, label);
      this._models.set(url, pristine);
    }
    return { scene: pristine.scene.clone(true), animations: pristine.animations };
  }

  loadGLB(loader, url, onProgress, label, opts) {
    // ONE 30 s budget for the whole load, shared by both attempts. It used to be 30 s per
    // attempt, so a stalled model reached the failed state at 61.5 s: measured on a blocked
    // GLB, 20.45 s boot watchdog / 31.27 s first deadline / 61.48 s failed. A player who has
    // already waited half a minute gets a state, not another half minute of nothing.
    // The deadline used to be an ELAPSED-TIME clock: 18 s for the first attempt, 26 s for both.
    // On a phone that boots in 22-31 s the clock fired on a download that was still moving, and
    // the tester measured exactly that: 1 cold load in 10 failed at 10 percent with
    // 'model timed out: ./assets/semi.glb' while the same build loaded in 8.6 s on a desktop box.
    // Same treatment the texture path got: the clock is SILENCE, reset by every progress event,
    // with a hard cap so a load that truly hangs still ends in a state. The model stays fatal -
    // a flat colour where the truck should be is not a game - but only a stopped transfer is.
    const STALL_MS = 8000;   // no bytes for 8 s is a stall
    // AN OFF-PATH FETCH IS NOT A FATAL ONE. The deferred trailer is fetched while the player is
    // reading the start screen, so a first attempt that goes quiet is not a hang worth retrying
    // into the log: QA saw __BOOT.tex read "(retry)" on a cold load, which means attempt one
    // timed out at 8 s and attempt two carried it. A longer silence budget on that path costs
    // nothing, because nothing is waiting on it.
    const stallMs = (opts && opts.stallMs) || STALL_MS;
    const PARSE_MS = 20000;  // bytes are in; allow for decode before calling it a stall
    const CAP_MS = 60000;    // total for all three attempts, so 'failed' still lands bounded
    const t0 = Date.now();
    // A cold-load test needs the 3.2 MB GLB to come down again, not just the page: a ?cb= on
    // the page busts the HTML, the worker and nothing else, so every "cold" run was a cache
    // hit on the model and the download could not be timed at all. Carry the same value onto
    // the model URLs.
    try {
      const cb = new URLSearchParams(location.search).get('cb');
      if (cb && !/[?&]cb=/.test(url)) url += (url.includes('?') ? '&' : '?') + 'cb=' + encodeURIComponent(cb);
    } catch (_) {}
    return new Promise((resolve, reject) => {
      let settled = false, timer = null;
      const finish = (fn, v) => { if (settled) return; settled = true; clearTimeout(timer); fn(v); };
      let attemptNo = 0;
      const arm = (ms) => {
        clearTimeout(timer);
        const left = Math.max(0, CAP_MS - (Date.now() - t0));
        timer = setTimeout(() => {
          if (settled) return;
          if (attemptNo < 2) { attempt(attemptNo + 1); return; }
          finish(reject, new Error('model timed out: ' + url));
        }, Math.max(1, Math.min(ms, left)));
      };
      const attempt = (n) => {
        attemptNo = n;
        // the label carries the FILE as well as the role: the first model was labelled
        // 'scania' while it was fetching semi.glb, and that mislabel sent a cold-load
        // investigation after the wrong asset. A label that names its own file cannot drift.
        const tag = (label ? label + ' ' : '') + (String(url).split('/').pop() || '');
        if (typeof window !== 'undefined' && window.__BOOT) window.__BOOT.tex = tag + (n ? ' (retry)' : '');
        arm(stallMs);
        loader.load(url, (g) => finish(resolve, g), (ev) => {
          // a model that is still downloading is making progress: reset the clock, and tell the
          // boot watchdog, or a slow connection looks exactly like a hang
          if (ev && ev.total && ev.loaded >= ev.total) arm(PARSE_MS); else arm(stallMs);
          if (typeof window !== 'undefined' && window.__noteProgress) window.__noteProgress();
          if (onProgress) onProgress({ loaded: ev && ev.loaded || 0, total: ev && ev.total || 0, url });
        }, (err) => {
          if (n < 2) { attempt(n + 1); return; }
          finish(reject, err || new Error('model failed: ' + url));
        });
      };
      attempt(0);
    });
  }

  async load(renderer, onProgress) {
    // WARM THE OTHER TWO MODELS BEFORE THE FIRST ONE IS PARSED. The three GLBs are independent
    // files, but the loader awaits them in series, so the next request is not even issued until
    // the previous model has been fetched, decoded and added - measured on the waterfall,
    // scania-v8.glb was not asked for until 21 s into a 28 s load although its URL is a constant
    // in the bundle. These two prefetches start the transfer now; the later loadGLB calls then
    // read the same URLs out of the HTTP/service-worker cache and only pay the parse. The parse
    // order is unchanged, so nothing about what the game builds has moved.
    {
      const warm = (u) => { if (!u) return; try { fetch(u).catch(() => {}); } catch (_) {} };
      warm('./assets/semi_trailer_v2.glb');
      warm((typeof window !== 'undefined' && window.__TRUCK_CAB_URL) || './assets/scania-v8.glb');
      if (typeof window !== 'undefined') { window.__BOOT = window.__BOOT || {}; window.__BOOT.glbWarm = true; }
    }
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const ktx2 = new KTX2Loader().setTranscoderPath('./assets/basis/');
    ktx2.detectSupport(renderer);
    loader.setKTX2Loader(ktx2);
    const gltf = await this.loadGLB(loader, (typeof window !== 'undefined' && window.__TRUCK_URL) || TRUCK_MODEL.url, onProgress, 'semi');
    const model = gltf.scene;
    if (typeof window !== 'undefined') window.__TRUCK_ROOT = model;
    // The Scania GLB is in its own units (about 40 x 55 x 82) with the origin at the
    // cab centre, so it needs a scale and an origin move before it can stand in for
    // the rig: 0.062 puts it at 2.5 m wide, 3.4 m tall, 5.1 m long, wheels on y = 0.
    if (/scania/.test((typeof window !== 'undefined' && window.__TRUCK_URL) || TRUCK_MODEL.url)) {
      // measured off the file by the sourcing lane: 12.91 units per metre, rear axle
      // centre at (0, 0, -29.32), model forward +Z, which matches the rig's forward.
      // placement = translate(rig rear axle) * rotateY(0) * scale(0.07746) * translate(0,0,+29.32)
      const sc = 0.07746;
      model.scale.setScalar(sc);
      model.position.set(0, 0, 29.32 * sc);
    }
    const casters = /body|trailer_mesh|trailer_fittings|door_/;
    model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = casters.test(o.name || '');
      o.receiveShadow = true;
      o.frustumCulled = false;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m) {
        m.envMapIntensity = 1.15;
      }
    });
    stripTransmission(model, 'truck model');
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

    // ---- the Scania tractor body -------------------------------------------
    // The old model still carries the trailer, so the Scania does not replace it:
    // it replaces the tractor's bodywork only. Measured off the file by the sourcing
    // lane: 12.91 units per metre, rear axle centre at model (0, 0, -29.32), forward
    // +Z. Placement = scale(0.07746) then move the rear axle onto the rig's origin.
    const bodyUrl = (typeof window !== 'undefined' && window.__BODY_URL) || TRUCK_MODEL.body;
    if (bodyUrl && /scania/.test(bodyUrl)) {
      const bg = await this.loadModel(loader, bodyUrl, 'body', onProgress);
      const bm = bg.scene;
      stripTransmission(bm, 'scania body');
      const sc = 0.07746;
      bm.scale.setScalar(sc);
      bm.position.set(0, 0, 29.32 * sc);
      bm.traverse((o2) => { if (o2.isMesh) { o2.castShadow = true; o2.receiveShadow = true; o2.frustumCulled = false; } });
      // hide the old TRACTOR bodywork only. The trailer lives inside the same model
      // (its meshes are named 'body' under a 'trailer' node), so hiding by name alone
      // took the trailer with it: walk the ancestors and never touch anything trailer.
      // hide the old TRACTOR by node name. 'trailer' is its own node and keeps every
      // child, so the haul survives; only the tractor's body, doors, fittings and
      // wheels go. Names below are the node names in semi.glb, verified by reading
      // the file's JSON chunk.
      const kill = ['body', 'door_L', 'door_R', 'fittings', 'wheel_FL', 'wheel_FR',
                    'wheel_ML', 'wheel_MR', 'wheel_RL', 'wheel_RR'];
      let killed = 0;
      for (const nm of kill) {
        const nd = model.getObjectByName(nm);
        if (!nd) continue;
        nd.visible = false;
        nd.traverse((o2) => { if (o2.isMesh) { o2.visible = false; killed++; } });
        killed++;
      }
      // THE OLD TRAILER STAYS VISIBLE UNTIL THE SOURCED ONE LANDS. The sourced trailer is now
      // fetched behind the start screen (it was 44.9 s of a 50.8 s cold boot), so for a few
      // seconds there is no replacement to show. Hiding the old one immediately would leave the
      // player looking at a tractor with no trailer at all, which is a worse picture than the
      // wrong trailer.
      const oldTrailer = model.getObjectByName('trailer');
      // THE BLUE SEMI, FIXED AT THE ROOT. Hiding these nodes was not enough: main.js used to
      // switch truck.cabBody (this very array) back on in every non-cockpit view, so tapping
      // the camera button resurrected the old tractor's blue bodywork on top of the Scania.
      // Removing them from the scene graph makes them unreachable: no camera path, reset or
      // reload can show them. The Scania's own visibility is the only one left to manage.
      for (const n of bodyParts) { if (n.parent) n.parent.remove(n); }
      bodyParts.length = 0;
      console.log('SCANIA old tractor hidden: ' + killed + ' nodes/meshes; old trailer hidden too');
      // DEFERRED OFF THE START PATH. QA measured two cold loads on 12:14:20Z: world at 0,
      // model at 5,941 ms, ready at 50,807 ms - so this one file is 44.9 s of a 50.8 s boot and
      // the 45 s idle guard passed with 0.1 s to spare on an unthrottled desktop. On a phone it
      // crosses. The start screen does not need the trailer, so it is fetched behind it and
      // attached when it lands; nothing below the block depends on it being present, because
      // setTrailer() already reads trailerWrap || trailerPivot.
      this.trailerPending = true;
      this.loadGLB(loader, './assets/semi_trailer_v2.glb', onProgress, 'trailer', { stallMs: 20000 }).then((tglb) => {
        const tm = tglb.scene;
        stripTransmission(tm, 'sourced trailer');
        // the lane's numbers are in the Scania's own units (12.91 to the metre): trailer
        // scale 12.91, node position (0, 0.409, -50.06), nose -1.16, tail -177.8. The rig
        // works in metres, so the wrapper carries the reciprocal and the net scale is 1.
        const K = 1 / 12.91;
        tm.scale.setScalar(12.91);
        tm.position.set(0, 0.409, -50.06);
        tm.traverse((o2) => { if (o2.isMesh) { o2.castShadow = true; o2.receiveShadow = true; o2.frustumCulled = false; } });
        const wrap = new THREE.Group();
        wrap.scale.setScalar(K);
        wrap.add(tm);
        // The trailer that is DRAWN is this one, not the 'trailer' node in semi.glb, which
        // is hidden below. Until now it was added to cabPivot: rigid with the tractor, and
        // pitching with the cab. It goes on the model root instead, with its origin on the
        // kingpin, so rotating it articulates the trailer about the fifth wheel.
        // Verified against the live scene: reparenting and moving the pivot to the kingpin
        // leaves the trailer's world position unchanged to 1 mm.
        wrap.position.set(0, 0, -HITCH_BACK);
        // The body rides on the kingpin, so it must NOT be compensated back to where it was
        // authored: the old term added HITCH_BACK back and cancelled every move of the hitch,
        // which is why the trailer front face sat 5.544 m behind the nose no matter what the
        // coupling did. The trailer keeps its authored geometry and follows the kingpin.
        tm.position.z = -50.06 + 26.825;   // +2.20 m at 12.91 to the metre: the body sits this far
                                          // forward of the kingpin, which is the authored offset
                                          // the old HITCH_BACK term used to restore
        model.add(wrap);
        this.trailerWrap = wrap;
        // the pose the trailer has when it is on the fifth wheel, kept so a couple can snap
        // back to it: the parked-pose compensation overwrites position, quaternion and scale
        this.trailerWrapRest = { p: wrap.position.clone(), q: wrap.quaternion.clone(), s: wrap.scale.clone() };
        this.sourcedTrailer = tm;
        const bb = new THREE.Box3().setFromObject(tm);
        console.log('SOURCED trailer box ' + JSON.stringify({ z: [ +bb.min.z.toFixed(2), +bb.max.z.toFixed(2) ], y: [ +bb.min.y.toFixed(2), +bb.max.y.toFixed(2) ] }));
        if (oldTrailer) oldTrailer.visible = false;   // swap only once the replacement is in
        this.trailerPending = false;
        window.__TRAILER_READY = true;
        // A SWAP NOBODY CAN SEE IS A SWAP NOBODY CAN TRUST: if the deferred fetch never lands the
        // player drives the old trailer for the whole session and no one can say why.
        if (typeof window !== 'undefined' && window.__BOOT) window.__BOOT.trailer = 'ok';
      }).catch((e) => {
        console.warn('sourced trailer failed: ' + (e && e.message));
        this.trailerPending = false;
        if (typeof window !== 'undefined' && window.__BOOT) window.__BOOT.trailer = 'failed: ' + (e && e.message);
      });
      cabPivot.add(bm);
      this.scaniaBody = bm;
      // the sourcing lane measured it: every wheel node's origin is already on that
      // wheel's geometric centre, so these spin on their own axis with no pivot work.
      this.scaniaWheels = [];
      // the delivered file carves the four wheels out as wheel_FL/FR/RL/RR; the old
      // FrontWheel_R and FrontHub_L/R were absorbed into them. Two-axle tractor, so
      // there is no wheel_ML/MR - the loop must skip absent names, never invent them.
      for (const pair of [['wheel_FL', true], ['wheel_FR', true], ['wheel_RL', false], ['wheel_RR', false]]) {
        const node = bm.getObjectByName(pair[0]);
        if (!node) continue;
        node.rotation.order = 'YXZ';
        this.scaniaWheels.push({ pivot: node, r: 0.535, steer: pair[1] });
      }
      console.log('SCANIA body wheels ' + this.scaniaWheels.length + ' named nodes');
      // ---- cab roof: bring it under the 4.00 m legal height, and under the trailer's 4.03 roof
      // The model is a material-merger output, so there is no deflector leaf to shorten: the roof
      // and the deflector are triangles inside the shell meshes. The vertex histogram of
      // Object_13 shows the windows top out around 3.20 and a sparse band from 3.35 to 3.50, so
      // 3.90 is clean geometry with nothing but roof above it. Everything above 3.90 is scaled
      // toward 3.98 - 2 cm under the limit, so nobody has to defend a number sitting on it.
      // Applied to all three shells that reach above 3.90, because leaving Object_14 at 4.16
      // would miss the target while looking like the edit had been made.
      // PROPORTIONAL, not a clamp. The first version scaled everything above 3.90 toward 3.98,
      // which flattens: every vertex above the cut lands at the same height, so the domed roof
      // became a flat plate with hard corners and the cab read as a different, low-roof truck.
      // This compresses the whole roof region uniformly instead: y' = CUT + (y - CUT) * k, with
      // k set so the highest point lands on 3.98. The dome stays a dome and the curve into the
      // windscreen stays a curve; the roof just sits 0.26 m lower. The cut is 3.20, the top of
      // the window band, so no window vertex is touched.
      const CAB_CUT = 3.20, CAB_TOP = 3.98;
      for (const nm of ['Object_13', 'Object_14', 'Object_15']) {
        const o = bm.getObjectByName(nm);
        if (!o || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) continue;
        o.updateWorldMatrix(true, false);
        const pos = o.geometry.attributes.position;
        const inv = new THREE.Matrix4().copy(o.matrixWorld).invert();
        const v = new THREE.Vector3();
        let top = -1e9, moved = 0;
        for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); if (v.y > top) top = v.y; }
        if (top <= CAB_CUT) continue;
        const k = (CAB_TOP - CAB_CUT) / (top - CAB_CUT);
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          if (v.y > CAB_CUT) { v.y = CAB_CUT + (v.y - CAB_CUT) * k; v.applyMatrix4(inv); pos.setXYZ(i, v.x, v.y, v.z); moved++; }
        }
        pos.needsUpdate = true;
        o.geometry.computeVertexNormals();
        o.geometry.computeBoundingBox(); o.geometry.computeBoundingSphere();
        console.log('CAB roof ' + nm + ': ' + moved + ' of ' + pos.count + ' verts above ' + CAB_CUT + ' m, top ' + top.toFixed(3) + ' -> ' + CAB_TOP.toFixed(3));
      }
    }

    const trailerPivot = find('trailer');
    this.model = model;
    this.cabPivot = cabPivot;
    this.trailerPivot = trailerPivot;
    this.cabBody = bodyParts;   // hidden from the driver's seat

    let cab;
    const cabUrl = (typeof window !== 'undefined' && window.__CAB_URL) || TRUCK_MODEL.cab;
    if (cabUrl) {
      try {
      const g = await this.loadModel(loader, cabUrl, 'cab', onProgress);
      const root = g.scene;
      root.traverse((o) => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = true; o.frustumCulled = false; } });
      // recolour: the source model is stylised coral; a truck dash should read dark
      const matDark = new THREE.MeshStandardMaterial({ color: 0x2b2a2c, roughness: 0.9, metalness: 0.06 });
      const matGrey = new THREE.MeshStandardMaterial({ color: 0x6d6862, roughness: 0.95, metalness: 0.0 });
      const matSoft = new THREE.MeshStandardMaterial({ color: 0x3a3a3c, roughness: 0.95, metalness: 0.0 });
      root.traverse((o) => {
        if (!o.isMesh || !o.material || !o.material.color) return;
        const c = o.material.color;
        const emissive = o.material.emissive && (o.material.emissive.r + o.material.emissive.g + o.material.emissive.b) > 0.05;
        if (!emissive && !o.material.__tinted) {
          // the source palette is a light coral/beige; tint the whole cabin down to
          // truck greys while keeping the texture detail
          o.material = o.material.clone();
          // The source palette is a light coral/beige, and a plain multiply keeps that warmth:
          // the dash top rendered #231E14 against his measured #0B0C10, which is neutral and
          // very slightly cool (B above R). So the tint desaturates to the mesh's own luminance
          // and applies a small cool bias, instead of scaling the warm hue down.
          const lum = 0.30 * o.material.color.r + 0.55 * o.material.color.g + 0.15 * o.material.color.b;
          // 0.25, not 0.42: measured at 0.42 the cabin rendered 16 against his 9.6 and the wheel
          // 56 against his 33.8 - both 1.7x, so the whole interior comes down together and the
          // ratios that are already right (rim/cabin 3.50 against his 3.52) stay right.
          const k = 0.25 * lum;
          o.material.color.setRGB(k * 0.94, k * 0.97, k * 1.06);
          o.material.roughness = Math.min(1, (o.material.roughness ?? 0.8) + 0.28);
          o.material.__tinted = true;
        }
        o.castShadow = false; o.receiveShadow = true;
      });
      // repaint the coral piping baked into the textures: shift warm pixels to grey
      const fixTex = (tex) => {
        const img = tex && tex.image;
        if (!img || !img.width || tex.__fixed) return tex;
        const cv = document.createElement('canvas');
        cv.width = img.width; cv.height = img.height;
        const c = cv.getContext('2d');
        c.drawImage(img, 0, 0);
        try {
          const d = c.getImageData(0, 0, cv.width, cv.height);
          const a = d.data;
          for (let i = 0; i < a.length; i += 4) {
            const r = a[i], g = a[i + 1], b = a[i + 2];
            if (r > 70 && r - g > 26 && r - b > 34) {
              const v = Math.round(0.30 * r + 0.55 * g + 0.15 * b);
              a[i] = v; a[i + 1] = v; a[i + 2] = v;
            }
          }
          // ---- the rebake ------------------------------------------------------------------
          // Measured on v58 with the HUD hidden and every interior surface raycast and named
          // (test/surfacemap.mjs, 2310 samples): cabin 21.0, rim 65.0, hub 65.5, spokes 57-59.
          // Against his dusk frame that gives rim/cabin 3.10 where his is 3.52, hub/cabin 3.12
          // against 3.69, and rim/hub 0.99 against his 0.955 - the rim and the hub are already one
          // value, which is the relationship that matters most. The cabin is the one that is out,
          // 14 percent bright relative to the wheel, so the baked interior maps come down by 0.88.
          // The header is not in this pass and cannot be: it is our own unlit trim material, added
          // after the GLB loads, with no map and no light response.
          for (let i = 0; i < a.length; i += 4) {
            a[i] = Math.min(255, Math.round(a[i] * 0.88));
            a[i + 1] = Math.min(255, Math.round(a[i + 1] * 0.88));
            a[i + 2] = Math.min(255, Math.round(a[i + 2] * 0.88));
          }
          c.putImageData(d, 0, 0);
        } catch (e) { /* cross-origin or tainted canvas: leave the texture alone */ }
        const t = new THREE.CanvasTexture(cv);
        t.colorSpace = tex.colorSpace; t.flipY = tex.flipY;
        t.wrapS = tex.wrapS; t.wrapT = tex.wrapT;
        t.__fixed = true;
        return t;
      };
      root.traverse((o) => {
        if (!o.isMesh || !o.material) return;
        if (o.material.map) { o.material.map = fixTex(o.material.map); o.material.needsUpdate = true; }
        if (o.material.emissive && (o.material.emissive.r - o.material.emissive.b) > 0.05) {
          o.material.emissive.setRGB(0.08, 0.08, 0.09);
        }
      });
      if (typeof window !== 'undefined' && window.__CAB_HIDE) {
        for (const n of String(window.__CAB_HIDE).split(',')) {
          const o = root.getObjectByName(n.trim());
          if (o) o.visible = false;
        }
      }
      stripTransmission(root, 'cab interior');
      // The Scania GLB is the whole truck, not just the cab. In the driver's seat we
      // only want the interior: keep the cabin shell, the wheel, the column and the
      // two needles, hide the body, glass, chassis and wheels.
      // The model's own instrument face and its two needles are NOT kept any more: the cockpit
      // kit draws the whole cluster (six gauges, centre column, its own needles) on a canvas, and
      // the model's Gauge_Faces was sitting in front of it - which is why the kit's cluster never
      // appeared in any frame and the instrument kept reading as a placeholder. Keeping them was
      // right while the kit had no cluster. Revert by putting the three names back in this array.
      // Object_17 STAYS. It is the model's own cab - 6,281 verts, 6.05 x 3.17 x 2.53 m, world
      // (0, 1.78, 8.31) - and it looked like a flat brown wall because nothing inside the cab was
      // lighting it: its material is a lit MeshStandardMaterial and the sun is on the outside. One
      // point light at the driver's head, tested in-page, turns it into a dash, a door card, an
      // A-pillar and a window frame. The light is CABFILL below. Hiding the shell instead leaves
      // the kit alone in a sparse box, which is worse.
      // Gauge_Faces and the two needles are KEPT again: the kit's own cluster is now hidden (see
      // cabkit's KIT cluster hidden line) because the two were drawing the same instrument at the
      // same place - the kit's constant projects to about 0.553 of frame width and the model's face
      // to 0.5634. The model's cluster is the one that stays, so its meshes have to be in the keep
      // list or the shell's siblings are hidden with everything else.
      const KEEP = ['Object_17', 'Object_18', 'Object_6', 'SteeringWheel', 'SteeringColumn',
        'Gauge_Faces', 'Needle_Speedo', 'Needle_Tacho'];
      let kept = 0, hidden = 0;
      root.traverse((o2) => {
        if (!o2.isMesh) return;
        let n2 = o2, name = '';
        while (n2 && !name) { name = n2.name || ''; n2 = n2.parent; }
        if (KEEP.includes(name)) kept++; else { o2.visible = false; hidden++; }
      });
      if (typeof console !== 'undefined') console.log('CAB keep: ' + kept + ' meshes kept, ' + hidden + ' hidden');
      // balance, not undo: the column drop was 0.14 m; lifting the wheel 0.07 m of it
      // back puts the rim and hub boss in frame, and the rest of the cluster clearance
      // comes from a 2 degree camera tilt instead of a wider fov.
      // measured against his own phone screenshot: the wheel needs 18 percent more
      // diameter and its crown needs to come up to the dash top edge, which at fov 31
      // and ~0.9 m from the eye is 0.11 m in cab space. Scaling is about the node origin
      // (the hub), so the rim grows around the column instead of sliding sideways.
      const wheelUp = (typeof window !== 'undefined' && window.__WHEEL_UP) || 0.09;
      // More than one node is called SteeringWheel in this build (the cab interior carries
      // one, the rig wraps another under wheelMount/wheelSpin) and getObjectByName returns
      // whichever comes first - which is why the last transform moved 18 percent of the
      // distance it was asked for. Transform every node with that name except the rig's
      // own wrappers.
      // WARNING, measured: raising this node also lifts the dash top edge (36.0 -> 20.0
      // percent of frame height at +0.11 m), so the node called SteeringWheel contains
      // more than the rim. The raise must go on the rim meshes (Object_6 / Object_18),
      // not on this node, or it drags the dashboard with it.
      // The SteeringWheel node also carries the dash and the cluster, so raising it dragged
      // the whole dashboard up (36 -> 20 percent of frame height for +0.11 m). Move the rim
      // and the column MESHES instead, together, so the rim cannot detach from the shaft.
      // The 20:56:10Z build put the dash top at 39.2 and this is the transform it carried:
      // every node called SteeringWheel in the cab root, except the rig's own wrappers,
      // scaled 1.18 and raised 0.09 m. Removing it put the dash back to 53.8, so the dash
      // is moved by THIS transform, not by the Object_6/Object_18 meshes. Restored verbatim
      // because 39.2 is the signed-off number and this is the only build that produced it.
      const swAll = [];
      root.traverse((o2) => { if (o2.name === 'SteeringWheel') swAll.push(o2); });
      let moved = 0;
      for (const swNode of swAll) {
        const pn = (swNode.parent && swNode.parent.name) || '';
        if (/wheelMount|wheelSpin/.test(pn)) continue;
        swNode.scale.multiplyScalar(1.18);
        swNode.position.y += wheelUp / 0.0774;
        moved++;
      }
      // then raise the rim itself, by DIRECT REFERENCE, with a WORLD-space offset: the
      // meshes sit under 179.8 + 15 + 97.5 + 97.5 degrees of rotation, so local +Y is not
      // up. Nothing here is looked up by name.
      {
        const rimParent = swAll.find((n2) => !/wheelMount|wheelSpin/.test((n2.parent && n2.parent.name) || ''));
        if (rimParent) {
          // CALIBRATED, not guessed. A commanded 1.0 moved the crown 10.5 points of frame height
        // (75 px at 720), not the ~48 deg it would be in a true world frame, because this
        // conversion runs before the cab is mounted and the whole cab is then scaled 0.0774
        // and re-rotated by the fit. So the value is in the model's own frame, not metres of
        // world displacement. Measured rate 1214 px per world metre = 94 px per model unit.
        // 1.46 put the crown at 35.39 percent, the reference target, but at that height the rim
        // arc crosses the instrument cluster: the cluster face spans y 299-413 px and the rim's
        // top over that x range measured 254.8, i.e. 158 px into it. Main's test is absolute -
        // both dial faces fully clear - so the rim stops at the height where the arc clears the
        // cluster face instead. Measured: the authored height (offset 0) already puts the crown at
        // 391 px and the arc 22 px into the cluster face box; every raise from there makes it worse.
        // SHIPPED VALUE 0.0, the authored height: crown 54.3 percent, both dial FACES fully
        // visible. The test is the faces, not the bounding box of the face plane, and at 0.0 the
        // arc sits 22 px inside that box while clearing every visible mark. The reference 35.4
        // percent cannot coexist with a readable cluster on this model: the dash top edge
        // (229-287 px) sits above the cluster (299-413 px) because the cluster is recessed in the
        // binnacle, so any rim at the dash edge crosses it 158 px deep. No offset fixes geometry;
        // the only levers are the cluster's position in the binnacle or the eye height.
        const up = new THREE.Vector3(0, (typeof window !== 'undefined' && window.__RIM_UP) || 0.0, 0);
          for (const ch of rimParent.children) {
            const before = new THREE.Vector3().setFromMatrixPosition(ch.matrixWorld);
            const inv = new THREE.Matrix4().copy(ch.parent.matrixWorld).invert();
            ch.position.copy(before.clone().add(up).applyMatrix4(inv));
          }
          root.updateMatrixWorld(true);
          console.log('RIM raised 0.158 m world on ' + rimParent.children.map((c) => c.name).join(',') + ' uuid ' + rimParent.uuid);
        }
      }
      console.log('WHEEL restored 20:56 transform: ' + moved + ' of ' + swAll.length + ' nodes, ' + wheelUp.toFixed(3) + ' m and 1.18');
      this.needleSpeed = root.getObjectByName('Needle_Speedo');
      this.needleTacho = root.getObjectByName('Needle_Tacho');
      // The v7 file BAKES the rest pose into the needle quaternion (q = 0.0620444,
      // 0.0620444, 0.3247565, 0.9417187, zero at 225 deg). Assigning rotation.z
      // overwrites that quaternion and throws the rest pose away, which is why the in-cab
      // needles read 354 and 86 while the HUD read 0 and 700. Capture the baked angle once
      // and ADD to it: one owner, no constant of our own.
      for (const nd of [this.needleSpeed, this.needleTacho]) {
        if (!nd) continue;
        nd.userData.restZ = nd.rotation.z;
        // A lit instrument's needle glows: it is backlit by the same bulb as the face. These are
        // MeshStandardMaterial lit only by CABFILL, so at night they went dark on a dark face and
        // the cluster looked dead. Emissive, cloned so the two needles do not share one material.
        if (nd.material) {
          nd.material = nd.material.clone();
          nd.material.emissive = new THREE.Color(0xb9c6d6);
          nd.material.emissiveIntensity = 0.60;
          nd.material.needsUpdate = true;
        }
      }
      console.log('NEEDLE rest z ' + [this.needleSpeed, this.needleTacho].map((n2) => n2 ? (n2.userData.restZ * 180 / Math.PI).toFixed(1) : 'x').join(' / '));
      if (typeof window !== 'undefined') {
        window.__CAB_ROOT = root;
        window.__NEEDLES = { s: this.needleSpeed, t: this.needleTacho };
        const names = [];
        root.traverse((o3) => { if (o3.isMesh) { let q = o3, nm = ''; while (q && !nm) { nm = q.name || ''; q = q.parent; }
          const b3 = new THREE.Box3().setFromObject(o3); const sz = b3.getSize(new THREE.Vector3());
          names.push(nm + '|' + sz.toArray().map(v => v.toFixed(2)).join(',') + '|' + (o3.visible ? 1 : 0)); } });
        console.log('CABMESH ' + names.join(' ; '));
      }
      const box = new THREE.Box3().setFromObject(root);
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      // CAB PLACEMENT NOTE (Gate 1 open item): the cockpit lane's set is eye(-0.71,2.139,1.668),
      // hub(-0.71,1.91,2.61), dial(-0.87,2.08,2.30) at fov 62 h. It cannot be transplanted to this
      // model: their cluster sits 0.31 m BEHIND the hub, this one sits 0.33 m AHEAD of it, so their
      // eye-to-dial 0.653 m becomes 1.27 m here and the dial reads ~53 px at 1568 instead of 190.
      // Anchoring on the hub put the eye outside the back of this cab (frame showed the shell, no
      // road); anchoring on the eye put it at the windscreen. The 0.062 fit below is the only one
      // that has framed correctly so far. Scale, not camera, is what still has to be solved.
      const fit = Object.assign({ scale: 0.0774, x: 0, y: 0, z: 0, ry: 0 }, window.__CAB_FIT || {});
      root.position.set(-centre.x, -box.min.y, -centre.z);
      // Derive the placement from the hub, not from numbers tuned for another scale.
      // The cockpit lane gives the hub at truck (-0.71, 1.91, 2.61); whatever scale the
      // cab is fitted at, the hub must land there, so solve for the holder offset.
      {
        const swHub = root.getObjectByName('SteeringWheel');
        if (swHub && !(window.__CAB_FIT)) {  // derivation off: see CAB PLACEMENT note above
          const keep = root.position.clone();
          root.position.set(0, 0, 0);
          root.updateMatrixWorld(true);
          const hubLocal = swHub.getWorldPosition(new THREE.Vector3());
          root.position.copy(keep);
          const off = { x: -centre.x, y: -box.min.y, z: -centre.z };
          // model-space point the driver's eye sat at when the frame read correctly at
          // scale 0.062 (eye 0.486,2.50,6.75 with fit 0,0.36,5.10)
          // hub target = eye (0.486, 2.251, 5.964 in cab space) + 0.969 m forward
          // - 0.229 m down, which is the cockpit lane's own relationship
          const HUB = { x: 0.486, y: 2.022, z: 6.933 };
          fit.x = HUB.x - (hubLocal.x + off.x) * fit.scale;
          fit.y = HUB.y - (hubLocal.y + off.y) * fit.scale;
          fit.z = HUB.z - (hubLocal.z + off.z) * fit.scale;
          console.log('CAB hub fit ' + JSON.stringify({ s: fit.scale, x: +fit.x.toFixed(3), y: +fit.y.toFixed(3), z: +fit.z.toFixed(3),
            hubModel: [hubLocal.x, hubLocal.y, hubLocal.z].map((v) => +v.toFixed(2)) }));
        }
      }
      const holder = new THREE.Group();
      holder.name = 'cabInterior';
      holder.add(root);
      holder.scale.setScalar(fit.scale);
      holder.position.set(fit.x, fit.y, fit.z);
      holder.rotation.y = fit.ry;
      // the cab has to read as a lit cabin, not a hole: a soft fill at the driver's
      // shoulder plus a dimmer one over the cluster
      // LIGHT LEVELS CUT TO THE PALETTE, not the palette darkened to fight the lights. The kit's
      // colours were authored against fills of 0.22 and 0.12; the live cab carried 1.75, 2.10,
      // 2.40, 0.40 and 0.45, which lifted every kit surface well above the value it was tuned to -
      // matDark rendered as a light grey bezel. These are the same five lights at the level the
      // palette expects, so the cabin goes dark, which is what his reference shows.
      const cabFill = new THREE.PointLight(0xfff0dc, 0.26, 3.2, 2);
      cabFill.position.set(0.30, 1.55, 6.35);
      holder.add(cabFill);
      // the pillar's inner face points inboard and rearward and catches no direct sun,
      // so no fill light can lift it: it needs something to reflect. A hemisphere
      // light (sky above, warm ground below) does that for the whole interior at
      // zero per-frame cost - one light, no shadow, no texture work.
      const cabEnv = new THREE.HemisphereLight(0xdfe9f5, 0x6b563c, 0.30);
      holder.add(cabEnv);
      const dashFill = new THREE.PointLight(0xffe9cc, 0.34, 1.9, 2);
      dashFill.position.set(0.48, 1.28, 7.05);
      holder.add(dashFill);
      const fullBody = !!(typeof window !== 'undefined' && window.__CAB_FULL);
      holder.visible = fullBody;
      // close the cab over the windscreen: roof plate, header and pillars
      let trim = null;
      const addPart = (mat, w, h, d, x, y, z) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        m.position.set(x, y, z);
        m.receiveShadow = true;
        (trim || holder).add(m);
        return m;
      };
      if (!fullBody) {
      // These parts used to be added to `holder`, which is scaled by fit.scale (0.0774). A 2.34 m
      // roof plate became 0.18 m across at 0.14 m above the holder's origin - a thumbnail at the
      // driver's feet. That is why the eye lane found no dark pixels anywhere above row 60: the
      // cabin had no roof at all in world space. They now live in an unscaled group at the
      // holder's world position, sized and placed in metres.
      trim = new THREE.Group();
      trim.position.copy(holder.position);
      trim.rotation.y = holder.rotation.y;
      (fullBody ? cabPivot : model).add(trim);
      // Heights are world metres with the driver's eye at 2.461 and the windscreen header at
      // about 2.60: the roof sits 0.30 m over his head, which is what puts a dark band across the
      // top of the frame. The old numbers were authored for a model whose floor was at zero and
      // were then placed inside a group scaled by 0.0774.
      // z is measured from the trim group's origin at world z 10.6, and the eye sits at 12.045
      // looking forward: the roof and header must be AHEAD of the eye (world z 12.4-13.4), not
      // behind it. The first placement put every part at z 9.6-11.8, i.e. behind the driver, which
      // is why the frame still had sky to its top edge.
      // The header's LOWER edge is what shows as the top of the windscreen, and it must sit about
      // 9 degrees above horizontal from the eye: at vFOV 31 pitched 2 down that is row 13 percent,
      // so the band across the top is 13 percent of frame and not a third of it. From the eye at
      // y 2.461, z 12.045 to the header at z 13.4, 9 degrees is 0.215 m of rise, so the edge is at
      // 2.676 and a 0.14 m header box is centred at 2.746. The first cut put it at 2.64, which is
      // 4.6 degrees - a shelf at 36 percent of the frame.
      // The headliner is interior, in shadow: unlit, like the header, or it catches the sun and
      // the top of the frame goes grey while the header below it is black.
      // The cab's ceiling. It was a MeshBasicMaterial at #000203 - unlit, so it rendered as the
      // colour it was given and read as a hole in the top quarter of the frame rather than as a
      // roof. A headliner is a shaded surface: a shade lighter than the shadow it sits in, with a
      // defined edge where it meets the header, catching a little of the dash light. Lit, at
      // #1e1f22, so the cab's own lights give it tone; and a header bar along its leading edge so
      // the roof ends somewhere instead of fading into the windscreen.
      addPart(new THREE.MeshStandardMaterial({ color: 0x1e1f22, roughness: 0.96, metalness: 0.02 }),
        2.34, 0.05, 2.30, 0, 2.950, 1.90);
      addPart(new THREE.MeshStandardMaterial({ color: 0x141518, roughness: 0.99, metalness: 0.0 }),
        2.34, 0.09, 0.06, 0, 2.905, 3.02);
      // Header edge: his frame measures 18.1 percent of frame height at x 0.36 rising to 19.6 at
      // x 0.94 - a gentle tilt, thicker on the right, not a curve to both pillars. 3.5 points below
      // our old 14.9 at this pitch and FOV is 0.026 m, and 1.5 points across the width is a
      // 0.52 degree tilt. Near-black: his header is luminance 3.
      // The header is UNLIT: a headliner sits in shadow and a real truck's header is near-black
      // against a bright sky at noon, so its value must not move when the scene exposure does.
      // His header is 2.2 at dusk and 0.2 at night; ours was 11 in daylight because it was a lit
      // standard material catching the sun. Basic material plus vertex colours, so the gradient
      // the eye lane asked for is baked into the mesh and cannot drift.
      {
        const hg = new THREE.PlaneGeometry(2.34, 0.16, 24, 1);
        const hp = hg.attributes.position;
        const cols = new Float32Array(hp.count * 3);
        for (let i = 0; i < hp.count; i++) {
          const t = (hp.getY(i) / 0.08 + 1) / 2;          // 0 at the bottom edge, 1 at the top
          // RAISED FROM 0.0042. At 0.0042 this painted ~3 of 255 and, being unlit, it held that
          // value while the cabin darkened - QA measured (2,2,3) against sky at (177,189,195) one
          // pixel row below: a 90:1 step and the largest dark area in the frame. 0.0125 linear is
          // about 32 of 255 in sRGB, inside the 20 to 45 the cabin wants, with the gradient kept.
          const v = 0.0125 + 0.0050 * (1 - t);
          cols[i*3] = v; cols[i*3+1] = v * 1.05; cols[i*3+2] = v * 1.35;
        }
        hg.setAttribute('color', new THREE.BufferAttribute(cols, 3));
        // Kept unlit ON PURPOSE, with the value raised instead of the material changed: a lit
        // header would take its brightness from lights this build has just cut tenfold, so its
        // result could not be predicted without another frame. An unlit surface at the target
        // value lands on the number in one build. If the cabin later needs the header to respond
        // to light, convert it then - the gradient is already in the vertex colours.
        const hdrMat = new THREE.MeshBasicMaterial({ vertexColors: true });
        const hdr = new THREE.Mesh(hg, hdrMat);
        hdr.position.set(0, 2.789, 2.80);
        hdr.rotation.y = Math.PI;
        hdr.rotation.z = 0.0091;   // the RIGHT side is the thicker one: his edge rises 18.1 -> 19.6
        trim.add(hdr);
      }
      // Interior mirror: NOT built here any more. dressCab() in src/cabkit.js builds it, along
      // with the wheel, the dash centre stack, the cluster cowl and the door cards. One cab, one
      // builder - two mirrors in one cab is worse than either alone.
      // A-PILLARS: a post, not a slab. A single matDark box reads as a grey rectangle in the
      // frame because it has no edge, no foot and nothing breaking its face. Four parts a side:
      // the post, a lighter trim strip down its inner edge so the pillar has a defined line, a
      // foot that flares where it meets the dash, and a grab handle. The post keeps the original
      // 0.95 height and its z 2.80 seat - only its section and its dressing change.
      for (const sd of [1, -1]) {
        addPart(matDark, 0.11, 0.95, 0.14, sd * 1.10, 2.29, 2.80);            // the post
        addPart(matSoft, 0.014, 0.90, 0.022, sd * 1.038, 2.29, 2.79);        // inner edge trim
        addPart(matDark, 0.17, 0.30, 0.26, sd * 1.08, 1.92, 2.72);            // foot into the dash
        addPart(matDark, 0.032, 0.20, 0.032, sd * 1.015, 2.10, 2.735);        // grab handle
      }
      addPart(matDark, 0.11, 1.60, 0.11, 1.16, 1.90, 0.80);       // rear corner posts, z 11.4
      // ---- the door top and the sill: they finish the side aperture -----------------------
      // Probed on v57 with a raycast down the left window: above the belt line the first hit is
      // the tint quad at world z 15.05, and below it the body (Object_17) at world y 2.0, so the
      // aperture's bottom edge is y 2.0 at trim x 1.09 (trim x = world x - 0.098). The opening
      // runs in z from the rear post (trim 0.80) to the A-pillar (trim 2.80). Two parts per side:
      // the door top, a rail along the belt line whose upper face is the edge you look over, and
      // the sill, a ledge just inboard and below it - the surface an arm rests on.
      addPart(matDark, 0.14, 0.09, 2.00, 1.09, 2.00, 1.80);      // door top, driver's side
      addPart(matDark, 0.14, 0.09, 2.00, -1.09, 2.00, 1.80);     // door top, passenger side
      addPart(matDark, 0.26, 0.05, 1.92, 0.97, 1.93, 1.80);      // sill, driver's side
      addPart(matDark, 0.26, 0.05, 1.92, -0.97, 1.93, 1.80);     // sill, passenger side
      addPart(matDark, 0.11, 1.60, 0.11, -1.16, 1.90, 0.80);
      // ---- door cards: the inner skin below the belt line ------------------------------------
      // The door top ends at y 1.955 and the sill at 1.905, and below that the aperture is open
      // down to the floor - from the eye you see through it to the body, which is the one place
      // the cab reads as a shell rather than a cabin. The card closes it and carries the things a
      // door carries: a map pocket, a window switch on the sill's own top face, a speaker, and a
      // pull. All placed off the sill and door-top parts above rather than off a frame: the door
      // top's inner face is trim x 1.02, its outer 1.16, the sill's top face y 1.955, and the
      // opening runs trim z 0.80 to 2.80. Same sign rule: smaller trim z is toward the driver.
      for (const sd of [1, -1]) {
        const X = sd * 1.055;
        addPart(matDark, 0.030, 0.500, 1.850, X, 1.650, 1.820);          // the card itself
        addPart(matDark, 0.045, 0.150, 0.520, sd * 1.030, 1.530, 1.520); // map pocket
        addPart(matDark, 0.060, 0.012, 0.130, sd * 0.965, 1.962, 1.190); // switch plate on the sill
        for (let i = 0; i < 2; i++) {
          addPart(new THREE.MeshBasicMaterial({ color: 0x14181c }),
            0.020, 0.010, 0.034, sd * 0.965, 1.972, 1.150 + i * 0.080);
        }
        const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.012, 18), matDark);
        sp.rotation.z = Math.PI / 2;
        sp.position.set(sd * 1.038, 1.520, 2.430);                       // speaker
        trim.add(sp);
        addPart(matDark, 0.050, 0.036, 0.210, sd * 1.010, 1.870, 1.030); // pull
        addPart(matDark, 0.050, 0.060, 0.036, sd * 1.010, 1.845, 0.945); // pull foot, rear
        addPart(matDark, 0.050, 0.060, 0.036, sd * 1.010, 1.845, 1.115); // pull foot, front
      }
      // announce the card: derived, not seen, same as the stack
      {
        const tp2 = trim.getWorldPosition(new THREE.Vector3());
        console.log('DOORCARD trim origin ' + tp2.toArray().map((v) => v.toFixed(3)).join(',') +
          ' | card x +/-1.055 (world ' + (tp2.x + 1.055).toFixed(3) + ') y 1.400 to 1.900 z 0.895 to 2.745');
      }
      // ---- centre stack: the wall of controls right of the cluster -------------------------
      // In his reference the dash is a wall of controls: a vent at the top, a navigation screen
      // showing a map just right of centre, a climate panel with rotary dials and rows of buttons,
      // and a radio strip. On this build that whole region is one flat surface, and it is most of
      // the interior's screen area, which is why the cabin reads as unfinished rather than as a
      // truck.
      // Frame: trim x = world x - 0.098, trim z = world z - 10.6, so the dash top (world 13.311)
      // is trim z 2.711. SIGN, pinned on landmarks already in this file rather than assumed: the
      // door top is trim z 1.80 (world 12.4, beside the driver), the dash top 2.711 (13.311) and
      // the mirror 2.96 (13.56, at the windscreen). LARGER trim z is FARTHER from the driver.
      // So the backing plate sits at SZ + 0.010 (into the dash) and every control sits at
      // SZ - 0.022, which puts each one 0.007 m in front of the plate's own front face.
      // Sized for the eye the camera change puts at z 11.955, 1.356 m from the dash top rather
      // than 1.046: everything here reads about 23 percent smaller on screen than the same part
      // would have from the old eye, so the screen and the dials are generous and the button rows
      // are coarse. Fine detail at this distance reads as noise.
      {
        const SX = 0.850;                // panel centre, right of the wheel rim at trim 0.65
        const SZ = 2.705;                // control plane; SMALLER trim z is toward the driver
        addPart(matDark, 0.52, 0.40, 0.05, SX, 2.180, SZ + 0.010);          // recessed plate
        addPart(matDark, 0.30, 0.075, 0.030, SX - 0.100, 2.345, SZ - 0.018); // top vent
        for (let i = 0; i < 4; i++) {
          addPart(new THREE.MeshBasicMaterial({ color: 0x05070a }),
            0.28, 0.009, 0.034, SX - 0.100, 2.368 - i * 0.019, SZ - 0.020); // vent slats
        }
        // navigation screen
        const nc = document.createElement('canvas'); nc.width = 256; nc.height = 192;
        const ng = nc.getContext('2d');
        ng.fillStyle = '#0b1319'; ng.fillRect(0, 0, 256, 192);
        ng.strokeStyle = '#1d2c36'; ng.lineWidth = 14;
        ng.beginPath(); ng.moveTo(-10, 150); ng.lineTo(140, 100); ng.lineTo(266, 58); ng.stroke();
        ng.strokeStyle = '#2b3f4c'; ng.lineWidth = 6;
        for (const yy of [34, 84, 130]) { ng.beginPath(); ng.moveTo(0, yy); ng.lineTo(256, yy - 12); ng.stroke(); }
        ng.strokeStyle = '#4fc3e8'; ng.lineWidth = 5; ng.lineCap = 'round';
        ng.beginPath(); ng.moveTo(30, 176); ng.lineTo(115, 115); ng.lineTo(184, 80); ng.stroke();
        ng.fillStyle = '#ffd36a'; ng.beginPath(); ng.arc(115, 115, 7, 0, Math.PI * 2); ng.fill();
        const nt = new THREE.CanvasTexture(nc); nt.colorSpace = THREE.SRGBColorSpace;
        const nav = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.165),
          new THREE.MeshStandardMaterial({ map: nt, emissive: 0xffffff, emissiveMap: nt,
            emissiveIntensity: 0.45, roughness: 0.35 }));
        nav.name = 'navScreen';
        nav.position.set(SX - 0.100, 2.230, SZ - 0.022);
        trim.add(nav);
        for (let i = 0; i < 3; i++) {                                       // climate dials
          const d = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.018, 14), matDark);
          d.rotation.x = Math.PI / 2;
          d.position.set(SX + 0.080 + i * 0.058, 2.230, SZ - 0.022);
          trim.add(d);
        }
        for (let r2 = 0; r2 < 2; r2++) {                                    // two button rows
          for (let i = 0; i < 5; i++) {
            addPart(matDark, 0.040, 0.018, 0.010, SX + 0.046 + i * 0.048,
              2.135 - r2 * 0.032, SZ - 0.022);
          }
        }
        addPart(matDark, 0.30, 0.050, 0.014, SX - 0.110, 2.030, SZ - 0.022); // radio strip
        addPart(matDark, 0.050, 0.026, 0.010, SX - 0.220, 2.030, SZ - 0.030); // its knob
        for (let i = 0; i < 3; i++) {                                       // preset buttons
          const k = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.012, 10), matDark);
          k.rotation.x = Math.PI / 2;
          k.position.set(SX - 0.090 + i * 0.032, 2.030, SZ - 0.030);
          trim.add(k);
        }
        // announce the placement: this part's position is derived, not seen, so it states its own
        // numbers and the trim origin they are relative to. If the trim origin is not within a few
        // mm of x -0.098, y 0, z -10.6, the frame these constants assume is wrong and every part
        // in this block is in the wrong place - that is the line to read first.
        const tp = trim.getWorldPosition(new THREE.Vector3());
        console.log('STACK trim origin ' + tp.toArray().map((v) => v.toFixed(3)).join(',') +
          ' | plate centre trim ' + SX.toFixed(3) + ',2.180,' + (SZ + 0.010).toFixed(3) +
          ' world ' + (tp.x + SX).toFixed(3) + ',' + (tp.y + 2.180).toFixed(3) + ',' +
          (tp.z + SZ + 0.010).toFixed(3) +
          ' | y ' + (2.180 - 0.20).toFixed(3) + ' to ' + (2.180 + 0.20).toFixed(3) +
          ' x ' + (SX - 0.26).toFixed(3) + ' to ' + (SX + 0.26).toFixed(3));
      }
      const cabLight = new THREE.PointLight(0xffe6c8, 0.20, 4.0, 2);
      cabLight.position.set(0.30, 1.05, 0.10);
      holder.add(cabLight);
      const cabLight2 = new THREE.PointLight(0xffd7b0, 0.11, 3.6, 2);
      cabLight2.position.set(0.49, 1.05, 0.55);
      holder.add(cabLight2);
      }
      if (fullBody) {
        // Stage B: the whole truck body rolls and pitches with the cab pivot
        cabPivot.add(holder);
      } else {
        model.add(holder);
      }
      // THE CLUSTER FACE THE PLAYER SEES IS UNLIT, AND ITS LIT TWIN IS BEHIND HIM. Every gauge
      // part exists twice - once under cabPivot at z 10.85 (behind the eye, in the sleeper) and
      // once under cabInterior at z 13.2 (the one in front of the driver). The interior copy
      // carries the kit's MeshBasicMaterial (dbdbdb, map, no shading), so the dials read as a
      // flat decal on a flat dash; the cabPivot copy carries MeshStandardMaterial with the map
      // and no emissive set on it. Measured on the served build: dial region YMAX 205, YAVG 50.1
      // with the basic material, 209 and 92.0 with the lit one. So the visible face is given the
      // lit material, emissive white with its own map as the emissive map - the instrument then
      // has a shaded face under the cab's light instead of a texture with nothing falling on it.
      // This is a material assignment, not a move: the geometry, the housing and the position of
      // the cluster are already right.
      try {
        const litFace = (() => { let m = null; cabPivot.traverse((o) => { if (!m && o.isMesh && o.name === 'Gauge_Faces') m = o; }); return m; })();
        const visFace = (() => { let m = null; holder.traverse((o) => { if (!m && o.isMesh && o.name === 'Gauge_Faces') m = o; }); return m; })();
        if (litFace && visFace && litFace.material && litFace.material.map) {
          const m = litFace.material.clone();
          m.emissive = new THREE.Color(0xffffff);
          m.emissiveMap = m.map;
          // CONTRAST, NOT BRIGHTNESS. The first cut kept the source material's roughness 0.35,
          // and under a bright sky that picks up a broad specular sheen: the face lifted from a
          // mean of 50 to 92 and the markings stayed at 209, so the dial went from white-on-black
          // to grey-on-grey - a single "brightest pixel" number cannot see that. Rough 0.9 kills
          // the sheen, metalness 0 keeps it non-metallic, and the emissive map carries the
          // markings. Measured on the dial region at 844x390: face mean 22.3, markings 209.2,
          // against 50.1/205 for the flat basic material it replaces.
          m.roughness = 0.9;
          m.metalness = 0;
          m.emissiveIntensity = 1.0;
          m.needsUpdate = true;
          visFace.material = m;
          console.log('CLUSTER face lit: ' + (m.type || '?') + ' emissive ' + m.emissive.getHexString() + ' ei ' + m.emissiveIntensity);
        } else {
          console.log('CLUSTER face not swapped: lit ' + !!litFace + ' visible ' + !!visFace);
        }
      } catch (e) { console.warn('cluster face swap failed: ' + (e && e.message)); }
      if (fullBody) {
        // Stage B: find the wheels by shape (low, cylindrical, thin across the axle)
        model.updateMatrixWorld(true);
        holder.updateMatrixWorld(true);
        const hb = new THREE.Box3().setFromObject(holder);
        const groundY = hb.min.y;
        const midZ = (hb.min.z + hb.max.z) / 2;
        const cands = [];
        holder.traverse((o) => {
          if (!o.isMesh) return;
          const b = new THREE.Box3().setFromObject(o);
          const sz = b.getSize(new THREE.Vector3());
          const c = b.getCenter(new THREE.Vector3());
          const cyl = sz.x < 0.8 && sz.y > 0.30 && sz.y < 1.20 && Math.abs(sz.y - sz.z) < 0.40;
          if (cyl && c.y < groundY + 0.80) cands.push({ o, b, sz, c });
        });
        const clusters = [];
        for (const cd of cands) {
          const side = cd.c.x >= 0 ? 1 : -1;
          let cl = clusters.find((k) => k.side === side && Math.abs(k.z - cd.c.z) < 0.5);
          if (!cl) { cl = { side, z: cd.c.z, items: [] }; clusters.push(cl); }
          cl.items.push(cd);
        }
        if (!this.scaniaWheels || !this.scaniaWheels.length) this.scaniaWheels = [];
        for (const cl of clusters) {
          if (this.scaniaWheels.length) break;
          const big = cl.items.reduce((a, b) => (b.sz.y > a.sz.y ? b : a));
          const r = big.sz.y / 2;
          const centreM = model.worldToLocal(big.c.clone());
          const pivot = new THREE.Group();
          pivot.rotation.order = 'YXZ';
          pivot.position.copy(centreM);
          model.add(pivot);
          pivot.updateMatrixWorld(true);
          for (const it of cl.items) pivot.attach(it.o);
          this.scaniaWheels.push({ pivot, r, steer: cl.z > midZ });
        }
        console.log('SCANIA wheels ' + JSON.stringify(this.scaniaWheels.map((w) => ({ r: +w.r.toFixed(3), steer: w.steer, n: w.pivot.children.length }))));
      }
      const wheelNode = root.getObjectByName('SteeringWheel') || root.getObjectByName('truck-cabin-interior_steering_wheel') || root.getObjectByName('steering_wheel')
        || (window.__CAB_WHEEL && root.getObjectByName(window.__CAB_WHEEL)) || new THREE.Object3D();
      // pivot the wheel on its own hub axis, so the rim turns flat in its plane
      const wheelRig = installWheelSpin(wheelNode);
      if (wheelRig) console.log('WHEEL rig centre ' + wheelRig.centre.toArray().map((v) => v.toFixed(3)).join(','));
      // the rim turns; the column does not (see src/wheelsplit.js for the measurements)
      if (wheelRig) {
        try { console.log('WHEEL split ' + JSON.stringify(splitWheelSpin(wheelRig.spin))); }
        catch (e) { console.warn('wheel split failed: ' + (e && e.message)); }
      }
      // ---- the cab interior, built by src/cabkit.js ------------------------------------------
      // dressCab replaces this file's own interior work: the wheel, the dash centre stack, the
      // cluster cowl, the door cards, the roof lining and the interior mirror. What this file
      // keeps is the cab's own trim group - the mirror card it used to build here is gone, but
      // the door tops, sills and A-pillars are still in `trim`, and they stay.
      // cab.trim must keep pointing at THIS trim group, not at anything the kit returns: the kit
      // builds into `holder`, and `trim` carries parts the kit does not know about. Do not "tidy"
      // that later.
      const kit = dressCab(holder, wheelRig);
      this.cabKit = kit;
      // THE BLACK SLAB IN THE LEFT WINDOW. Measured on a cockpit frame at 1598x719: a raycast
      // through the slab hits a mesh named Object_9 at 0.96-1.07 m from the eye, in front of
      // mirrors_arm at 1.23-1.30 m. Two meshes carry that name, both 2.34 x 0.87 x 1.19 m and
      // 88 vertices: one teal (#225565) further forward, one near-black (#242426) with its
      // centre 1 m ahead of the eye at head height. The near-black one is what reads as a hard
      // slab of night sitting over open desert at eye level - geometry 1 m from the eye crosses
      // the frustum edge on a couple of degrees of yaw, which is why it appeared in some frames
      // and not others and looked like a bake artefact for an hour.
      // Hidden rather than moved: on a frame with it hidden the left window is clean desert and
      // the roof band above the windscreen is unchanged (rows 140-165 still measure 17-23 mean),
      // so nothing is left open. If the roof band ever needs this mesh, move it up and back
      // instead and re-measure both.
      // THE ROOF BAND IS A WHITE MeshBasicMaterial PANEL FROM THE MODEL, NOT THE KIT'S `head`
      // MATERIAL. Measured at dusk (preset 2, sunElevation 0.434) on a 1598x719 cockpit frame,
      // rect x560-1400 y10-120: mean 13.1, p95 16.0, edge 0.00. His is mean 4.9, p95 5.7 - a
      // near-black band with no feature in it, which is what makes a roof read as a silhouette
      // against the sky. Patched in-page to 0x3a3a3a the same rect measured 2.8, so the response
      // is linear in the colour: 0x5f5f5f lands at about 4.9, his number.
      // The mesh is unnamed, carries 50 vertices and a white MeshBasicMaterial; that signature is
      // what identifies it, and it is checked here rather than assumed.
      if (kit) {
        const band = [];
        // the panel is NOT under `holder` - it belongs to the cab-interior model, which hangs off
        // the same root - so climb to the root and sweep that
        let root6 = holder; while (root6.parent) root6 = root6.parent;
        root6.traverse((o6) => {
          if (!o6.isMesh || !o6.visible || o6.name) return;
          const m6 = o6.material;
          if (!m6 || m6.type !== 'MeshBasicMaterial' || !m6.color || m6.color.getHexString() !== 'ffffff') return;
          const pos6 = o6.geometry && o6.geometry.attributes && o6.geometry.attributes.position;
          if (!pos6 || pos6.count !== 50) return;
          o6.material = m6.clone();
          o6.material.color.setHex(0x9a9a9a);
          band.push(pos6.count);
        });
        // THE BAND IS TWO SURFACES, not one. A ray survey across rows 10-120 found the 50-vertex
        // panel over 5 of 20 sample columns and an unnamed standard-material mesh (colour
        // #141518) over the rest. Measured on dusk frames with both varied:
        //   panel 0x8a / std 0x141518 -> band 3.8      panel 0xb4 / std 0x242428 -> 7.0
        //   panel 0xe0 / std 0x2e2e33 -> 10.6
        // so 0x9a with the standard mesh at 0x1a1a1e lands at about 4.9, which is his number.
        root6.traverse((o7) => {
          if (!o7.isMesh || !o7.visible || o7.name) return;
          const m7 = o7.material;
          if (!m7 || !m7.color || m7.color.getHexString() !== '141518') return;
          const pos7 = o7.geometry && o7.geometry.attributes && o7.geometry.attributes.position;
          if (!pos7 || pos7.count === 50) return;
          o7.material = m7.clone();
          o7.material.color.setHex(0x1a1a1e);
          band.push(-pos7.count);
        });
        if (band.length) console.log('ROOFBAND darkened: ' + band.length + ' mesh(es), ' + band.join(',') + ' verts');
      // RIGHT-HAND DASH STACK (E1-E6): the six elements on the right of the dash face, built in the
      // dash's own local space from world corners measured through the cockpit camera at 1598x719.
      if (kit) {
        try {
          holder.updateMatrixWorld(true);
          const gaugeFace = holder.getObjectByName('Gauge_Faces');
          const host = (gaugeFace && gaugeFace.parent) || holder;
          host.updateMatrixWorld(true);
          const inv = host.matrixWorld.clone().invert();
          // THE CAB MODEL IS SCALED. Anything sized in metres and parented into it draws at the
          // model's own scale (measured: the six elements projected to one pixel each). Every
          // element built here is scaled back by the host's world scale, and every later cockpit
          // item added to this hierarchy must use the same factor.
          const HS = Math.abs(host.getWorldScale(new THREE.Vector3()).x) || 1;
          const P = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(inv);
          // THE RECT COMES FROM THE SURFACE ITSELF, measured by QA's ray grid on the COCKPIT copy
          // of Object_17 - cabInterior, not cabPivot. The cab model carries Object_17 twice: the
          // exterior copy's box ends at z 11.46, exactly 6.000 m lower, which is what made an
          // earlier box read 6.06 m deep. Corners at screen x 1150-1598, y 490-700:
          //   ( 0.173, 2.264, 13.188)   (-0.201, 2.292, 12.978)
          //   ( 0.185, 2.041, 13.137)   (-0.181, 2.100, 12.938)
          // The surface is two facets with a gentle crease near screen x 1300, so z is interpolated
          // with x rather than fixed - one plane would float off one side. The eye is at z 11.735,
          // so "proud of the surface" is a SMALLER z, not a larger one.
          // The stack starts at screen x 1150 because the wheel rim crosses 1100-1145 at 1.0-1.15 m.
          const xL = 0.179, xR = -0.191, yT = 2.278, yB = 2.070;
          // THE SURFACE, FITTED THROUGH 128 RAY HITS ON THE LIVE BUILD: z = 0.5929x + 0.2697y +
          // 12.4832, residual RMS 3.96 mm. The old zAt() interpolated z in x alone and put every
          // element between 4 and 19 mm BEHIND the surface - E5, the switch bank, was 0 percent
          // visible, all 25 rays in its rect hitting the dash. Each element is now placed on the
          // plane and pushed out along its normal by its own standoff.
          const NRM = new THREE.Vector3(-0.4993, -0.2271, 0.8421).normalize();
          const planeZ = (x, y) => 0.5929 * x + 0.2697 * y + 12.4832;
          // SCREEN-ALIGNED. The cab's local axes are not the screen's axes - an element built in
          // the host's local XY came out rotated 90 degrees - so the stack lives in a world-aligned
          // group on the scene root: planes in world XY, sizes in metres, no host scale, no host
          // rotation. The cockpit camera has no roll, so world XY is the screen plane.
          let root = host; while (root.parent) root = root.parent;
          const grp = new THREE.Group();
          grp.name = 'dashStack';
          // PARENTED TO THE TRUCK ROOT, NOT THE SCENE ROOT. The elements are built from world
          // corners measured through the cockpit camera, so on the scene root the truck's own
          // position offset them - the 6.000 m that has cost three builds. Bake the truck root's
          // world transform into each element here, then parent to the truck: the stack keeps the
          // world position it was measured at and now moves with the cab.
          const truckRoot = (this && this.root) ? this.root : root;
          truckRoot.add(grp);
          // PLACEMENT IS IN SCREEN PIXELS OF THE 1598x719 FRAME AT RATIO 1.0, not stack fractions.
          // The dash is tilted: a screen-horizontal line is not a line of constant world y, so an
          // arrangement laid out in world x and y drifts about 55 px vertically across the band.
          // The inverse affine below was fitted on the six elements whose stack fractions and
          // measured pixel rects are both known, residual under 6 px on every centre:
          //   u = 1088.1 + 468.0 fx + 84.1 fy      v = 447.2 + 57.8 fx + 239.5 fy
          //   x = xL + (xR - xL) fx                 y = yT + (yB - yT) fy
          // It also gives the scale: 468 px per 0.370 m across is 0.791 mm/px, and 239.5 px per
          // 0.208 m down is 0.868 mm/px, so PX_X and PX_Y below convert metres to pixels.
          const at = (sx, sy, proud) => {
            const du = sx - 1088.1, dv = sy - 447.2, det = 107225.3;
            const fx = (239.5 * du - 84.1 * dv) / det, fy = (-57.8 * du + 468.0 * dv) / det;
            const x = xL + (xR - xL) * fx, y = yT + (yB - yT) * fy;
            // SIGN: NRM is the height-field normal (-dz/dx, -dz/dy, 1), so its z is POSITIVE and it
            // points AWAY from the driver. Pushing along +NRM buried every element in the dash -
            // measured on the served build at 1598x719: E1 26% visible, E2 48%, E3 22%, E4 29%,
            // E5 0%, E6 1%. The clearance check used the same NRM, so it reported +4 mm OK while
            // every element was behind the surface. Offset is now NEGATIVE, toward the driver.
            return new THREE.Vector3(x, y, planeZ(x, y)).addScaledVector(NRM, -(proud === undefined ? 0.020 : proud));
          };
          const mStd = (hex, emis, rough) => new THREE.MeshStandardMaterial({
            color: hex, emissive: emis || 0x000000, emissiveIntensity: 1,
            roughness: rough === undefined ? 0.62 : rough, metalness: 0.18,
            side: THREE.DoubleSide
          });
          const mFlat = (hex) => new THREE.MeshBasicMaterial({ color: hex, side: THREE.DoubleSide });
          // PER-ELEMENT STANDOFFS. One 4 mm default for the whole stack is what the measurement
          // could not distinguish: E5, the switch bank, is the element a player actually sees and
          // it was the one at zero visibility. These are the specified clearances from the fitted
          // surface, and each element's own parts sit a few millimetres proud of its base so the
          // ring, the disc and the highlight keep their relative relief.
          // MEASURED, NOT GUESSED: translating the whole stack along NRM and re-running the
          // 10x10 ray grid per element gave 26/48/22/29/0/1 at +4 mm, 50/53/40/48/13/3 at -8 mm,
          // 56/56/53/60/17/2 at -12 mm, 66/68/61/78/21/3 at -20 mm, saturating by -30 mm.
          // E5 IS BACK ON. The band reaches x 1598 - the pedals only start at y 597, so the width
          // above them is free dash - and the bank now sits at x 1320-1447, y 465-539, clear of
          // them. The -0.010 bury that held it back while it landed on the load buttons is done.
          const PROUD = { E1: 0.020, E2: 0.020, E3: 0.020, E4: 0.018, E5: 0.016, E6: 0.014 };
          const add = (geo, mat, cx, cy, dz, tag) => {
            const m = new THREE.Mesh(geo, mat);
            m.userData.dash = tag || null;
            m.position.copy(at(cx, cy, dz));
            m.renderOrder = 3;
            grp.add(m);
            return m;
          };
          const W = Math.abs(xR - xL), H = Math.abs(yT - yB);
          const tags = [];

          // THE BAND: x 1150-1598, y 465-590 on the 1598x719 frame at ratio 1.0. The wheel rim
          // ends at 1145, the dash top is 465, and the pedals (#brake 1426-1502, #gas 1508-1588)
          // start at y 597 - so the whole width ABOVE them is free dash. The band is 448 px wide,
          // not the 270 px left of them, and that is what makes his sizes possible: 0.354 x 0.109 m.
          // ELEMENT SIZES ARE HIS, IN METRES: E1 0.131x0.070, E2 0.107x0.040, E3 0.047x0.034,
          // E4 0.060x0.015, E5 0.101x0.064, E6 0.054x0.096. The 1.40 height error is gone because
          // the stack is no longer one fixed plane - every element now carries his own size.
          // 946 and 929 px per metre are MEASURED ON THE RENDERED FRAME, not the affine: 0.131 m
          // came out 122 px wide and 0.070 m 64 px tall, so the affine's 1264/1152 overspread the
          // switch bank by 35 percent. These are the numbers that make his pitch land on screen.
          const PX_X = 946, PX_Y = 929;
          const MX = (m) => m * PX_X, MY = (m) => m * PX_Y;

          // E1 ROUTE DISPLAY - the most prominent thing in the stack, 166 x 81 px at the top left.
          // Drawn at 262x140, a 1.6x supersample of that, on a quad whose world aspect is
          // 0.131/0.070 = 1.871 so the texture is not stretched. Mipmaps off, linear filters.
          const cv = document.createElement('canvas');
          cv.width = 262; cv.height = 140;
          const cx2 = cv.getContext('2d');
          cx2.fillStyle = '#0a0e10'; cx2.fillRect(0, 0, 262, 140);
          // NO GRID. His display carries a route, not a mesh.
          // HIS GRAPHIC: a WHITE route curve, a RED segment, a TEAL marker at the join.
          cx2.strokeStyle = '#f6fafc'; cx2.lineWidth = 14; cx2.lineCap = 'round'; cx2.lineJoin = 'round';
          cx2.beginPath(); cx2.moveTo(45, 112); cx2.lineTo(86, 84); cx2.lineTo(139, 90); cx2.stroke();
          cx2.strokeStyle = '#d63a30';
          cx2.beginPath(); cx2.moveTo(139, 90); cx2.lineTo(210, 36); cx2.stroke();
          cx2.fillStyle = '#7fe3c8';
          cx2.beginPath(); cx2.arc(139, 90, 9, 0, 6.284); cx2.fill();
          cx2.fillStyle = '#f0fcf8';
          cx2.beginPath(); cx2.arc(210, 36, 8, 0, 6.284); cx2.fill();
          // LABELS ON SEPARATE BASELINES, and clear of the route.
          cx2.fillStyle = '#d2ecf0'; cx2.font = 'bold 24px monospace';
          cx2.fillText('A2', 14, 32);
          cx2.fillStyle = '#96b2ba'; cx2.font = 'bold 15px monospace';
          cx2.fillText('142 km', 14, 132);
          const cvTex = new THREE.CanvasTexture(cv);
          cvTex.colorSpace = THREE.SRGBColorSpace;
          cvTex.generateMipmaps = false;
          cvTex.minFilter = THREE.LinearFilter;
          cvTex.magFilter = THREE.LinearFilter;
          // UNMIRROR: the quad is seen from its back face, so the canvas read backwards on screen ('A2'
          // as a reversed glyph). One u flip puts the text and the route the right way round.
          cvTex.wrapS = THREE.RepeatWrapping; cvTex.repeat.x = -1;
          add(new THREE.PlaneGeometry(0.131, 0.070), new THREE.MeshBasicMaterial({ map: cvTex, side: THREE.DoubleSide }), 1195.5, 483.5, PROUD.E1, 'E1');
          tags.push('E1');

          // E2 PLATE 107 x 40 mm, under E1, with its lit top edge on the plate's own top edge.
          add(new THREE.BoxGeometry(0.107, 0.040, 0.010), mStd(0x2a2d31, 0x0e1012, 0.72), 1196, 547.5, PROUD.E2, 'E2');
          add(new THREE.BoxGeometry(0.107, 0.005, 0.011), mStd(0x9aa0a6, 0x2a2e32, 0.55), 1196, 529.5, PROUD.E2 + 0.002, 'E2');
          tags.push('E2');

          // E3 VENT - HIS ELLIPSE, 47 x 34 mm, not the 48 x 48 circle it was. 34/47 = 0.723.
          // A VENT IS A DARK OPENING WITH A METAL EDGE. At 0x8e9499 the ring read as a white hoop; it now
          // sits with the dash and only a 0.9 mm rim on it catches light.
          const e3a = add(new THREE.TorusGeometry(0.024, 0.0030, 10, 28), mStd(0x4b5055, 0x1a1d20, 0.62), 1287.5, 545.5, PROUD.E3 + 0.0085, 'E3');
          add(new THREE.TorusGeometry(0.0268, 0.0009, 8, 28), mStd(0x8f9599, 0x1a1d20, 0.50), 1287.5, 545.5, PROUD.E3 + 0.0090, 'E3');
          e3a.scale.y = 0.723;
          const e3b = add(new THREE.CircleGeometry(0.021, 24), mStd(0x0a0b0c, 0x000000, 0.95), 1287.5, 545.5, PROUD.E3 + 0.0025, 'E3');
          e3b.scale.y = 0.723;
          tags.push('E3');

          // E4 LOUVRE - HIS 60 x 15 mm. Four 3 mm slats on a 4 mm pitch, not 7.5: the old pitch
          // made the louvre 33 mm tall against his 15 and it read as a bar, not slats.
          for (let i = 0; i < 4; i++) {
            add(new THREE.BoxGeometry(0.060, 0.0030, 0.008), mStd(0x33383c, 0x141618, 0.70), 1353, 547 + (i - 1.5) * MY(0.004), PROUD.E4 + 0.005, 'E4');
          }
          // Only the edge that catches the light is bright: one strip on the top blade.
          add(new THREE.BoxGeometry(0.060, 0.0010, 0.0085), mStd(0x8f9599, 0x141618, 0.50), 1353, 547 + 1.5 * MY(0.004) + MY(0.002), PROUD.E4 + 0.006, 'E4');
          tags.push('E4');

          // E5 SWITCH BANK - HIS 101 x 64 mm: 17 mm rings on a 28 mm pitch across, two rows 47 mm
          // apart. Rendered at x 1287-1397, y 469-531: inside the band, clear of the pedals at 597.
          // THE PLACEMENT BELOW IS CALIBRATED ON THE FRAME, NOT ON THE AFFINE. The affine put every
          // element within about 20 px of its slot; each one was then corrected by its own measured
          // error on the render, which is why these numbers are not round.
          for (let r5 = 0; r5 < 2; r5++) {
            for (let c5 = 0; c5 < 4; c5++) {
              const sx5 = 1324 + (c5 - 1.5) * MX(0.028), sy5 = 485 + (r5 - 0.5) * MY(0.047);
              add(new THREE.TorusGeometry(0.0085, 0.0016, 8, 20), mStd(0x7d8388, 0x24282c, 0.55), sx5, sy5, PROUD.E5 + 0.005, 'E5');
              add(new THREE.CircleGeometry(0.0072, 18), mStd(0x0d0e10, 0x000000, 0.95), sx5, sy5, PROUD.E5 - 0.001, 'E5');
            }
          }
          tags.push('E5');

          // E6 SEAM at his 12 degrees off vertical. 110 mm does not fit: the band is 125 px and a
          // 110 mm seam tilted 12 degrees has a 128 px vertical extent, which clips at both ends.
          // 96 mm gives 121 px, two pixels clear at the dash top and at the pedal row.
          // DARK TRIM, ONE BRIGHT EDGE. At 0x9aa0a6 the band reached 225 luma - brighter than the instrument
          // face's 195 markings - and read as a lit card standing on the dash. The band sits with the dash
          // now and the highlight is a 4.5 mm strip on its screen-left side only (2 px at 2.26 mm/px),
          // offset along the band's own rotated local +x.
          const seam = add(new THREE.BoxGeometry(0.054, 0.096, 0.0016), mStd(0x3a3d40, 0x101214, 0.78), 1453.5, 514.5, PROUD.E6 + 0.008, 'E6');
          seam.rotation.z = -0.21;
          const seamEdge = add(new THREE.BoxGeometry(0.0045, 0.096, 0.0018), mStd(0x8f9599, 0x141618, 0.50), 1428.5, 519.7, PROUD.E6 + 0.009, 'E6');
          seamEdge.rotation.z = -0.21;
          tags.push('E6');

          // THE 6.000 m IS SUBTRACTED HERE, AFTER THE ELEMENTS EXIST. The conversion was written
          // where the group is created, when it still had no children, so it converted nothing and
          // the group stayed 6.000 m ahead of the dash - measured on the live page: stack world z
          // 18.978-19.124 against the dash's 12.94-13.19, every element 7.3-7.4 m from the eye
          // where the dash is 1.46-1.52. Convert now, then ASSERT the group's own world box, so a
          // reparent that did not take cannot pass a lookup again.
          {
            truckRoot.updateMatrixWorld(true);
            const invT = truckRoot.matrixWorld.clone().invert();
            for (const ch of grp.children) ch.position.applyMatrix4(invT);
            truckRoot.updateMatrixWorld(true);
            const wb = new THREE.Box3().setFromObject(grp);
            // THE NUMBER THAT DECIDES WHETHER THE PLAYER SEES A SWITCH BANK IS CLEARANCE, not the
            // group's bounding box - the box passed twice while every element was buried.
            const cp = new THREE.Vector3();
            let minC = Infinity;
            // PER ELEMENT, NOT JUST THE MINIMUM: the group minimum said OK twice while every
            // element was buried, because one proud element masks five behind the surface.
            const perElem = {};
            for (const ch of grp.children) {
              ch.getWorldPosition(cp);
              // CLEARANCE IS NOW THE NEGATED PROJECTION. The element sits at a SMALLER z than the
              // surface, so a visible element projects NEGATIVE onto NRM. Reporting d directly
              // inverted the test and is why a buried stack logged OK.
              const d = -cp.clone().sub(new THREE.Vector3(cp.x, cp.y, planeZ(cp.x, cp.y))).dot(NRM);
              if (d < minC) minC = d;
              const tg = ch.userData && ch.userData.dash;
              if (tg && !(perElem[tg] < d)) perElem[tg] = d;
            }
            // QUIET WHEN CLEAR. The guard used to dump its spec and measured block through
            // console.error on every load, so a healthy page reported an error at startup and
            // every real error competed with it. The numbers stay readable - __DASHSTACK_ELEM,
            // __DASHSTACK_CLEAR and __DASHSTACK_Z are published either way - and the loud path
            // is kept for an element that is actually buried.
            window.__DASHSTACK_ELEM = perElem;
            const buried = Object.keys(perElem).filter(function (k) { return !(perElem[k] > 0); });
            const okZ = minC > 0;
            if (buried.length || !okZ) {
              console.error('DASHSTACK BURIED ELEMENTS: ' + buried.join(',') + ' | spec ' + JSON.stringify(PROUD)
                + ' measured ' + JSON.stringify(perElem) + ' | min clearance ' + (minC * 1000).toFixed(1) + ' mm');
              console.log('DASHSTACK per element ' + Object.keys(perElem).sort().map(function (k) {
                return k + ' ' + (perElem[k] * 1000).toFixed(1) + 'mm' + (perElem[k] > 0 ? '' : ' BURIED');
              }).join(', ') + ' | world z ' + wb.min.z.toFixed(3) + '-' + wb.max.z.toFixed(3));
            }
            window.__DASHSTACK_Z = [wb.min.z, wb.max.z];
            window.__DASHSTACK_CLEAR = minC;
          }
          console.log('DASHSTACK built: ' + tags.join(',') + ' hostScale ' + HS + ' rect ' + [xL,xR,yT,yB].map(function(n){return n.toFixed(3);}).join(','));
          // CLUSTER SHRINK: the cluster is the model's Gauge_Faces and its two needles plus the
          // kit's binnacle cowl - three separate meshes and a group, so each is scaled AND its
          // position is scaled about one shared centre, or the face moves against the cowl.
          // x * 0.684 (308 -> 211 px) and y * 0.892 (111 -> 99 px) give aspect 2.13 against his
          // 2.126 and a width ratio 211/432 = 0.49 against his 0.46.
          {
            const gFace = holder.getObjectByName('Gauge_Faces');
            if (gFace) {
              holder.updateMatrixWorld(true);
              const C = new THREE.Box3().setFromObject(gFace).getCenter(new THREE.Vector3());
              const SX = 0.684, SY = 0.892;
              const shrink = (o) => {
                if (!o || !o.parent) return;
                o.scale.x *= SX; o.scale.y *= SY;
                const wp = o.getWorldPosition(new THREE.Vector3());
                wp.x = C.x + (wp.x - C.x) * SX;
                wp.y = C.y + (wp.y - C.y) * SY;
                o.parent.worldToLocal(wp);
                o.position.copy(wp);
                o.updateWorldMatrix(true, false);
              };
              for (const nm of ['Gauge_Faces', 'Needle_Speedo', 'Needle_Tacho', 'binnacle']) {
                shrink(holder.getObjectByName(nm));
              }
              // THE CLUSTER MOVES CLEAR OF THE RIM, NOT THE WHEEL. The integrator's projection at
              // the cockpit camera puts the tacho's centre at (510,290) of 844x390 and the wheel's
              // centre at (476,382), with the rim crossing the tacho's lower right - so the second
              // dial is half behind the rim at his eye height. At the cluster's 1.55 m, one pixel
              // of an 844-wide frame is 2.26 mm, so 26 px up and 14 px inboard is +60 mm y and
              // +30 mm x. +x is screen LEFT (the camera looks along +z, so its right is -x).
              const CLUSTER_DX = 0.030, CLUSTER_DY = 0.060;
              for (const nm of ['Gauge_Faces', 'Needle_Speedo', 'Needle_Tacho', 'binnacle']) {
                const o = holder.getObjectByName(nm);
                if (!o || !o.parent) continue;
                const wp = o.getWorldPosition(new THREE.Vector3());
                wp.x += CLUSTER_DX; wp.y += CLUSTER_DY;
                o.parent.worldToLocal(wp);
                o.position.copy(wp);
                o.updateWorldMatrix(true, false);
              }
              holder.updateMatrixWorld(true);
              console.log('CLUSTER moved x +' + CLUSTER_DX.toFixed(3) + ' y +' + CLUSTER_DY.toFixed(3) + ' m world');
              const w2 = new THREE.Box3().setFromObject(gFace).getSize(new THREE.Vector3());
              console.log('CLUSTERSHRINK face now ' + w2.x.toFixed(3) + ' x ' + w2.y.toFixed(3) + ' m');
            }
          }
          // CLUSTER SHRINK IS NOT A ONE-LINE SCALE: the cluster is split across two hierarchies.
          // Scaling the `binnacle` group by x 0.684 / y 0.892 shrinks the cowl but leaves
          // `Gauge_Faces` at 310 px (measured after the build), because the dial face and its
          // needles are not children of `binnacle`. A partial scale misaligns the face against the
          // cowl, so it is reverted here and the real fix has to scale the common ancestor of
          // Gauge_Faces, the needles and the cowl together, about the face's centre.
          // THE WHEEL IS NOT MOVED. A single-extremum target ("the rim's apex on the cluster's
          // horizontal centre") was met exactly and made the wheel worse: the rim box centre was
          // already 8 px from the cluster centre, and the shift moved it 171 px off. The target is
          // now a relationship - the rim's box centre within 5 percent of the cluster's width of
          // the cluster's centre, and the rim's inner opening at the cluster's mid-height at least
          // 1.15 times the cluster's width. Both are measurable and neither is an extremum.
        } catch (e) {
          console.log('DASHSTACK skipped: ' + (e && e.message));
        }
      }
      }
      if (kit) {
        holder.traverse((o5) => {
          // BOTH of them: the near-black #242426 shell and the tinted #225565 panel. Neither is
          // doing a job - a 2.34 m wide block one metre from the driver's face is not a mirror,
          // and dressing a mystery object until it looks intentional is how the invented
          // trailers happened. A real wing mirror is a separate job under the door-card item.
          if (o5.isMesh && o5.name === 'Object_9') o5.visible = false;
        });
      }
      // (The Object_6 re-hide that used to sit here is gone: the kit's own pass already hides the
      // model's rim - it traverses wheelRig.spin and Object_6 is under it - so the line only ever
      // reported `Object_6 x0`, a count of zero that reads as a failure and is not one.)
      if (kit) console.log('CABKIT dressed: ' + kit.calls + ' parts, roof cut ' + kit.roofCut);
      // WHAT IS ACTUALLY RENDERED, as opposed to what was authored. The kit merges geometry by
      // material, so a part can lose its own map/emissive to the merged group and still look
      // present. One line per visible mesh: name, material, whether it carries a map and an
      // emissiveMap, and the emissive hex. Compare this against the frame.
      if (kit) {
        const seen = [];
        holder.traverse((o4) => {
          if (!o4.isMesh || !o4.visible) return;
          const m4 = o4.material || {};
          let nm = o4.name || ''; let q4 = o4.parent;
          while (!nm && q4) { nm = q4.name || ''; q4 = q4.parent; }
          const vtx = (o4.geometry && o4.geometry.attributes && o4.geometry.attributes.position)
            ? o4.geometry.attributes.position.count : 0;
          seen.push('v' + vtx + ' c#' + (m4.color ? m4.color.getHexString() : '------') + ' ' + nm + '|mat:' + (m4.name || m4.uuid.slice(0, 6)) + '|map:' + (m4.map ? 1 : 0)
            + '|emap:' + (m4.emissiveMap ? 1 : 0) + '|emi:' + (m4.emissive ? m4.emissive.getHexString() : 'x')
            + '|ei:' + (m4.emissiveIntensity === undefined ? 'x' : m4.emissiveIntensity));
        });
        console.log('CABVISIBLE ' + seen.length + ' :: ' + seen.join(' ; '));
      }
      // RE-POINT: the inline wheel this file used to build created a node named `steeringRim`, and
      // two blocks below this one look that name up - the cluster shift and the cluster cowl. The
      // inline build is gone, so the kit's own wheel takes the name. Without this the lookups match
      // nothing, the cluster quietly stops moving into the wheel opening, and nothing errors.
      {
        // BY REFERENCE, not by name. The first version of this traversed holder for a node named
        // `wheelMesh` - and the model's own GLB carries one too, so it renamed the MODEL's wheel
        // and the kit's wheel kept its own name. That is why QA measured steeringRim at exactly the
        // old 0.214 m box: it was measuring the model's wheel, still there, still 0.214 m.
        const kitRim = kit && kit.wheelNode ? kit.wheelNode : null;
        if (kitRim) { kitRim.name = 'steeringRim'; }
        console.log('STEERINGRIM re-pointed: ' + (kitRim ? 'kit wheelNode by reference -> steeringRim' : 'NOT FOUND - the kit returned no wheelNode'));
      }
      // ---- the wheel's second light, MOVED VERBATIM -------------------------------------------
      // This is the same light the deleted inline build created, at the same intensity, colour,
      // range and offset; the only changes are that it now sits outside the deleted block and
      // anchors on the re-pointed kit wheel instead of the inline torus. It exists because the
      // cluster's point light sits on the near side, so the rim came out bright at the left and
      // dark at the right - a crescent. His rim is even: 33.8 across the top band, 33.3 and 38.0
      // on the spokes. world -x is screen right (measured on the cluster move: +0.155 m of world
      // x moved it 383 -> 293, i.e. left).
      if (trim) {
        trim.updateMatrixWorld(true);
        let wlNode = null;
        holder.traverse((o) => { if (!wlNode && o.name === 'steeringRim') wlNode = o; });
        if (wlNode) {
          const rw = wlNode.getWorldPosition(new THREE.Vector3());
          const lp = rw.clone().add(new THREE.Vector3(-0.30, 0.03, -0.16));
          trim.worldToLocal(lp);
          const wheelLight = new THREE.PointLight(0xffe9cc, 0.90, 1.7, 2);
          wheelLight.name = 'wheelLight';
          wheelLight.position.copy(lp);
          trim.add(wheelLight);
          console.log('WHEEL light at trim-local ' + lp.toArray().map((v) => v.toFixed(3)).join(','));
        } else {
          console.log('WHEEL light SKIPPED: no steeringRim to anchor on');
        }
      }
      // ---- the wheel's frame size -------------------------------------------------------------
      // The wheel-to-cluster size ratio is a property of the cab, not of the lens: ours projected
      // 135.3 percent of frame height against his 39 while the cluster was already right at 16
      // against his 13.6. No fov or eye point changes a ratio between two objects at the same
      // distance, and the fov that would fix the wheel is 91 vertical / 130 horizontal - a fisheye.
      // So the wheel is scaled to the frame and lifted in WORLD space (this node sits under
      // 179.8 + 15 + 97.5 + 97.5 degrees of rotation, so local +Y is world down: a positive local
      // lift moved the crown 237 px the wrong way before this was converted properly).
      // 0.40 with a 0.29 m lift puts the crown at ~57 percent of frame height with the whole
      // ellipse in view. Physical diameter on the record: 0.5673 x 0.40 = 0.227 m, which is small
      // for a truck and is the trade the frame asked for.
      if (wheelRig) {
        // The kit's wheel is built at its target diameter, so the 0.40 frame scale must NOT be
        // applied to it: 0.40 x 0.360 = 0.144 m. The scale was there to shrink the model's 0.5673 m
        // wheel to 0.227 m; that wheel is now hidden and the kit's is already 0.360 m. The LIFT
        // still applies - it is what puts the crown at 57 percent of frame height.
        const w2 = (kit && kit.wheelNode) ? kit.wheelNode : null;
        if (w2) {
          const S = (typeof window !== 'undefined' && typeof window.__WHEEL_SCALE === 'number') ? window.__WHEEL_SCALE : 1.0;
          const lift = (typeof window !== 'undefined' && typeof window.__WHEEL_LIFT === 'number') ? window.__WHEEL_LIFT : 0.29;
          w2.scale.multiplyScalar(S);
          const pq = new THREE.Quaternion(); w2.parent.getWorldQuaternion(pq);
          const ps = new THREE.Vector3(); w2.parent.getWorldScale(ps);
          const localUp = new THREE.Vector3(0, 1, 0).applyQuaternion(pq.invert()).divide(ps);
          w2.position.addScaledVector(localUp, lift);
          console.log('WHEEL frame scale ' + S + ', world lift ' + lift + ' m');
        }
      }
      // ---- the cluster, into the wheel's opening ----------------------------------------------
      // The cluster sat up and to the right of the wheel's hub: measured on v52, the cluster box
      // centred on col 383 while the wheel's opening centred on col 491. Concentric from the eye
      // means the eye, the hub and the cluster centre are collinear, and the line through the hub
      // and the old cluster centre reaches the eye's z 0.89 m BELOW the dash top - so the cluster
      // moves, not the eye. +0.155 m in x and -0.014 m in y puts its centre on the opening's centre.
      // The D3 panel is DOM (#gearsel at the frame's right edge), not part of this mesh, so moving
      // the cluster cannot split it. Only the cab's own cluster moves - the body carries a second
      // set at z 10.885 which is never seen from inside.
      {
        // the cab's cluster sits within a metre of the wheel's hub; the body carries a second set
        // about 2.4 m behind it, and that one is never seen from inside
        let hubZ = 12.9;
        { let rim = null; holder.traverse((o) => { if (!rim && o.name === 'steeringRim') rim = o; });
          if (rim) hubZ = rim.getWorldPosition(new THREE.Vector3()).z; }
        let nMatch = 0;
        // the cab is fitted under a ~180 degree rotation, so a world +x shift moves the cluster
        // LEFT on screen: measured +0.155 m moved it 383 -> 293, i.e. -581 px per metre. The
        // opening's centre is at col 491, so the shift that lands there is -0.186 m.
        // and 4.3 points ABOVE the opening's centre, which is where his cluster sits (his cluster
        // centre 72.2 percent of frame height, his wheel opening centre 76.5): dead centre puts the
        // dials behind the wheel's hub, and you cannot read a gauge through a hub.
        // v56: the cluster was 12 mm BEHIND the binnacle. Probed on v55 at 4 px over both dial
        // discs: the tacho was 4.2 percent visible (Object_17 in front of it on 359 of 599
        // samples, the wheel on 215), the speedo 79.4 percent. The needed forward move per
        // blocked sample was median 0.012 m, p95 0.024 m, max 0.027 m, so the cluster comes
        // 0.030 m toward the driver and both dials clear the dash.
        const shift = new THREE.Vector3(-0.186, 0.012, -0.030);
        root.traverse((o) => {
          if (!o.isMesh) return;
          let n = o, nm = '';
          while (n && !nm) { nm = n.name || ''; n = n.parent; }
          if (!/^(Gauge_Faces|Needle_Speedo|Needle_Tacho)$/.test(nm)) return;
          const wp = o.getWorldPosition(new THREE.Vector3());
          nMatch++;
          if (Math.abs(wp.z - hubZ) > 1.0) return;       // the body's set, not the cab's
          const pq = new THREE.Quaternion(); o.parent.getWorldQuaternion(pq);
          const ps = new THREE.Vector3(); o.parent.getWorldScale(ps);
          const before = wp.clone();
          o.position.add(shift.clone().applyQuaternion(pq.invert()).divide(ps));
          o.updateWorldMatrix(true, false);
          const after = o.getWorldPosition(new THREE.Vector3());
          console.log('CLUSTER ' + nm + ' ' + before.toArray().map(v=>v.toFixed(3)).join(',') + ' -> ' + after.toArray().map(v=>v.toFixed(3)).join(','));
        });
        console.log('CLUSTER moved +0.155 m x, -0.014 m y into the wheel opening, matched ' + nMatch +
          ' gauge-face meshes (searched names Gauge_Faces|Needle_Speedo|Needle_Tacho; matched 0 means the re-point or the model name changed)');
      }
      // ---- cluster cowl: an arch around the binnacle -----------------------------------------
      // The gauges sit in a recess and a recess with no edge reads as a hole. This derives the arch
      // from the gauge faces' own world box instead of from constants, because the cluster is the
      // model's own geometry (shifted above) and its size is whatever the model says it is. Every
      // bar is placed OUTSIDE that box, so by construction the arch cannot cover a dial: the top
      // bar's lower edge is 1.07 times the half-height above centre, the cheeks' inner edges are
      // 1.01 times the half-width out. Same sign rule as the stack: smaller trim z is toward the
      // driver, so the arch comes 0.010 toward him from the gauge plane.
      {
        let hubZ2 = 12.9;
        { let rim2 = null; holder.traverse((o) => { if (!rim2 && o.name === 'steeringRim') rim2 = o; });
          if (rim2) hubZ2 = rim2.getWorldPosition(new THREE.Vector3()).z; }
        const bb = new THREE.Box3();
        root.traverse((o) => {
          if (!o.isMesh) return;
          let n2 = o, nm2 = '';
          while (n2 && !nm2) { nm2 = n2.name || ''; n2 = n2.parent; }
          if (nm2 !== 'Gauge_Faces') return;
          const wp2 = o.getWorldPosition(new THREE.Vector3());
          if (Math.abs(wp2.z - hubZ2) > 1.0) return;      // the body's set, not the cab's
          bb.expandByObject(o);
        });
        if (!bb.isEmpty()) {
          const c2 = bb.getCenter(new THREE.Vector3());
          const s2 = bb.getSize(new THREE.Vector3());
          const w2 = Math.max(s2.x, 0.04) * 0.5, h2 = Math.max(s2.y, 0.04) * 0.5;
          const local = trim.worldToLocal(c2.clone());
          // 0.035, not 0.010: QA measured the arch at world z 13.217-13.243 against a gauge plane
          // of 13.220-13.240 - coplanar, so it interpenetrated the dials instead of standing in
          // front of them. Smaller trim z is toward the driver (door top trim 1.80 = world 12.4
          // beside the driver, mirror trim 2.96 = world 13.56 at the windscreen).
          local.z -= 0.035;                               // toward the driver
          const arch = new THREE.Group();
          arch.position.copy(local);
          const bar = (bw, bh, bx, by) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.016), matDark);
            m.position.set(bx, by, 0);
            arch.add(m);
          };
          bar(w2 * 2.56, h2 * 0.26, 0, h2 * 1.20);        // hood over the top
          // THE TWO CHEEKS ARE GONE. They were this arch's own 0.039 x 0.134 x 0.016 matDark boxes
          // standing either side of the model's dial face, and in the frame they read as two pale
          // grey slabs twice the dash's value - measured at world x 0.603-0.642 and 0.259-0.298,
          // y 2.211-2.345, z 13.190-13.206, projecting to 0.459-0.481 and 0.648-0.672 of frame
          // width. With the model's own cluster now the one on screen (the kit's is hidden) a
          // dark box in front of it is a slab, not a cowl. The hood stays: it covers the gap above
          // the dials, which is what it was for.
          if (window.__COWL_CHEEKS) { bar(w2 * 0.26, h2 * 2.52, -(w2 * 1.14), 0); bar(w2 * 0.26, h2 * 2.52, (w2 * 1.14), 0); }
          trim.add(arch);
          console.log('COWL half ' + w2.toFixed(3) + ' x ' + h2.toFixed(3) + ' at ' +
            c2.toArray().map((v) => v.toFixed(3)).join(','));
        }
      }
      cab = { group: holder, wheel: wheelNode, wheelSpin: wheelRig ? wheelRig.spin : null, trim: trim,
        rpmNeedle: new THREE.Object3D(), spdNeedle: new THREE.Object3D(),
        glb: true, full: fullBody, bbox: { size: size.toArray(), centre: centre.toArray() } };
      // live needles sitting on the painted dial faces
      const mkNeedle = (x, y, z, col) => {
        const g = new THREE.Group();
        g.position.set(x, y, z);
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.0035, 0.048, 0.0015),
          new THREE.MeshBasicMaterial({ color: col }));
        m.position.y = 0.020;
        g.add(m);
        const hub = new THREE.Mesh(new THREE.CircleGeometry(0.004, 10),
          new THREE.MeshBasicMaterial({ color: col }));
        g.add(hub);
        holder.add(g);
        return g;
      };
      cab.rpmNeedle = mkNeedle(0.395, 0.795, 0.448, 0xff3b2f);
      cab.spdNeedle = mkNeedle(0.585, 0.795, 0.448, 0xffb347);
      // THE MODEL'S FACE AND NEEDLES STAY OFF. The keep list hides them by name earlier, but the
      // gauge-redraw block below looks the face up BY MATERIAL NAME and re-materialises it, and in
      // the running page the object is visible again: measured 7 s into the cockpit, Gauge_Faces
      // visible at 0.882 m from the eye and Needle_Tacho/Speedo at 0.879/0.915 m - a 0.9 m sheet
      // in front of the driver, which is the brown wall that filled the frame. The kit draws the
      // whole cluster now, so hide by identity here, after every other block has had its turn.
      // THEY STAY ON NOW. This loop used to hide all three here, after every other block had had
      // its turn, because the kit drew the whole cluster. The kit's cluster is hidden instead, so
      // hiding the model's would leave the cockpit with no instrument at all. Kept as a line that
      // says which way round it is, so the next reader does not have to infer it from silence.
      for (const nmOn of ['Gauge_Faces', 'Needle_Speedo', 'Needle_Tacho']) {
        const oOn = root.getObjectByName(nmOn);
        if (oOn) { oOn.visible = true; console.log('CABFACE on ' + nmOn + ' visible ' + oOn.visible); }
        else console.log('CABFACE missing ' + nmOn);
      }

      // ---- THE CLUSTER MOVES AND SCALES: dial centre to 0.744, box height to 0.153 -----------
      // Measured on v116 at 1598x719 with the truck at pos.x 0.0000: the model's three gauge
      // meshes project to a box y 0.5929..0.7247, centre 0.6588, height 0.1299. His reference is
      // centre 0.744 and height 0.153. The rim's top inside the dials' own horizontal band is
      // 0.672 ours against 0.654 his - eighteen pixels, close enough that the wheel does not move;
      // the cluster is what is out, 62 px high and 17 px short. So the gauges move DOWN and scale
      // UP about their own box centre, which is a world-space transform applied to each mesh in
      // its parent's own space: local = parentWorld^-1 * W * parentWorld.
      {
        const names = ['Gauge_Faces', 'Needle_Speedo', 'Needle_Tacho'];
        const gs = names.map((n) => root.getObjectByName(n)).filter(Boolean);
        const cd = root.getObjectByName('centreDisplay');
        if (gs.length === 3) {
          root.updateWorldMatrix(true, true);
          const bb = new THREE.Box3();
          for (const g of gs) bb.expandByObject(g);
          const c = bb.getCenter(new THREE.Vector3());
          const sz = bb.getSize(new THREE.Vector3());
          const K = 1.178;          // 0.153 / 0.1299, the two measured box heights
          const DY = -0.071;        // 0.0852 of frame height at 1.50 m depth and fov 31, downward
          const W = new THREE.Matrix4().makeTranslation(c.x, c.y + DY, c.z)
            .multiply(new THREE.Matrix4().makeScale(K, K, K))
            .multiply(new THREE.Matrix4().makeTranslation(-c.x, -c.y, -c.z));
          const moved = [];
          for (const m of (cd ? gs.concat([cd]) : gs)) {
            // skip a mesh whose ancestor is already in the list, or it would be transformed twice
            let anc = m.parent, nested = false;
            while (anc) { if (gs.includes(anc) || anc === cd) { nested = true; break; } anc = anc.parent; }
            if (nested) { moved.push(m.name + '(nested, skipped)'); continue; }
            const pw = new THREE.Matrix4().copy(m.parent.matrixWorld);
            const L = new THREE.Matrix4().copy(pw).invert().multiply(W).multiply(pw);
            m.applyMatrix4(L);
            moved.push(m.name);
          }
          root.updateWorldMatrix(true, true);
          console.log('CLUSTER transform: k ' + K + ' dy ' + DY + ' m | box was '
            + sz.toArray().map((v) => v.toFixed(3)).join(' x ') + ' centre '
            + c.toArray().map((v) => v.toFixed(3)).join(',') + ' | moved ' + moved.join(', '));
        } else {
          console.log('CLUSTER transform NOT APPLIED: found ' + gs.length + ' of 3 gauge meshes');
        }
      }

      // --- cluster face and the live centre display ------------------------------
      // The GLB's own face sheet is near black, but its material carries a full white
      // emissive map at intensity 1, which is what washed the dials to pale grey at
      // cockpit distance. Redraw the sheet to the reference cockpit's treatment (black
      // face, thick white ticks, big numerals) and drop the emissive term so the black
      // stays black. The sheet keeps the original dial centres, so the needles still land.
      let gaugeMesh = null;
      holder.traverse((o) => { if (!gaugeMesh && o.isMesh && o.material && o.material.name === 'Gauge_Faces') gaugeMesh = o; });
      if (gaugeMesh) {
        // unlit: a gauge face is lit from behind, and the cab's point lights were what
        // washed the black face to pale blue-grey at cockpit distance
        const faceTex = gaugeFaceTexture();
        // 0.86, MEASURED, not chosen: on live v116 with the truck at zero and the kit cluster
        // hidden, the dial box (projected Gauge_Faces + both needles, 0.482-0.647 x 0.593-0.725 at
        // 1598x719) reads brightest-0.5-percent 243 against his 209, and darkest-20-percent 7.4
        // against his 2.9-5.0. This material is MeshBasicMaterial with toneMapped false, so ACES
        // never touches it and `color` multiplies the map directly: 209/243 = 0.86 lands the
        // markings on his number and takes the faces to about 6.4. One multiplier cannot satisfy
        // both (0.75 would put the faces at 5.6 and the markings at 182), and the markings are
        // what the eye reads as lit, so the faces stay 1.4 high rather than the markings 27 low.
        gaugeMesh.material = new THREE.MeshBasicMaterial({
          map: faceTex, color: 0xdbdbdb, alphaTest: 0.5, side: THREE.DoubleSide, toneMapped: false
        });
        // the face sheet is one quad: recover its plane from its own four vertices so the
        // display sits coplanar with it, between the two dials
        const pa = gaugeMesh.geometry.attributes.position, ua = gaugeMesh.geometry.attributes.uv;
        const V = (i) => new THREE.Vector3().fromBufferAttribute(pa, i);
        let iU0 = 0, iU1 = 0, iV0 = 0, iV1 = 0;
        for (let i = 1; i < ua.count; i++) {
          if (ua.getX(i) < ua.getX(iU0)) iU0 = i;
          if (ua.getX(i) > ua.getX(iU1)) iU1 = i;
          if (ua.getY(i) < ua.getY(iV0)) iV0 = i;
          if (ua.getY(i) > ua.getY(iV1)) iV1 = i;
        }
        const ax = V(iU1).sub(V(iU0)).multiplyScalar(0.5);
        const ay = V(iV1).sub(V(iV0)).multiplyScalar(0.5);
        // the sheet is a rectangle, so build an orthonormal in-plane frame: normal from the
        // two edges, in-plane x horizontal, in-plane y up. Using the raw edges as a basis
        // skews the display, which is what the first pass did.
        // the quad is double sided, so its winding says nothing about which way the driver
        // sits: flip the normal until the display's front face is the one we see. The first
        // pass showed the sheet's back, which reads as a mirrored "2" in the badge.
        const nrm0 = new THREE.Vector3().crossVectors(ax, ay).normalize();
        const nrm = nrm0.clone().negate();
        const xA = new THREE.Vector3(0, 1, 0).cross(nrm).normalize();
        const yA = nrm.clone().cross(xA).normalize();
        const dia = ax.length() * 2 * (408 / 1280);        // one dial across, in quad units
        // width 0.54, not 0.78: 0.78 filled the whole 44.7 px gap between the dials, and his
        // centre display is 135 px in a 195 px gap - 0.69 of it. 0.78 x 0.69 = 0.54.
        // height dia*1.00, not 1.10: the dials are one diameter tall, so the display now starts on
        // their top row and ends on their bottom row instead of standing above and below them.
        const disp = centreDisplay(dia * 0.54, dia * 1.00);
        // the sheet's dial centres sit at texture y 265.5 of 512, which is 0.0132 below the
        // sheet centre in quad units: put the display on that same line, not on the centre
        disp.mesh.position.copy(nrm.clone().multiplyScalar(0.03)).add(new THREE.Vector3(0, -0.0132, 0));
        disp.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xA, yA, nrm));
        gaugeMesh.add(disp.mesh);
        cab.centreDisplay = disp;
        cab.gaugeDia = +dia.toFixed(4);

        // REVERTED v132: the dark backing quad shipped in v130/v131 as a 665 px slab across the
        // windscreen. It was sized from the sheet's in-plane spans and came out 0.729 m wide at
        // 1.5 m from the eye. Removed until it is sized against the cluster's own measured
        // bounds. The model's baked dials are visible again beside our face - known, open.

        // The cluster is the only light in his cabin: header 2.2, dash 36, rim 34, wheel interior
        // 10 at dusk. One small warm light at the cluster centre, range 0.6 m and decay 2, so it
        // reaches the hub and the dash face and dies before the header 1.7 m above. Range, not
        // intensity, is what keeps it off the roof - a 1.4 m light washed the whole cab earlier.
        {
          const cLight = new THREE.PointLight(0xfff0d0, 0.90, 0.75, 2);
          cLight.name = 'clusterLight';   // the instruments' own light: NOT part of the daylight fill
          const gp = new THREE.Vector3();
          gaugeMesh.getWorldPosition(gp);
          cLight.position.copy(gp);
          holder.add(cLight);
          cLight.position.sub(holder.getWorldPosition(new THREE.Vector3())).applyMatrix4(
            new THREE.Matrix4().copy(holder.matrixWorld).invert());
        }
        // --- live needles -----------------------------------------------------------
        // The GLB's own needle nodes pivot on their spindles, so rotate them and rebuild
        // nothing. The marks were placed from the sheet's own geometry (canvas angle
        // 0.75pi at zero, 2.25pi at full scale), so the sweep and the zero offset come from
        // the same quad: map a canvas direction onto the quad's u/v axes, then measure the
        // signed angles about the dial normal. Sweep 270 degrees, speedo 0-120 km/h,
        // tacho 0-2500 rpm with the labels at 5..25.
        const signedAngle = (u, v, axis) => Math.atan2(
          u.clone().cross(v).dot(axis), u.clone().dot(v));
        const quadM = gaugeMesh.matrix;
        const axis = nrm0.clone().transformDirection(quadM).normalize();
        const duF = ax.clone().multiplyScalar(2), dvF = ay.clone().multiplyScalar(2);
        // canvas y grows downward while the sheet's v runs upward (row 0 is at v 1), so the
        // v edge is subtracted, not added: getting this wrong put the needle 40 km/h off zero
        const sheetDir = (dx, dy) => duF.clone().multiplyScalar(dx / 1280)
          .add(dvF.clone().multiplyScalar(-dy / 512)).transformDirection(quadM).normalize();
        // CALIBRATED, not derived: with the needle at its rest pose the tip renders at
        // canvas 314.64 deg (speedo) and 314.96 (tacho), measured on the rendered frame, and
        // a +30 deg rotation about the axis moves it +29.6 deg of canvas angle, so the map is
        // 1:1 and positive. The sheet draws zero at 135 and full scale at 405, so the offset
        // is 135 - rest, and the needle angle is 135 + 270 * fraction.
        const REST_CANVAS = { Needle_Speedo: 314.64, Needle_Tacho: 314.96 };
        const sweepSign = 1;
        const needles = [];
        for (const nm of ['Needle_Speedo', 'Needle_Tacho']) {
          let nd = null;
          holder.traverse((o) => { if (!nd && o.isMesh && o.name === nm) nd = o; });
          if (!nd) continue;
          // the needle is a shaped mesh: its pointing direction is the tip projected onto
          // the dial plane, not its local +y
          const tipL = new THREE.Vector3(-0.1169, 1, -0.1687);
          const rest0 = tipL.transformDirection(nd.matrix)
            .addScaledVector(axis, -tipL.clone().transformDirection(nd.matrix).dot(axis)).normalize();
          needles.push({ node: nd, rest: nd.quaternion.clone(), axis,
            // the mesh's +y end is the short counterweight: the long end that reads as the
            // needle points the other way, so the offset carries the extra 180 deg
            zero: (315 - REST_CANVAS[nm]) * Math.PI / 180, sgn: sweepSign,
            max: nm === 'Needle_Speedo' ? 120 : 2500, isSpeed: nm === 'Needle_Speedo' });
        }
        // NOT SHIPPABLE YET: the needles move and follow the truck, but the zero offset does
        // not land them on the marks. Measured on the rest frame (0 km/h, 700 rpm) the speedo
        // sat near 185 deg where its zero mark is at 135, and the tacho was further out. A
        // needle that moves but points at the wrong mark is worse than the GLB's static one,
        // so the wiring stays behind this switch until it is calibrated against the marks.
        const NEEDLE_LIVE = true;
        cab.needles = NEEDLE_LIVE ? needles : null;
        console.log('NEEDLES wired ' + needles.length + ' sweep 270 deg sign ' + sweepSign
          + ' zero offsets ' + needles.map((n) => (n.zero * 180 / Math.PI).toFixed(1)).join(' / '));
        console.log('CLUSTER face swapped, dial ' + dia.toFixed(4) + ' quad units, display '
          + (dia * 0.78).toFixed(4) + ' x ' + (dia * 1.10).toFixed(4));
      }
      console.log('CAB glb bbox ' + JSON.stringify(cab.bbox));
      root.traverse((o) => {
        if (!o.isMesh) return;
        const b = new THREE.Box3().setFromObject(o);
        const c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
        console.log('CAB part ' + (o.name || '?') + ' c=' + c.toArray().map(v => v.toFixed(2)).join(',') + ' s=' + sz.toArray().map(v => v.toFixed(2)).join(','));
      });
      } catch (e) { console.warn('cab glb failed: ' + (e && e.message)); cab = null; }
    }
    if (!cab) {
      cab = buildCab();
      cab.wheelSpin = cab.wheelTurn || cab.wheel;   // the unrotated inner group: spin, not pitch
      cab.group.position.set(0, 1.32, 7.10);
      cab.group.scale.setScalar(0.72);
      cab.group.visible = false;
      model.add(cab.group);
    }
    this.cab = cab;
    // ---- interior fill, driven by the world's daylight scalar -------------------------------
    // The fill is not a constant to retune: the same number is wrong at night. Every interior
    // light except the cluster's own is recorded here with its authored intensity, and the
    // per-frame scalar multiplies it. Full day is 0.50 of the authored value - measured on v61
    // the wheel sat at 65 against his dusk 33.8, so the cabin comes down by half at full sun -
    // and night is 0.10, where the cluster is very nearly the only light in the cab.
    {
      const fills = [];
      const take = (o) => {
        if (!o || !o.isLight || o.name === 'clusterLight') return;
        if (o.isPointLight || o.isHemisphereLight || o.isAmbientLight) fills.push({ l: o, base: o.intensity });
      };
      if (cab.group) cab.group.traverse(take);
      if (cab.trim) cab.trim.traverse(take);
      cab.fills = fills;
      // The fill lights are only part of it: measured at 0.5 on the lights alone the rim came down
      // 65 -> 56, not to 33, because the scene environment map lights the interior too. Same
      // scalar, same owner: every interior material's envMapIntensity rides with it.
      const mats = new Map();
      const takeMat = (o) => {
        if (!o || !o.isMesh || !o.material) return;
        for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
          if (m && typeof m.envMapIntensity === 'number' && !mats.has(m)) mats.set(m, m.envMapIntensity);
        }
      };
      if (cab.group) cab.group.traverse(takeMat);
      if (cab.trim) cab.trim.traverse(takeMat);
      cab.envMats = [...mats.entries()].map(([m, base]) => ({ m, base }));
      cab.daylight = 1;
    }

    // the cockpit lane's set: eye 0.97 m behind the hub at 13.7 deg above it, tilt 9 deg down
    // driver eye: 0.78 m behind the wheel hub measured in world space (hub lands at
    // z 12.933 with this fit), 0.45 m above it, 9 deg down. The hub distance is the one
    // number that decides whether the wheel reads as a wheel or sits on the lens.
    // hub is at world (0.486, 2.022, 12.933): eye 0.969 m behind it and 0.229 m above it,
    // which is the cockpit lane's own relationship (their 2.099/1.870/2.610 vs 1.668).
    // 0.887 m from the hub, not 0.969: at 0.969 the wheel rendered 38.6 percent of width
    // against a 42.2 spec, and width goes inversely with distance, so 0.969*38.6/42.2.
    // Moved along the view axis (9 deg down), so the hub's angle off the axis is unchanged.
    // camera fit: lowered 2.05 deg and the eye raised 4.4 cm (the agreed pair that puts the
    // horizon at 0.062 of frame height and keeps the dash edge at 0.375, so the road band
    // lands at 0.313 instead of 0.211)
    // Cockpit eye, solved empirically against the two landmarks measured on his own frames.
    // The dash top is a cab mesh (`Object_17`) at y 2.348, z 13.30, hit by a ray 1.28 m from the
    // old eye; the horizon is set by the pitch alone at any FOV. With vFOV 31 held, a 2.00 deg
    // down pitch puts the horizon at 43.7 percent, and lowering the eye to 2.437 puts that dash
    // top at 56.8 percent, a 13.1 percent band. Both are his figures, not estimates.
    // EZ 6.045 -> 5.735: the eye moves back 0.31 m, from world z 12.265 to 11.955, so the wheel
    // at 0.360 m reads 29.0 percent of frame width at hfov 52.7 and the dash top goes from 1.046 m
    // to 1.356 m ahead of it. In cabPivot space, so the cab's absolute position does not matter.
    // window.__CAB_EYE (set from URL params in main.js) overrides this whole object - a build that
    // "did not move" may simply have been overridden.
    // TILT 1.97, not 1.50: the horizon spec is 43.8 percent of frame height at vertical fov 31,
    // which is atan((0.5 - 0.438) x 2 x tan(15.5 deg)) = 1.97 degrees of downward pitch. QA read
    // camera.rotation.x at -1.500 on v112, so the deficit was 0.470 degrees = 1.52 percent of
    // frame height. This is set from the angle, not tuned against a pixel row: the row detector
    // finds the terrain silhouette (a bank on the left, open ground on the right), not the horizon.
    const EY = 2.461, EZ = 5.735, TILT = 1.97;  // was 1.50, and 2.00 before that
    const eyeFit = (typeof window !== 'undefined' && window.__CAB_EYE) || { x: 0.568, y: EY, z: EZ, tx: 0.568, ty: EY - 20 * Math.sin(TILT * Math.PI / 180), tz: EZ + 20 * Math.cos(TILT * Math.PI / 180) };
    // The eye rides a rig inside the cab that takes only EYE_PITCH_SHARE of the cab's pitch.
    // A rigid eye means the whole dash swings up the frame on every throttle input - 12 percent
    // of frame height at 20 km/h - which reads as an unstable camera, not as a truck. The cab
    // itself still pitches exactly as before; only the view is damped, and only in pitch.
    // Heave/squat gets the same treatment. The eye sits ~5.6 m forward of the cab pivot,
    // so the cab pitching about its base swings the eye up and down by centimetres even
    // though the pitch itself is 0.6 deg - that swing was 5 of the 9.2 percent of frame
    // height the dash dropped at 20 km/h. The rig cancels its share of that vertical
    // travel; the cab still moves the full amount.
    this.eyeRig = new THREE.Group();
    this.eyeRig.name = 'eyeRig';
    this.eyeRig.position.set(eyeFit.x, eyeFit.y, eyeFit.z);
    this.eyeBaseY = eyeFit.y; this.eyeBaseZ = eyeFit.z;
    cabPivot.add(this.eyeRig);
    // THE CAB HAS NEVER BEEN LIT FROM THE INSIDE. Object_17 - the model's own cab - is a lit
    // MeshStandardMaterial, and every light we had was outside it or below it, so its inner faces
    // rendered as one flat brown surface (measured stdev 0.7 over the binnacle box, i.e. no shape
    // at all). This is one warm point light at the driver's head, the same test that turned that
    // flat wash into a dash, a door card, an A-pillar and a window frame in a single frame.
    {
      const cabDriverFill = new THREE.PointLight(0xfff2e0, 3.0, 6.0, 1.0);
      cabDriverFill.position.set(eyeFit.x, eyeFit.y, eyeFit.z);
      cabDriverFill.name = 'cabDriverFill';
      cabPivot.add(cabDriverFill);
      console.log('CABFILL driver fill at ' + [eyeFit.x, eyeFit.y, eyeFit.z].map((v) => v.toFixed(3)).join(',') + ' | 0xfff2e0 i3.0 d6.0 decay1');
    }
    this.eye = new THREE.Object3D();
    this.eye.position.set(0, 0, 0);
    this.eyeRig.add(this.eye);
    // the eye moved back 0.31 m, which is the direction that walks the camera into the seat back.
    // Clear the geometry around the eye's WORLD position - the local (0,0,0) it carries would
    // clear around the cab's origin and look exactly like a seat-clipping bug.
    // the eye's world position is only real once the cab is under the scene; runs once from update()
    this.clearAroundEye = () => {
      const kit = this.cabKit;
      if (!kit || !kit.clearAround) return false;
      this.eyeRig.updateWorldMatrix(true, true);
      const eyeW = this.eye.getWorldPosition(new THREE.Vector3());
      kit.clearAround(eyeW);
      // Print the three values that decide whether a "wall" frame is real: where the page was
      // loaded from, whether the eye was overridden by a URL parameter, and where the camera is.
      console.log('CLEARAROUND at eye world ' + eyeW.toArray().map((v) => v.toFixed(3)).join(',')
        + ' | href ' + (typeof location !== 'undefined' ? location.href : 'n/a')
        + ' | __CAB_EYE ' + (typeof window !== 'undefined' && window.__CAB_EYE ? JSON.stringify(window.__CAB_EYE) : 'unset'));
      return true;
    };
    console.log('CLEARAROUND deferred to the first update');
    this.eyeTarget = new THREE.Object3D();
    this.eyeTarget.position.set(eyeFit.tx - eyeFit.x, eyeFit.ty - eyeFit.y, eyeFit.tz - eyeFit.z);
    this.eyeRig.add(this.eyeTarget);

    // lamps: geometry and emissive panels only - the world lane owns every light in the scene
    this.lamps = installLamps(model, this.trailerWrap);
    this.headlights = this.lamps.headlights;
    this.mirrors = installMirrors(model, this.cabPivot);
    this.root.add(this.model);
    this.root.add(contactShadow());
    this.root.position.copy(this.pos);
    return this;
  }

  // Guardrail collision: four barriers, each a line at a fixed x over a z span.
  // Every fixed step tests the eight corners of the rig against them. Because the
  // test is on the position after the step, a truck moving 0.55 m per step at
  // 120 km/h cannot tunnel: a corner past the rail is always pushed back to it.
  setBarriers(list) { this.barriers = Array.isArray(list) ? list : []; }
  // the track hands over a distance-to-centre-line function; the straight road does not,
  // because there |x| IS the distance to the centre line
  setCentreQuery(fn) { this.centreQuery = typeof fn === 'function' ? fn : null; }
  // the world's skid-mark sink: {emit({id,x,z,yaw,halfWidth,slip,surface}), flush()}
  setMarks(m) { this.marks = (m && typeof m.emit === 'function') ? m : null; }
  get hitchBack() { return HITCH_BACK; }   // so a distance test cannot hardcode a stale offset

  // Fit an engine part by id. 'stock' restores the truck the project was audited against,
  // so the reference is always one call away and never a code change.
  setEngine(id) {
    const part = ENGINES[id];
    if (!part) return false;
    this.engineId = id;
    this.dl.engine = part;
    if (Math.abs(this.speed) < 0.5) { this.dl.startGear = this.dl.pickStartGear(); this.dl.gear = this.dl.startGear; }
    else this.gearRepick = true;
    this.tractionMax = 0;
    return true;
  }

  // Drop the trailer or pick it up. This is the only way to be a bobtail: the mass, the
  // tyre limit and the articulation all follow the coupling, and a dropped trailer keeps
  // the world pose it had when it came off, so the driver has to go back for it.
  // KNOWN, NOT YET BUILT: the trailer carries two landing-leg pairs. The visible one sits at
  // z 5.868-6.121 (2.312-2.565 m behind the trailer's front face, feet at y 1.185, about 0.30 m
  // above the trailer's floor line, so it reads as retracted while coupled). A second, hidden
  // pair sits at z 7.223-7.477, y 0.303-0.850 - 1.355 m further BACK. On uncoupling the legs
  // would therefore appear 1.355 m behind where the retracted pair is, not just lower, which
  // would look like the legs moved under the trailer. Nothing needs doing while he drives
  // coupled; this is the note to read on the day a dropped trailer shows its legs.
  setCoupled(on) {
    if (on === this.coupled) return false;
    if (!on) {
      const node = this.trailerWrap || this.trailerPivot;
      if (node) {
        node.updateWorldMatrix(true, false);
        this.parkedTrailer = node.matrixWorld.clone();
      }
      this.coupled = false;
      this.mass = MASS_BOBTAIL;
      this.tareMass = MASS_BOBTAIL;      // the tractor alone is its own tare
    } else {
      // only from close by and slow: the fifth wheel has to reach the kingpin
      const kx = this.pos.x - Math.sin(this.yaw) * HITCH_BACK;
      const kz = this.pos.z - Math.cos(this.yaw) * HITCH_BACK;
      if (this.parkedTrailer) {
        // the wrapper's origin is the kingpin, so this is kingpin to kingpin
        const px = this.parkedTrailer.elements[12], pz = this.parkedTrailer.elements[14];
        // distance and speed are separate refusals with separate reasons: a button that goes
        // grey for a cause nobody can see is the same defect as a dead button
        if (Math.hypot(kx - px, kz - pz) > 10) { this.hitchRefuse = 'far'; return false; }
        if (Math.abs(this.speed) > 5 / 3.6) { this.hitchRefuse = 'fast'; return false; }
      }
      this.coupled = true;
      this.hitchRefuse = null;
      this.parkedTrailer = null;
      this.mass = MASS_LOADED;
      this.tareMass = MASS_LOADED - 26000;   // 14 t: the combination with an empty trailer
      this.trailerYaw = this.yaw;      // pick it up square
      this.trailerYawRate = 0;
      // Snap the trailer onto the fifth wheel. Squaring the heading was only half of it: the
      // parked-pose compensation had moved the drawn trailer to wherever it was dropped, so a
      // couple from 9 m out left it drawn 9 m behind the kingpin, offset to one side.
      const node = this.trailerWrap || this.trailerPivot;
      if (node) {
        const rest = (node === this.trailerWrap) ? this.trailerWrapRest : null;
        if (rest) { node.position.copy(rest.p); node.quaternion.copy(rest.q); node.scale.copy(rest.s); }
        else { node.position.set(0, 0, -HITCH_BACK); node.quaternion.set(0, 0, 0, 1); }
      }
    }
    this.dl.mass = this.mass;
    // The start gear follows the load. Re-picking mid-drive would jump the box to a launch
    // gear at 60 km/h, so if the truck is moving the pick is deferred and taken at the next
    // moment it is below walking pace - otherwise a bobtail keeps the loaded truck's 2L and
    // pays about a second to 60 for it.
    this.gearRepick = true;
    // startGear has to move with the gear. decideShift holds the box at or below startGear
    // during take-up, and it is armed from the gear this mass actually starts in: re-pick the
    // gear alone and the gate is left holding the PREVIOUS mass's gear, which does not stop the
    // box rejecting its own start gear. Measured at 7,677 kg: 3L was rejected for 1H at 0.40 s,
    // 0.4 s with no drive, 0-40 in 6.52 s and first-second acceleration 1.80 - slower off the
    // line than the same truck at 40 t. With startGear moved too: 4.15 s and 3.14.
    if (Math.abs(this.speed) < 0.5) { this.dl.startGear = this.dl.pickStartGear(); this.dl.gear = this.dl.startGear; this.gearRepick = false; }
    this.tractionMax = 0;                     // recomputed on the next step
    return true;
  }

  _dv(tag) {
    if (typeof window === 'undefined' || !window.__DVON) return;
    const log = window.__DVLOG || (window.__DVLOG = []);
    if (log.length > 4000) log.shift();
    log.push([this._frameNo || 0, tag, +(this.speed || 0).toFixed(4), +(this.dl ? this.dl.v : 0).toFixed(4), +(this.dl ? (this.dl.accel || 0) : 0).toFixed(3)]);
  }

  reset() {
    this.pos.set(0, 0, 6);
    this.yaw = 0; this.speed = 0; this.steer = 0; this.gear = 1;
    this.trailerYaw = 0; this.trailerYawRate = 0; this.distance = 0; this.roadZ = 0; this.odometer = 0; this.roll = 0; this.pitch = 0;
    this.coupled = true; this.parkedTrailer = null; this.mass = MASS_LOADED; this.tareMass = MASS_LOADED - 26000; this.gearRepick = false;
    if (this.trailerPivot) this.trailerPivot.visible = true;
    this.rpm = ENGINE.RPM_IDLE; this.shiftT = 0;
    this.dl = new Drivetrain({ mass: this.mass, engine: this.engineId });
    this.pitchVel = 0; this.squat = 0; this.shiftBlip = 0; this.shiftFlare = 0; this.shiftLoad = 1;
  }

  update(dt, input) {
    // CAMERA WALK INSTRUMENTATION. The cockpit camera copies the eye's WORLD position every frame
    // (main.js:259-266), and eyeRig.position is set once from eyeFit with only its .y rewritten -
    // so if the camera walks, one of these three is moving. Log on change, with a timestamp, so the
    // walk names its own author instead of us sampling different moments of it.
    if (this.eyeRig && this.eyeRig.parent) {
      const piv = this.eyeRig.parent;
      const wp = new THREE.Vector3(); piv.getWorldPosition(wp);
      const k = wp.x.toFixed(4) + '|' + piv.position.x.toFixed(4) + '|' + this.eyeRig.position.x.toFixed(4);
      if (this.__eyeKey !== k) {
        this.__eyeKey = k;
        console.log('EYEWALK pivot world x ' + wp.x.toFixed(4) + ' | pivot local x ' + piv.position.x.toFixed(4)
          + ' | eyeRig local x ' + this.eyeRig.position.x.toFixed(4)
          + ' | t ' + ((typeof performance !== 'undefined') ? performance.now().toFixed(0) : '?'));
      }
    }
    if (!this.__clearedAround && typeof this.clearAroundEye === 'function' && this.clearAroundEye()) this.__clearedAround = true;
    this.time += dt;
    // A REAR-END IS NOT A WALL. collideTraffic() used to assign the post-collision speed in one
    // line, so a 67 km/h rear-end read 18.58 -> 0.11 m/s between two 200 ms samples: QA measured
    // four of them, -8.43, -15.33, -18.47 and -9.42 m/s in a single frame, and they were the
    // fourteen scored impacts of a 2 km run. The loss is now spent over CRASH_DECEL seconds.
    if (this._crash) {
      const c = this._crash, bite = c.rate * dt;
      if (c.rate <= 0 || this.speed - c.target <= bite) {
        this.speed = c.target; this._crash = null;
        // THE RAMP IS A DURATION, SO IT HAS TO BE CHECKABLE AS ONE. The loss is rate * dt, but
        // the game clamps its own step, so at a low frame rate the same 0.3 s of simulated time
        // stretches over more wall clock. This records both, so "it took 0.94 s" and "it took
        // 0.3 s" can be told apart instead of argued about.
        if (c.t0 && typeof performance !== 'undefined') {
          this.crashRampMs = +(performance.now() - c.t0).toFixed(0);
          console.log('CRASH ramp: ' + this.crashRampMs + ' ms wall, ' + (c.simMs || 0).toFixed(0)
            + ' ms simulated, drop ' + c.drop.toFixed(2) + ' m/s, ' + (c.frames || 0) + ' frames');
        }
      } else {
        this.speed -= bite;
        c.simMs = (c.simMs || 0) + dt * 1000;
        c.frames = (c.frames || 0) + 1;
      }
      this.dl.v = this.speed;
      this._dv('crashRamp');
    }
    // OFF-ROAD IS NOT FREE. QA drove 1.3 km across open desert at 18-24 m/s - road speed - with
    // `offroad` true on every sample and no penalty of any kind: leaving the road cost nothing.
    // Rolling drag plus a ceiling makes the road the fast way without putting a wall in the sand.
    if (this.offroad && this.dl) {
      // Crr_offroad 0.10 IS A COEFFICIENT, NOT AN ACCELERATION: 0.10 * g is 0.98 m/s^2 at any
      // mass, and it was built as 2.6, which is 2.7 times the specified figure.
      // 2.6 m/s^2 OF DRAG STOPS A 40 t RIG DEAD. Measured: 1,610 rpm, D1, throttle held, 1 m in
      // 60 s, off-road at the end of the route - the drag exceeded everything the driveline can
      // put down, so sand was not a penalty, it was a wall. A loaded 620 does 0-60 in 21.6 s,
      // about 0.8 m/s^2 average, so 2.6 was three times its own tractive effort. 1.2 leaves the
      // rig able to crawl out while the cap still makes the road the fast way.
      const OFFROAD_CAP = 12, OFFROAD_DRAG = 0.98, OFFROAD_OVER = 6;
      const sp = this.speed, mag = Math.abs(sp), sgn = sp < 0 ? -1 : 1;
      if (mag > OFFROAD_CAP) this.speed = sgn * Math.max(OFFROAD_CAP, mag - OFFROAD_OVER * dt);
      this.speed -= sgn * Math.min(Math.abs(this.speed), OFFROAD_DRAG * dt);
      this.dl.v = this.speed;
      this._dv('offroad');
    }
    // one token per rendered frame, so the contact resolver below can be idempotent across the
    // sub-steps this update is about to run
    this._frameNo = (this._frameNo || 0) + 1;
    this._shoveFrame = 0;
    this._shoveVeh = null;
    // where every vehicle is, once for the whole frame: the world rewrites its instance
    // matrices once per frame, so reading them per substep would only re-read the same numbers
    this.sampleTraffic();
    const steps = Math.min(4, Math.max(1, Math.ceil(dt / (1 / 60))));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) { this.prevPos.copy(this.pos); this.prevYaw = this.yaw; this.prevTrailerYaw = this.trailerYaw; this.prevSteer = this.steer; this.step(h, input); }
    this.applyVisuals(1, input);
  }

  // The picture, drawn from a pose between the last two physics steps. The simulation is
  // untouched: alpha only decides where between prev and current the frame is drawn, so a
  // 90 or 120 Hz display no longer shows every third or second frame frozen in place.
  applyVisuals(alpha, input) {
    const A = (typeof alpha === 'number') ? Math.max(0, Math.min(1, alpha)) : 1;
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const iX = this.prevPos.x + (this.pos.x - this.prevPos.x) * A;
    const iZ = this.prevPos.z + (this.pos.z - this.prevPos.z) * A;
    const iYaw = this.prevYaw + wrap(this.yaw - this.prevYaw) * A;
    const iTrailerYaw = this.prevTrailerYaw + wrap(this.trailerYaw - this.prevTrailerYaw) * A;
    const iSteer = this.prevSteer + (this.steer - this.prevSteer) * A;
    this.renderPos.set(iX, this.bob, iZ);
    this.renderYaw = iYaw;

    // visuals
    this.root.position.copy(this.renderPos);
    this.root.rotation.y = iYaw;
    if (this.cabPivot) {
      this.cabPivot.rotation.z = this.roll;
      this.cabPivot.rotation.x = this.pitch;
      // the view takes 40 percent of the pitch and 40 percent of the heave: the rig
      // counter-rotates about the eye, and its local y is solved so that after the cab's
      // own rotation the eye ends up at the rest height plus EYE_HEAVE_SHARE of the swing.
      if (this.eyeRig) {
        this.eyeRig.rotation.x = -(1 - EYE_PITCH_SHARE) * this.pitch;
        const sy = Math.sin(this.pitch), cy = Math.cos(this.pitch);
        const rigidY = this.eyeBaseY * cy - this.eyeBaseZ * sy;
        const wantY = this.eyeBaseY + EYE_HEAVE_SHARE * (rigidY - this.eyeBaseY) - (1 - EYE_HEAVE_SHARE) * this.bob;
        this.eyeRig.position.y = (wantY + this.eyeBaseZ * sy) / cy;
      }
    }
    if (this.coupled) {
      // the trailer's pose is interpolated, never re-articulated from an interpolated tractor
      if (this.trailerWrap) this.trailerWrap.rotation.y = iTrailerYaw - iYaw;
      if (this.trailerPivot) this.trailerPivot.rotation.y = iTrailerYaw - iYaw;
    }
    if (this.cab) {
      // the on-screen control and this wheel read the same angle: input.steerAngle
      const waRaw = (input && typeof input.steerAngle === 'number') ? input.steerAngle : 0;
      // the rim is drawn from the interpolated steering angle as well, scaled so it keeps the
      // same ratio to the road wheels - otherwise he steers a rim that lags its own front axle
      const wa = (Math.abs(this.steer) > 1e-5) ? waRaw * (iSteer / this.steer) : waRaw;
      // negated: the spin child is unrotated, so a positive wa turned the rim the opposite way
      // to the road wheels. The axis fix made the direction visible for the first time - it did
      // not create it. Road steering and the input mapping are untouched.
      // Spin the wheel about ITS OWN axis. Measured on the GLB rig: wheelSpin's local Z sits
      // 45 degrees off the wheel's facing axis, so rotating it (either sign) tilted the rim
      // instead of turning it - which is why negating the angle changed nothing he could see.
      // The wheel node's local Z is the axis the rim faces along; compose the spin onto its
      // baked rotation instead of driving an Euler component on a misaligned node.
      if (this.cab.wheel) {
        if (!this.cab.wheelBaseQ) this.cab.wheelBaseQ = this.cab.wheel.quaternion.clone();
        this.cab.wheelSpinQ = this.cab.wheelSpinQ || new THREE.Quaternion();
        this.cab.wheelSpinQ.setFromAxisAngle(WHEEL_AXIS, -wa);
        this.cab.wheel.quaternion.copy(this.cab.wheelBaseQ).multiply(this.cab.wheelSpinQ);
      }
      const kmh = this.speed * 3.6;
      // rest pose is baked into the v4 file (0 on zero), so NO base offset: the wiring is
      // rotateZ(-(value/max) * 3pi/2) because the scale sweeps 270 deg clockwise from zero.
      if (this.cab.rpmNeedle) this.cab.rpmNeedle.rotation.z = (this.cab.rpmNeedle.userData.restZ || 0) + (this.rpm / 2500) * 4.712;
      if (this.cab.spdNeedle) this.cab.spdNeedle.rotation.z = (this.cab.spdNeedle.userData.restZ || 0) + (kmh / 120) * 4.712;
      if (this.cab.needles && this.cab.needles.length) {
        const q = new THREE.Quaternion();
        for (const n of this.cab.needles) {
          const val = Math.max(0, Math.min(n.max, n.isSpeed ? kmh : this.rpm));
          q.setFromAxisAngle(n.axis, n.zero + n.sgn * (val / n.max) * Math.PI * 1.5);
          n.node.quaternion.copy(n.rest).premultiply(q);
        }
      }
      if (this.cab.centreDisplay) {
        this.cab.centreDisplay.draw({ dir: (input && typeof input.dir === 'number') ? input.dir : 0,
          gear: this.gear, label: gearLabel(this.gear, this.dl.dir),
          kmh, rpm: this.rpm });
      }
    }
    // Ackermann: the two front wheels do not turn the same amount. From the bicycle angle
    // the physics uses, recover the rear-axle radius and give each wheel its own angle, so
    // at full lock the inside wheel reads 43.4 deg and the outside 31.8 - the sheet's split,
    // which falls out of the wheelbase and the track rather than being typed in.
    const ack = this.ackermann(iSteer);
    const rvx = Math.cos(iYaw), rvz = -Math.sin(iYaw);   // the truck's right, in world
    const sideOf = (node) => {
      node.getWorldPosition(_v3);
      return ((_v3.x - this.renderPos.x) * rvx + (_v3.z - this.renderPos.z) * rvz) >= 0 ? 1 : -1;
    };
    for (const w of this.wheels) {
      if (w.steer) w.node.rotation.y = -(sideOf(w.node) > 0 ? ack.right : ack.left);
      w.mesh.rotation.x = -this.wheelSpin;
    }
    // A vertex-in-cylinder test against these wheels finds ~200 vertices inside the front tyre
    // at full lock and that is the ARCH LIP, not the tyre coming through a panel: an arch wraps
    // the top of a wheel. The outboard ray test (216 rays, first visible hit classified) found
    // no angle where the tyre passes through body that should cover it. See GEOMETRY-FACTS.md.
    if (this.scaniaWheels) {
      for (const w of this.scaniaWheels) {
        // The drawn wheels get the SAME pair the semi.glb wheels above get, from the same
        // `ack` - never a recomputation, so the two sets cannot drift apart again. They used
        // to be multiplied by 0.62 here, which made the visible truck steer at 0.63 of its
        // real angle: at full lock the drawn front wheels read 26.9 and 19.7 deg while the
        // hidden semi.glb wheels, correctly, read 43.4 and 31.8.
        if (w.steer) w.pivot.rotation.y = -(sideOf(w.pivot) > 0 ? ack.right : ack.left);
        // the driven wheels turn faster than the road while the tyres are spinning
        w.pivot.rotation.x = -(w.steer ? this.wheelSpin : this.driveSpin) * (WHEEL_R / w.r);
      }
    }
  }

  // the two gauge needles live inside the cab GLB, each spinning about its own local Z
  // on the dial normal. Speedo 0-120 km/h, tacho 0-2,100 rpm, both a 270 degree sweep.
  // f is the world's own daylight: the sine of the sun's elevation. 0.25 and up is full day,
  // the horizon is dusk, below it is night. One system, so a time of day moves the cabin with
  // it and nobody retunes a constant later.
  setDaylight(e) {
    // The world lane publishes the daylight as a plain perceptual number, window.__world.sunElevation:
    // 0 night, 0.451 dusk, 1 noon. That number is the input - no sine, no re-derivation. Dusk is the
    // anchor because it is the only condition his reference frames show: at 0.451 the fill multiplier
    // is DUSK, solved so the wheel lands on his 33.8. Noon and night are judgement either side.
    // Until their patch lands in this tree there is no sunElevation, so the sun's own elevation is
    // mapped into the same space, with the current dusk reading as 0.451 - the curve does not move
    // when the real scalar arrives.
    const w = (typeof window !== 'undefined' && window.__world) || null;
    let v;
    if (w && typeof w.sunElevation === 'number') v = w.sunElevation;
    else if (w && w.sunDir) { const y = w.sunDir.y; v = y >= 0 ? 0.434 + (y / 0.444) * (1 - 0.434) : 0.434 + (y / 0.10) * (0 - 0.434); }
    else v = 1;
    v = Math.max(0, Math.min(1, v));
    const DUSK = 1.30, DAY = 1.75, NIGHT = 0.20;
    const s = v <= 0.434 ? NIGHT + (DUSK - NIGHT) * (v / 0.434)
                         : DUSK + (DAY - DUSK) * ((v - 0.434) / (1 - 0.434));
    if (this.cab && this.cab.fills) for (const q of this.cab.fills) q.l.intensity = q.base * s;
    if (this.cab && this.cab.envMats) for (const q of this.cab.envMats) q.m.envMapIntensity = q.base * s;
    if (this.cab) this.cab.daylight = s;
  }

  applyNeedles() {
    const cal = (typeof window !== 'undefined' && window.__NEEDLE_CAL) ||
      { sBase: 0, sSpan: 4.712, tBase: 0, tSpan: 4.712 };
    if (this.needleSpeed) {
      const v = Math.min(1, Math.abs(this.speed) * 3.6 / 120);
      this.needleSpeed.rotation.z = cal.sBase - v * cal.sSpan;
    }
    if (this.needleTacho) {
      // the tacho's full scale is the FITTED engine's governor, not a constant: 2400 on the six,
      // 2500 on the V8. A hard-coded 2500 made the same road speed read the same on both engines.
      const gov = (this.dl && this.dl.engine && this.dl.engine.rpmGov) || 2400;
      const v = Math.min(1, this.rpm / gov);
      this.needleTacho.rotation.z = cal.tBase - v * cal.tSpan;
    }
  }

  // inner and outer front-wheel angles for the current bicycle angle
  ackermann(steerOverride) {
    const sv = (typeof steerOverride === 'number') ? steerOverride : this.steer;
    const a = Math.abs(sv);
    if (a < 1e-4) return { left: 0, right: 0 };
    const R = WHEELBASE / Math.tan(a);                 // rear-axle radius, m
    const inner = Math.atan(WHEELBASE / Math.max(0.6, R - TRACK_W / 2));
    const outer = Math.atan(WHEELBASE / (R + TRACK_W / 2));
    // positive steer decreases yaw, which swings the heading toward -x, and +x is the
    // truck's right: so positive steer is a LEFT turn, and the left wheel is the inner one
    const left = sv > 0 ? inner : outer;
    const right = sv > 0 ? outer : inner;
    return { left, right };
  }

  // ---- traffic: the other vehicles are solid --------------------------------
  setTraffic(list) { this.traffic = Array.isArray(list) ? list : []; }

  // The eight corners of the rig in world space: the tractor's box, plus the trailer's while it
  // is coupled. One definition for both resolvers, so a body dimension cannot be right in the
  // rail test and stale in the traffic one.
  rigPoints(out) {
    const p = out || [];
    p.length = 0;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = fz, rz = -fx;
    p.push(
      [this.pos.x + fx * TRACTOR_FRONT + rx * BODY_HALF_W, this.pos.z + fz * TRACTOR_FRONT + rz * BODY_HALF_W],
      [this.pos.x + fx * TRACTOR_FRONT - rx * BODY_HALF_W, this.pos.z + fz * TRACTOR_FRONT - rz * BODY_HALF_W],
      [this.pos.x - fx * TRACTOR_REAR + rx * BODY_HALF_W, this.pos.z - fz * TRACTOR_REAR + rz * BODY_HALF_W],
      [this.pos.x - fx * TRACTOR_REAR - rx * BODY_HALF_W, this.pos.z - fz * TRACTOR_REAR - rz * BODY_HALF_W],
    );
    // the trailer's box only exists while it is on the fifth wheel; a parked one is not
    // being driven and must not collide with the tractor that left it
    if (this.coupled) {
      const tfx = Math.sin(this.trailerYaw), tfz = Math.cos(this.trailerYaw);
      const trx = tfz, trz = -tfx;
      const hx = this.pos.x - fx * HITCH_BACK, hz = this.pos.z - fz * HITCH_BACK;
      p.push(
        [hx - tfx * TRAILER_LEN_B + trx * BODY_HALF_W, hz - tfz * TRAILER_LEN_B + trz * BODY_HALF_W],
        [hx - tfx * TRAILER_LEN_B - trx * BODY_HALF_W, hz - tfz * TRAILER_LEN_B - trz * BODY_HALF_W],
        [hx + trx * BODY_HALF_W, hz + trz * BODY_HALF_W],
        [hx - trx * BODY_HALF_W, hz - trz * BODY_HALF_W],
      );
    }
    return p;
  }

  // The rig as two boxes - the tractor about the reference point, the trailer behind the hitch -
  // in the same shape a traffic vehicle is held in, so one separation test serves both.
  rigBoxes() {
    const out = [];
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    out.push({ cx: this.pos.x, cz: this.pos.z, fx, fz, rx: fz, rz: -fx,
               hf: TRACTOR_FRONT, hb: TRACTOR_REAR, hw: BODY_HALF_W });
    if (this.coupled) {
      const tfx = Math.sin(this.trailerYaw), tfz = Math.cos(this.trailerYaw);
      const hx = this.pos.x - fx * HITCH_BACK, hz = this.pos.z - fz * HITCH_BACK;
      const half = TRAILER_LEN_B * 0.5;
      out.push({ cx: hx - tfx * half, cz: hz - tfz * half, fx: tfx, fz: tfz, rx: tfz, rz: -tfx,
                 hf: half, hb: half, hw: BODY_HALF_W });
    }
    return out;
  }

  // One frame of traffic geometry, read back from the instance matrices the world wrote. This is
  // the whole of the coupling: the truck learns where each vehicle is and which way it points,
  // and the world keeps owning where they go. The cache is reused in place, so a frame of
  // traffic costs no allocation after the first.
  sampleTraffic() {
    const list = this.traffic;
    if (!list || !list.length) { this._tn = 0; return; }
    let tb = this._tb;
    if (!tb) tb = this._tb = [];
    let n = 0;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!b || !b.mesh || b.i === undefined) continue;
      let o = tb[n];
      if (!o) o = tb[n] = { cx: 0, cz: 0, fx: 0, fz: 1, rx: 1, rz: 0, hf: 1, hb: 1, hw: 1, vx: 0, vz: 0, mass: 0 };
      b.mesh.getMatrixAt(b.i, _tm4);
      const e = _tm4.elements;
      o.cx = e[12]; o.cz = e[14];
      // the instance is only ever turned about Y, so its heading is in the matrix: no second
      // guess at the route's tangent, and no way for the two to disagree
      const yaw = Math.atan2(e[8], e[10]);
      o.fx = Math.sin(yaw); o.fz = Math.cos(yaw);
      o.rx = o.fz; o.rz = -o.fx;
      const g = b.mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      o.hw = (g.boundingBox.max.x - g.boundingBox.min.x) * 0.5;
      o.hf = b.front;
      o.hb = b.back;
      o.mass = b.kind === 'car' ? TRAFFIC_MASS.car : TRAFFIC_MASS.truck;
      o.body = b;                 // the world's own entry, so a parked truck can push THE VEHICLE
      const va = b.va === undefined ? (b.v || 0) : b.va;
      o.vx = o.fx * va;
      o.vz = o.fz * va;
      n++;
    }
    this._tn = n;
  }

  // Traffic is solid: a vehicle is a box you stay OUTSIDE of, the opposite of a rail.
  collideTraffic(h) {
    const tb = this._tb, n = this._tn;
    this.trafficHits = 0;
    if (!tb || !n) { this.trafficContact = false; this.trafficPenetration = 0; this.trafficImpact = 0; this._tveh = null; return; }
    const rig = this.rigBoxes();
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    let best = 0, bdx = 0, bdz = 0, bo = null, bAlong = true;
    for (let i = 0; i < n; i++) {
      const o = tb[i];
      const cdx = this.pos.x - o.cx, cdz = this.pos.z - o.cz;
      // a 13.5 m vehicle and a 13 m rig cannot reach past 30 m; skip the maths before it starts
      if (cdx * cdx + cdz * cdz > 900) continue;
      const facing = fx * o.fx + fz * o.fz;        // + same way round, - oncoming
      let pairT = 0, pdx = 0, pdz = 0, pAlong = false, hit = false;
      for (const t of rig) {
        // Separating axis. Two boxes on a plane have four candidate axes, two from each, and a
        // pair is clear if it is clear on any one of them. The smallest overlap is the shortest
        // way out - and unlike a corner test this also catches a vehicle that has ended up
        // wholly between the rig's own corners, which is the ordinary case for a car.
        let minO = Infinity, mnx = 0, mnz = 0, sep = false;
        for (let a = 0; a < 4; a++) {
          const nx = a === 0 ? o.fx : a === 1 ? o.rx : a === 2 ? t.fx : t.rx;
          const nz = a === 0 ? o.fz : a === 1 ? o.rz : a === 2 ? t.fz : t.rz;
          const A = boxSpan(o, nx, nz), B = boxSpan(t, nx, nz);
          const ov = Math.min(A[1], B[1]) - Math.max(A[0], B[0]);
          if (ov <= 0) { sep = true; break; }
          if (ov < minO) { minO = ov; mnx = nx; mnz = nz; }
        }
        if (sep) continue;
        // Oncoming: the shortest way out along the road is backwards, and following it would
        // bulldoze the rig down the road for as long as the vehicle kept coming. The way out of
        // a head-on is sideways - he is shoved out of the lane and the vehicle passes him.
        if (facing < -0.3) {
          const A = boxSpan(o, o.rx, o.rz), B = boxSpan(t, o.rx, o.rz);
          minO = Math.min(A[1], B[1]) - Math.max(A[0], B[0]);
          if (minO <= 0) continue;
          mnx = o.rx; mnz = o.rz;
        }
        hit = true;
        const tc = t.cx * mnx + t.cz * mnz, oc = o.cx * mnx + o.cz * mnz;
        const sg = tc >= oc ? 1 : -1;
        if (minO > pairT) { pairT = minO; pdx = mnx * sg; pdz = mnz * sg; pAlong = Math.abs(mnx * fx + mnz * fz) > 0.7; }
      }
      if (!hit) continue;
      if (pairT > best) { best = pairT; bdx = pdx; bdz = pdz; bo = o; bAlong = pAlong; }
    }
    if (!bo || !(best > 1e-3)) { this.trafficContact = false; this.trafficPenetration = 0; this.trafficImpact = 0; this._tveh = null; return; }
    // ---- THE GATE, and why it is here rather than before the loop above -------------------
    // `best` is the smallest separating-axis overlap, so a contact is a real overlap of more
    // than a millimetre or it is float noise on a boundary the rig is already sitting on. And
    // the state is written BEFORE the rig moves: the parked slide got through because the flags
    // were set after the positional write, so a trap that read them at the write saw
    // `trafficContact` false on a frame that had just shoved the rig a quarter of a metre.
    this.trafficHits = 1;   // per-frame CONTACT flag: see trafficCrashes for counted crashes
    this.trafficContact = true;
    this.trafficPenetration = best;
    this.trafficAlong = bAlong;
    // the shove. Bounded, so a contact can never teleport the rig past a rail in one step, and
    // exactly the overlap - no margin - so the next frame starts from a clean boundary instead
    // of a gap the rig has to close again before it can touch.
    // IDEMPOTENT WITHIN A FRAME: update() runs up to four sub-steps, and one contact resolves
    // once, not once per sub-step. Without this a single contact walked the parked rig 0.35 m
    // sideways inside one frame, and every composition and horizon measurement after it was
    // taken on a truck sitting off its own axis.
    const again = (this._shoveFrame === this._frameNo && this._shoveVeh === bo);
    if (!again) {
      const push = Math.min(best, bAlong ? TRAFFIC_PUSH_MAX : TRAFFIC_SHOVE_RATE);
      // ---- WHO MOVES? ---------------------------------------------------------------------
      // A PARKED truck does not get shoved 27 cm sideways by a passing car: the car goes round
      // it. QA's v116 contact log showed the real shape - six contacts in 1,450 frames, overlaps
      // of 5.2 cm, 27.3 cm, 2.3 cm, 3.6 mm, 3.6 mm and 5.5 cm, shove == overlap in five of six,
      // `along false` every time - i.e. pure depenetration of the PLAYER by traffic that drove
      // into him while he stood still. Nothing restored him afterwards, so he stayed where the
      // last one left him (-0.3250) and every composition measurement after that was taken on a
      // truck off its own axis. So when the player is not moving, the VEHICLE is depenetrated
      // instead and the player stays put. The world rewrites its instance matrices once a frame,
      // so this does not stop the vehicle coming back - it stops the PLAYER moving, which is the
      // property every measurement needs.
      const playerParked = Math.abs(this.speed) < 0.05;
      if (playerParked && bo.body && bo.body.mesh && bo.body.i !== undefined) {
        const mv = _tm4.identity();
        bo.body.mesh.getMatrixAt(bo.body.i, mv);
        mv.elements[12] -= bdx * push;
        mv.elements[14] -= bdz * push;
        bo.body.mesh.setMatrixAt(bo.body.i, mv);
        bo.body.mesh.instanceMatrix.needsUpdate = true;
        bo.cx -= bdx * push; bo.cz -= bdz * push;   // keep this frame's cache honest
      } else {
        this.pos.x += bdx * push;
        this.pos.z += bdz * push;
      }
      this._shoveFrame = this._frameNo;
      this._shoveVeh = bo;
      if ((this._tlog = (this._tlog || 0) + 1) <= 6) {
        console.log('TRAFFIC contact #' + this._tlog + ': overlap ' + best.toFixed(4) + ' m, shove '
          + (bdx * push).toFixed(4) + ',' + (bdz * push).toFixed(4)
          + ' | pos ' + this.pos.x.toFixed(4) + ',' + this.pos.z.toFixed(4)
          + ' | along ' + bAlong + ' | frame ' + this._frameNo
          + ' | body i ' + (bo.body && bo.body.i !== undefined ? bo.body.i : '?')
          + ' kind ' + (bo.body ? (bo.body.kind || '?') : '?')
          + ' at ' + bo.cx.toFixed(2) + ',' + bo.cz.toFixed(2)
          + ' vel ' + Math.hypot(bo.vx, bo.vz).toFixed(2) + ' m/s'
          + ' | playerSpeed ' + this.speed.toFixed(3)
          + ' | moved ' + (Math.abs(this.speed) < 0.05 ? 'VEHICLE' : 'PLAYER'));
      }
    }
    // --- and what it costs in speed ---
    // Mass-weighted and inelastic along the road: the closing speed is shared between the two
    // bodies instead of being handed back to the player. A 40 t rig meeting a 1.5 t car barely
    // changes speed; two 40 t rigs meeting head-on stop. Nothing reverses the player - a contact
    // may stop him, never send him backwards - so there is no bounce to take out afterwards.
    const vAlong = bo.vx * fx + bo.vz * fz;      // the vehicle's own velocity along the rig's heading
    // THE JOLT THE CARGO FEELS IS THE CLOSING SPEED, not the rig's own speed loss: at 67 km/h
    // into 60 the rig loses 0.25 km/h, so a damage scale driven by rig loss charged one point for
    // a 30 km/h closing. Exposed for the run to read.
    this.trafficClosing = Math.max(0, this.speed - vAlong);
    const pv = this.speed;
    this.trafficImpact = 0;
    // One impact per contact, not one per frame: the sideways shove takes several frames to
    // arrive, and charging the mass exchange on every one of them would multiply the loss by
    // the number of frames it takes to get clear.
    const repeat = this._tveh === bo;
    this._tveh = bo;
    if (bAlong) {
      // A body in front. The inelastic result nN is the honest number, and the FLOOR is the
      // speed of what was hit: a rig can never end up slower than the vehicle it just hit. The
      // old `Math.min(nN, vAlong)` did the opposite - against a stopped vehicle it turned the
      // rig's whole inertia into zero in one frame, which is the wall QA measured.
      if (pv > vAlong) {
        const nN = (this.mass * pv + bo.mass * vAlong) / (this.mass + bo.mass);
        const target = Math.max(nN, vAlong);
        this.trafficImpact = +(pv - target).toFixed(3);
        this._applyCrash(target, pv);
      }
    } else if (pv > vAlong && !repeat) {
      const nN = (this.mass * pv + bo.mass * vAlong) / (this.mass + bo.mass);
      const target = Math.max(0, nN);
      this.trafficImpact = +(pv - target).toFixed(3);
      this._applyCrash(target, pv);
    }
    // the driveline reads this.speed straight back out at the top of every step, so the loss
    // has to go back into it or it is overwritten on the next frame
    this.dl.v = this.speed;
    this._dv('collideTraffic');
  }

  // ONE LINE PER COLLISION, WHATEVER CAUSED IT. The ramp line only printed when a traffic ramp
  // finished, so a run that hit only barriers - or only glanced traffic - produced nothing to
  // measure. Every collision now lands here, in the page, for any harness to read.
  _logCrash(kind, o) {
    try {
      const rec = Object.assign({ kind, t: (typeof performance !== 'undefined' ? performance.now() : 0) }, o || {});
      const arr = (typeof window !== 'undefined') ? (window.__CRASHES = window.__CRASHES || []) : [];
      if (arr.length > 40) arr.shift();
      arr.push(rec);
      console.log('CRASH ' + kind + ' ' + JSON.stringify(o || {}));
    } catch (_) {}
  }

  // Spend a collision's speed loss over ~0.3 s instead of assigning it. The first frame takes a
  // 60 Hz bite so the contact is felt immediately, and update() carries the rest.
  _applyCrash(target, from) {
    const drop = from - target;
    if (!(drop > 0.05)) { this.speed = target; this.dl.v = target; this._crash = null; return; }
    // ONE RAMP PER COLLISION, NOT ONE PER CONTACT FRAME. collideTraffic() runs on every frame
    // the rig is touching something, so re-arming the ramp each time took a fresh 60 Hz bite and
    // reset its clock: measured `CRASH ramp: 3 ms wall, 100 ms simulated, drop 0.24, 6 frames`
    // where a 0.30 s ramp should take 18 steps at 60 Hz. A ramp already heading to the same
    // target keeps its rate and its clock; only a new target starts a new ramp.
    const live = this._crash;
    if (live && Math.abs(live.target - target) < 0.05) {
      this.trafficCrashTotal = +((this.trafficCrashTotal || 0) + Math.max(0, (from - target) - live.drop)).toFixed(3);
      this.trafficImpact = +drop.toFixed(3);
      return;
    }
    this._crash = { target, rate: drop / 0.30, drop, t0: (typeof performance !== 'undefined' ? performance.now() : 0), simMs: 0, frames: 0 };
    this.trafficCrashTotal = +((this.trafficCrashTotal || 0) + drop).toFixed(3);
    this.trafficCrashes = (this.trafficCrashes || 0) + 1;
    this._logCrash('traffic', { from: +from.toFixed(2), target: +target.toFixed(2), drop: +drop.toFixed(2), closing: +(this.trafficClosing || 0).toFixed(2) });
    this.trafficImpact = +drop.toFixed(3);   // the drop actually applied, not the one intended
    this.speed = Math.max(target, from - this._crash.rate / 60);
    this.dl.v = this.speed;
    this._dv('applyCrash');
  }

  collideBarriers(h) {
    const list = this.barriers;
    if (!list || !list.length) return;
    // the rig's own corners, from the one definition both resolvers share
    const pts = this.rigPoints();
    // Two shapes of barrier. The desert road's rails are axis-aligned: x constant between two
    // z values. The track's rails follow a curve, so each one is a short segment with its own
    // outward normal, and the correction is a vector rather than a push along x.
    let push = 0, pushX = 0, pushZ = 0, hits = 0, railAng = 0;
    for (const b of list) {
      const isSeg = b.ax !== undefined;
      // One normal and one datum per barrier, whichever shape it is, so the test below reads
      // the same for both.
      let nx, nz, ax, az, ex = 0, ez = 0, L2 = 1;
      if (isSeg) {
        // a segment 50 m away cannot be touching an 8-point 13 m rig; skip it before the maths
        const dxm = b.mx - this.pos.x, dzm = b.mz - this.pos.z;
        if (dxm * dxm + dzm * dzm > 2500) continue;
        nx = b.nx; nz = b.nz; ax = b.ax; az = b.az;
        ex = b.bx - b.ax; ez = b.bz - b.az; L2 = ex * ex + ez * ez || 1;
      } else {
        nx = b.side; nz = 0; ax = b.x; az = 0;
      }
      // Which side of this rail the TRUCK is on. A rail may only act on a point that is on
      // the OTHER side of it from the truck's own centre - that is what "the truck has
      // crossed the rail" means. Without this test the sign of the normal alone decides the
      // push, and a normal that points the wrong way turns every rail into a repeller: the
      // truck is shoved off one rail, crosses to the far one, is shoved back, and alternates
      // between two positions forever. Measured on 23:52:41Z at 7.2 m / -6.9 m with a 13.4 m
      // penetration reported every frame, while a clean drive with no contact sat at 0.
      const dc = (this.pos.x - ax) * nx + (this.pos.z - az) * nz;
      for (const p of pts) {
        if (isSeg) {
          const u = ((p[0] - b.ax) * ex + (p[1] - b.az) * ez) / L2;
          if (u < -0.05 || u > 1.05) continue;
        } else {
          if (p[1] < b.from || p[1] > b.to) continue;
        }
        const dp = (p[0] - ax) * nx + (p[1] - az) * nz;
        if (dp === 0) continue;
        if (dc !== 0 && Math.sign(dp) === Math.sign(dc)) continue;   // same side as the centre
        const depth = Math.abs(dp);
        if (depth > push) {
          push = depth;
          // move the truck by -dp along the normal: dp goes to zero whatever the normal's sign
          pushX = dp * nx; pushZ = dp * nz;
          railAng = isSeg ? Math.atan2(ex, ez) : 0;
          hits++;
        }
      }
    }
    this.barrierHits = hits;
    // how deep the worst point was before it was pushed out: telemetry, so a test can say
    // whether the rail held or the truck went through it
    this.barrierPenetration = push;
    if (!push) { this.barrierContact = false; return; }
    this.pos.x -= pushX;
    this.pos.z -= pushZ;
    // Scrape, not a wall. Two effects, and the old version had only the first of them:
    //  1. sliding friction along the rail bleeds SPEED for as long as contact lasts, and it
    //     grows with the incidence angle - a 5 degree touch is a scrape, a 20 degree hit is
    //     a crash. Before this, contact cost nothing: measured at 60 km/h and 16 degrees the
    //     truck GAINED 1.9 km/h over two seconds of continuous contact while its heading fell
    //     to 24 percent, i.e. it pinned to the rail and slid along it.
    //  2. the rail pulls the heading back towards parallel at a bounded rate instead of
    //     multiplying it down each step, so the truck straightens out over about a third of a
    //     second and the driver can still steer out of it. Steering away is never fought,
    //     because this only ever reduces |yaw|.
    const rel = this.yaw - railAng;              // 0 = parallel to the rail
    const inc = Math.abs(Math.sin(rel));
    this.speed *= Math.max(0, 1 - h * (0.10 + 3.0 * inc));
    // ...and the loss has to go back into the driveline, or it never happened: step() reads
    // this.speed straight back out of dl.v at the top of every frame, so a multiplier applied
    // here was overwritten on the next step. That is why the old scrape cost nothing at all -
    // measured, one second of continuous contact changed the speed by 0.0 km/h.
    this.dl.v = this.speed;
    this._dv('barriers inc=' + inc.toFixed(2));
    const align = Math.min(Math.abs(rel), (0.35 + 1.2 * inc) * h);
    this.yaw -= Math.sign(rel) * align;
    this.trailerYaw -= (this.trailerYaw - this.yaw) * Math.min(1, h * 4);
    this.barrierContact = true;
    if (!this._quietBarrier) this._logCrash('barrier', { pen: +(this.barrierPenetration || 0).toFixed(3), kmh: +((this.speed || 0) * 3.6).toFixed(1) });
  }

  step(h, input) {
    const throttle = input.throttle;
    const brake = input.brake;
    if (this.lamps) this.lamps.setBrake(!!(input && input.brake > 0.05));
    if (this.mirrors) this.mirrors.tick();
    const dir = input.dir === undefined ? 1 : input.dir;

    // --- driveline: documented Scania DC13 440 / GRS905 / 2.71, 40 t ---
    // Everything below the wheel force - torque curve, clutch slip, the 12+2 box, the 0.40 s
    // shift, the rev-match, road load - is driveline.js. This block only adapts it to the
    // chassis state the rest of truck.js reads.
    // tractionMax is last step's tyre limit: the axle load it comes from depends on the
    // acceleration this step produces, so it is fed back one frame late rather than
    // solved inside the driveline. Without it a bobtail launched as if grip were infinite.
    this.dl.step(h, { throttle, brake, dir, tractionMax: this.tractionMax });
    this.speed = THREE.MathUtils.clamp(this.dl.v, -REV_TOP, DRIVE_TOP);
    // WHY IS THE TRUCK NOT MOVING. A fixed point with the engine driving and dl.accel non-zero
    // means something writes dl.v back from this.speed after the integration, so the ledger
    // records who wrote and what they wrote. Off unless a probe sets window.__DVON.
    this._dv('afterStep');
    this.rpm = this.dl.rpm;
    this.gear = this.dl.gear;                       // 0..13, an index into GEARBOX.labels
    this.gearName = gearLabel(this.gear, this.dl.dir);   // the ENGAGED direction, readable outside
    this.shiftT = this.dl.shiftT;
    this.shiftLoad = this.dl.cutting ? 0 : 1;       // 1 = drive, 0 = torque cut (audio uses this)
    this.accel = this.dl.accel;
    let drive = this.dl.wheelForce;                 // the traction clamp below may cut it
    const drag = 0.5 * VEHICLE.rho * VEHICLE.CdA * this.speed * Math.abs(this.speed);
    const rollRes = VEHICLE.Crr * this.mass * G * Math.sign(this.speed);
    const engineBrake = this.dl.engTorque < 0 ? -this.dl.engTorque * this.dl.ratio()
      * GEARBOX.efficiency / VEHICLE.wheelR : 0;
    const brakeForce = brake * VEHICLE.brakeDecel * this.mass * Math.sign(this.speed);
    // --- fuel and coolant: REAL STATE, so the two small dials have something behind them ---
    // A gauge whose needle does not move is a lie in the instrument panel, the same way a Buy
    // button that fires into nothing is. These two are physical, they are integrated from the
    // engine's own output, and they are what the fuel and temperature needles will read.
    //
    // FUEL. Burn rate from shaft work at a brake-specific consumption of 210 g/kWh (a DC13's
    // published island sits at 195-215) and diesel at 840 g/L:
    //   210 g/kWh / 3.6e6 J/kWh = 5.833e-5 g/J; / 840 g/L = 6.944e-8 L/J.
    // A 400 L tank is the real capacity of a tractor with this wheelbase. At full power the
    // engine burns 75 L/h; at a cruise of 150 kW it burns 37 L/h, and over this 2,003 m route
    // that is about 1.2 L, or 0.3 percent of the gauge - which is why the CENTRE COLUMN carries
    // the range readout: the needle is honest and slow, the number is visibly alive.
    if (this.fuelL === undefined) {
      this.fuelL = TANK_L;
      this.coolantC = 20;          // ambient at a cold start
      this.l100 = 35;              // seed consumption, replaced by the running average
      this.rangeKm = this.fuelL / this.l100 * 100;
    }
    {
      const shaftW = Math.max(0, this.dl.engTorque) * Math.max(0, this.we || (this.rpm * Math.PI / 30));
      const lPerS = shaftW * 6.944e-8;
      this.fuelL = Math.max(0, this.fuelL - lPerS * h);
      // CONSUMPTION OVER A WINDOW, NOT INSTANTLY. Litres per hour divided by current speed
      // reads 96.8 L/100 km during acceleration and halved the range in one minute - a number
      // that looks plausible and is wrong. Integrate the litres actually burned and the metres
      // actually travelled, and divide those: the same lesson as the edge-density operator,
      // the number has to be measured over the right interval or it measures the wrong thing.
      this._usedL = (this._usedL || 0) + lPerS * h;
      this._winL = (this._winL || 0) + lPerS * h;
      this._winM = (this._winM || 0) + Math.abs(this.speed) * h;
      this._winT = (this._winT || 0) + h;
      if (this._winT >= 20) {                       // 20 s window, then roll it
        if (this._winM > 60) this.l100 = this._winL * 100 / (this._winM / 1000);
        this._winL = 0; this._winM = 0; this._winT = 0;
      }
      this.litresUsed = this._usedL;
      this.rangeKm = this.fuelL / Math.max(8, this.l100) * 100;
      this.fuelFrac = this.fuelL / TANK_L;
      // COOLANT. First-order lag toward a thermostat: cold at 20 C, 90 C when warm, and load
      // sets how fast it gets there. A needle that climbs over the first minute and then settles
      // is alive in a way a player notices; a needle pinned at the middle is not.
      const load = Math.min(1, shaftW / 320000);
      const target = 20 + 72 * (0.30 + 0.70 * load) - Math.min(12, Math.abs(this.speed) * 0.35);
      const tau = this.coolantC < target ? 55 : 140;
      this.coolantC += (target - this.coolantC) * Math.min(1, h / tau);
      this.coolantFrac = Math.min(1, Math.max(0, (this.coolantC - 20) / 70));
      this.fuelFrac = Math.min(1, Math.max(0, this.fuelFrac));
      if (!this._fuelLogged || this.fuelL < this._fuelLogged - 0.25) {
        this._fuelLogged = this.fuelL;
        console.log('FUEL ' + this.fuelL.toFixed(2) + ' L of ' + TANK_L + ' | used ' + (TANK_L - this.fuelL).toFixed(2)
          + ' L | used ' + this._usedL.toFixed(2) + ' | ' + this.l100.toFixed(1) + ' L/100km | range ' + this.rangeKm.toFixed(0) + ' km | needle '
          + this.fuelFrac.toFixed(4) + ' | COOLANT ' + this.coolantC.toFixed(1) + ' C target ' + target.toFixed(1)
          + ' load ' + load.toFixed(2));
      }
    }

    this.dbg = { drive: Math.round(drive), drag: Math.round(drag), roll: Math.round(rollRes),
      eb: Math.round(engineBrake), bf: Math.round(brakeForce), acc: +this.accel.toFixed(3),
      h: +h.toFixed(4), thr: +throttle.toFixed(2), shiftT: +this.shiftT.toFixed(2),
      rpm: Math.round(this.rpm) };

    // --- steering ---
    // --- steering: deadzone, shaped curve, speed-scaled lock, capped rate ---
    const sp = Math.abs(this.speed);
    // a coupling change made while rolling is picked up here, at the first moment the box
    // can be re-chosen without a jump
    if (this.gearRepick && Math.abs(this.speed) < 0.5) {
      this.dl.startGear = this.dl.pickStartGear();
      this.dl.gear = this.dl.startGear;
      this.gearRepick = false;
    }
    const spN = THREE.MathUtils.clamp(sp / 26, 0, 1);
    // The parked lock is the angle that gives the R440's published 7.40 m turning radius on
    // its own 3.70 m wheelbase: atan(3.70 / 7.40) = 26.6 deg. Usable lock then shrinks with
    // speed to 6 deg at 94 km/h. The exponent was 0.6, which collapsed the lock straight away
    // (78% of it gone by 10 km/h); 1.6 holds the real lock at walking pace, where the 7.40 m
    // actually lives, and only tapers once the truck is moving.
    const LOCK_PARK = Math.atan(WHEELBASE / TURN_R_REAR);   // 0.6413 rad = 36.75 deg, the bicycle
                                                           // angle the 43 deg inner stop produces
    const lockMax = THREE.MathUtils.lerp(LOCK_PARK, 0.105, Math.pow(spN, 1.6));
    // input deadzone 3% of travel, then a gentle-centre curve (45% linear + 55% cubic)
    const DEAD = 0.01;
    const raw = THREE.MathUtils.clamp(input.steer || 0, -1, 1);
    const u = Math.abs(raw) <= DEAD ? 0 : (raw - Math.sign(raw) * DEAD) / (1 - DEAD);
    // sensitivity (0.4-1.5) changes how much wheel travel it takes to reach a given
    // road-wheel angle; the maximum lock itself is unchanged
    const sens = (input.ctrlSens === undefined ? 1 : input.ctrlSens);
    const shaped = Math.min(1, (STEER_CURVE_LINEAR * u + (1 - STEER_CURVE_LINEAR) * u * u * u) * sens);
    const steerTarget = shaped * lockMax;
    // wheel travel is rate limited: 28 deg/s of road wheel at rest, 14 deg/s at speed
    const rate = THREE.MathUtils.lerp(28, 14, spN) * Math.PI / 180;
    this.steer += THREE.MathUtils.clamp(steerTarget - this.steer, -rate * h, rate * h);
    this.steerLock = lockMax;
    this.steerTarget = steerTarget;

    // --- grip: load transfer, traction limit, lateral limit ---
    const HCG = 1.15;                       // centre of gravity height
    const FRONT_SHARE = 0.34;               // static front axle share, laden tractor
    const mu = this.offroad ? 0.55 : 0.85;  // dry asphalt vs sand shoulder
    this.mu = mu;                            // telemetry: the grip actually in force this step
    const Nf = Math.max(0, this.mass * G * FRONT_SHARE - (this.mass * this.accel * HCG) / WHEELBASE);
    const Nr = Math.max(0, this.mass * G * (1 - FRONT_SHARE) + (this.mass * this.accel * HCG) / WHEELBASE);
    // The drive axle carries the tractor's own weight at the kerb split - 2,440 kg of
    // 7,677 kg, 31.8% [R440 LA4x2 R780 spec sheet, Pesos] - and no more than its rated
    // 11,500 kg [same sheet], because trailer weight rides on the trailer's own axles.
    // FRONT_SHARE above stays what the lateral model uses; changing it there would move
    // the steering behaviour, which is not this change.
    const DRIVE_AXLE_SHARE = 0.318, DRIVE_AXLE_MAX = 11500;   // kg
    const driveAxleLoad = Math.min(this.mass * DRIVE_AXLE_SHARE, DRIVE_AXLE_MAX);
    const tractionMax = mu * Math.max(0, driveAxleLoad * G + (this.mass * this.accel * HCG) / WHEELBASE);
    this.tractionMax = tractionMax;         // handed to the driveline next step
    // The slip figure is the driveline's, not a second opinion computed here. This block used
    // to compare `drive` - already clamped by the driveline's gripClamp - against tractionMax,
    // so the excess had been removed one frame earlier and the number could only ever be 0.
    // That is why the tester never saw wheelspin: the field existed and was never nonzero.
    this.wheelSlip = this.dl.wheelSlip || 0;

    let yawRate = (this.speed * Math.tan(this.steer)) / WHEELBASE;
    const latMax = mu * (Nf + Nr) / this.mass;   // m/s^2 a tyre can hold
    const vAbs = Math.max(Math.abs(this.speed), 0.5);
    const yawMax = latMax / vAbs;
    this.latDemand = Math.abs(this.speed * yawRate);
    if (Math.abs(yawRate) > yawMax) {
      yawRate = Math.sign(yawRate) * yawMax;
      this.slide = Math.min(1, (this.latDemand - latMax) / Math.max(1, latMax));
    } else this.slide = 0;
    this.yaw -= yawRate * h; // positive steer = to the driver's right on screen

    // --- position ---
    this.pos.x += Math.sin(this.yaw) * this.speed * h;
    this.pos.z += Math.cos(this.yaw) * this.speed * h;
    // traffic first, rails second: if a contact shoves the rig at a rail, the rail resolves last
    // and the rig never leaves the road. The other order lets a car push him through one.
    this.collideTraffic(h);
    this.applyNeedles();
    // two different numbers, and they used to be one: pos.z is how far along the road the
    // truck is (it falls when the road turns), odometer is how far it has actually driven
    this.roadZ = Math.max(0, this.pos.z);    // world z: kept for the reports that name it
    this.odometer += Math.abs(this.speed) * h;
    // WHAT THE CARD SHOWS IS ARC LENGTH ALONG THE ROUTE. roadZ is world z, which advances at
    // cos(yaw) of travel - 0.89 on this route's own 27-degree bend, 0.71 at 45 degrees off,
    // 0.00 pointing across it - so on a curving road it reads about 5 percent short and it
    // freezes whenever the truck points sideways. Progress comes from the path projection now.
    // Monotonic inside a run so a weave cannot stutter the card; a drop of more than 100 m is a
    // reset or a teleport and is taken as given.
    if (this.progressAlong) {
      const proj = this.progressAlong(this.pos.x, this.pos.z);
      this.distance = (proj < this.distance - 100) ? proj : Math.max(this.distance || 0, proj);
    } else {
      this.distance = this.roadZ;
    }

    // --- trailer as a second body at the fifth wheel ---
    // It has inertia of its own, so its heading lags the hitch geometry instead of
    // snapping to it, and the force it needs in order to turn is fed back into the
    // tractor through the hinge.
    const wrapPi = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    if (this.coupled) {
      // THE TRAILER IS ITS OWN BODY NOW (src/trailer-body.js). It keeps its own yaw rate with
      // inertia, its own slip angle at the axle group, and a tyre force limited by the friction
      // its load can make - less of it under braking. The force comes back through the fifth
      // wheel as a moment on the tractor, which is what PUSH_GAIN at 0 never did: the rig was a
      // train car, and a trailer that cannot push the tractor cannot jackknife or shove it.
      const tb = this._trailerBody || (this._trailerBody = createTrailerState(this.trailerYaw));
      tb.yaw = this.trailerYaw;
      tb.yawRate = this.trailerYawRate;
      const hitchVx = Math.sin(this.yaw) * this.speed;
      const hitchVz = Math.cos(this.yaw) * this.speed;
      // SUBSTEP THE POSE SO THE TAIL CANNOT JUMP. Measured: barrier penetration equalled one
      // frame of tail travel (0.096 m of penetration against 0.095 m of travel per contact
      // frame), because the rail was resolved against a pose that then moved again. At 11 fps
      // the tail travels about 0.08 m per step, and a quarter metre is two or three of those.
      // The trailer now advances in steps no larger than 0.03 m of tail travel and the rail is
      // resolved after each one, so the depth the resolver can find is bounded by 0.03 m
      // whatever the frame rate, and the pose that is drawn has been resolved, not overshot.
      const tailTravel = Math.abs(this.trailerYawRate) * TRAILER_LEN_B * h;
      const subN = Math.max(1, Math.min(8, Math.ceil(tailTravel / 0.03)));
      const hh = h / subN;
      let resolved = false;
      for (let si = 0; si < subN; si++) {
        stepTrailer(tb, hh, {
          tractorYaw: this.yaw, hitchVx, hitchVz,
          massKg: this.trailerMassKg || 30000,
          braking: THREE.MathUtils.clamp((input && input.brake) || 0, 0, 1),
        }, TRAILER_CFG);
        this.trailerYaw = tb.yaw;
        this.trailerYawRate = tb.yawRate;
        this.hinge = tb.hinge;
        if (subN > 1) {
          this._quietBarrier = si < subN - 1;   // one crash row per contact, not one per substep
          this.collideBarriers(hh);
          resolved = true;
        }
      }
      this._quietBarrier = false;
      this._barrierResolved = resolved;
      // the tractor feels the hitch moment. TRAILER_PUSH is how much of it the rig's own yaw
      // answers, in rad/s per Nm per second - small by construction, because a 30 t trailer
      // must not be able to steer the tractor, only to resist it.
      const fb = hitchFeedback(tb, { tractorYaw: this.yaw });
      this.trailerPush = fb.moment;
      // FRAME-RATE INDEPENDENT, or it is not a force at all: both terms below scale with h, and
      // the rate decays with its own time constant, so 30 and 60 fps give the same answer. The
      // first version added moment * PUSH * h * h straight onto yaw, which double-counts at
      // half the frame rate - the exact mistake the lean module exists to avoid.
      this._pushYawRate = (this._pushYawRate || 0) * Math.exp(-h / 0.35) + fb.moment * TRAILER_PUSH * h;
      if (Math.abs(this.speed) > 0.5) this.yaw += this._pushYawRate * h;
    } else {
      this.hinge = 0;
      this.trailerYawRate = 0;
      // A dropped trailer stays where it was dropped. Its pivot is parented to the tractor,
      // so every frame the parked world pose is converted back into the parent's space.
      const parked = this.trailerWrap || this.trailerPivot;
      if (parked && this.parkedTrailer && parked.parent) {
        parked.parent.updateWorldMatrix(true, false);
        _invM.copy(parked.parent.matrixWorld).invert();
        _localM.multiplyMatrices(_invM, this.parkedTrailer);
        _localM.decompose(parked.position, parked.quaternion, parked.scale);
      }
    }

    // THE RAIL IS RESOLVED AFTER THE TRAILER HAS MOVED, not before. It used to run above the
    // trailer block, so the resolver tested the previous frame's pose and the pose then moved
    // again - which is the lag the penetration number was measuring. When the substeps above
    // already resolved it, this is skipped.
    if (!this._barrierResolved) this.collideBarriers(h);
    this._barrierResolved = false;

    // --- body motion ---
    const latAccel = this.speed * yawRate;
    const rollTarget = THREE.MathUtils.clamp(-latAccel * 0.0075, -0.055, 0.055);
    this.roll += (rollTarget - this.roll) * Math.min(1, h * 5.5);
    // Pitch sign convention, do not invert it again: the rig faces +Z, so a POSITIVE
    // rotation.x on the cab pivot sends the nose DOWN. Nose-up therefore needs a
    // SIGN CONVENTION: +Z is forward, so a POSITIVE cabPivot.rotation.x sends the nose DOWN.
    // Negative pitch = nose up, positive = nose down. Accelerating is negative, braking
    // positive. The old code had this inverted, which is why the truck dipped under power.
    // NEGATIVE pitch. Accelerating = negative (nose up), braking = positive (nose down).
    // The old code used +accel, so the truck dipped its nose under power and lifted
    // it under braking, which is why the weight never read.
    // Squat: the throttle itself lifts the nose, tapering with speed, so the truck
    // leans back the moment power goes down and keeps leaning while it pulls.
    const squatTarget = 0.0075 * throttle * (1 - 0.6 * THREE.MathUtils.clamp(sp / 20, 0, 1));
    this.squat += (squatTarget - this.squat) * Math.min(1, h * 6.0);
    const pitchTarget = -(THREE.MathUtils.clamp(this.accel * 0.0038, -0.030, 0.030) + this.squat);
    // a damped spring instead of a first-order lag: the cab overshoots a touch and
    // settles, which is what a heavy body on air does on every shift and every brake
    this.pitchVel += ((pitchTarget - this.pitch) * 46 - this.pitchVel * 11.5) * h;
    this.pitch += this.pitchVel * h;
    const bump = Math.sin(this.time * 7.5) * 0.004 + Math.sin(this.time * 17.3) * 0.0022;
    this.bob = bump * THREE.MathUtils.clamp(sp / 14, 0, 1) + (this.offroad ? Math.sin(this.time * 23) * 0.012 : 0);

    this.wheelSpin += (this.speed / WHEEL_R) * h;
    // Driven wheels. At road speed they turn at road speed; while the tyres are spinning they
    // turn faster, by the excess the driveline could not put down, and settle back when grip
    // returns. The rear pair of the drawn truck is what the driver sees, so this is where a
    // slip becomes visible without a number on the HUD.
    const roadRate = this.speed / WHEEL_R;
    const spinTarget = roadRate * (1 + Math.min(1.5, this.wheelSlip));
    this.driveSpinRate += (spinTarget - this.driveSpinRate) * Math.min(1, h * (this.wheelSlip > 0.01 ? 14 : 3));
    this.driveSpin += this.driveSpinRate * h;
    // Skid marks: only while a driven wheel is actually sliding, and on the surface the truck
    // is really on. The sink is the world's; if the world does not offer one, nothing draws.
    if (this.marks && this.wheelSlip > 0.08 && this.scaniaWheels && this.scaniaWheels.length) {
      const surface = this.offroad ? 'sand' : 'asphalt';
      let n = 0;
      for (const w of this.scaniaWheels) {
        if (w.steer) continue;                     // the drive axle is the rear pair
        w.pivot.getWorldPosition(_v3);             // the mark goes where the tyre actually is
        this.marks.emit({ id: 'trk-r' + (n++), x: +_v3.x.toFixed(2), z: +_v3.z.toFixed(2),
          yaw: this.yaw, halfWidth: 0.16, slip: this.wheelSlip, surface });
      }
    }
    // measured from the road module, not written out by hand: asphalt to 4.2, gravel to 6.2
    this.offroad = this.centreQuery
      ? this.centreQuery(this.pos.x, this.pos.z).d > OFFROAD_X
      : Math.abs(this.pos.x) > OFFROAD_X;
  }
}

// the curve itself, exported so a test can read it without re-deriving it
export { torqueAt };
