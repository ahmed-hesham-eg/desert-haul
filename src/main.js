import * as THREE from 'three';
import { buildWorld, ROAD_LEN, pathNearest } from './world.js';
import { JobBoard } from './jobs.js';
import { Run, formatClock } from './run.js';
import './minimap.js';   // the route map: draws the road from window.__worldRoad().centre, the same
                         // array the ribbon, barriers, furniture and traffic are placed from, so the two cannot drift
import { GEARBOX } from './driveline.js';
import { gearLabel } from './truck.js';
import { Truck } from './truck.js';
import { createInput, createAudio } from './controls.js';
import { BUILD_STAMP } from './version.js';
import { installDashFace } from './dashface.js';
import { lateralAccel, applyLean, applyShake, reset as fxReset, state as fxState } from './camera-fx.js';

const $ = (id) => document.getElementById(id);
const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || Math.min(screen.width, screen.height) < 600;

const errors = [];
// The loading overlay covers the start button while it is up, so a tap there never reached
// #go at all. Count every pointerdown on the page, hold the ones that land before the game
// is ready, and let the overlay stop eating taps the moment the bar is full.
document.addEventListener('pointerdown', (e) => {
  tapsReceived++;
  // A CONTROL IS NOT A TAP-TO-START. This listener is on capture, so it runs BEFORE any
  // button's own handler: a real finger on JOBS was consumed as "start driving", #start was
  // hidden under it, and the board never opened - measured, elementFromPoint at the button's
  // centre returned the button itself, so nothing was covering it, the tap was just eaten here.
  const t = e && e.target;
  if (t && t.closest && t.closest('button, a, input, select, textarea, [role="button"]')) return;
  if (!window.__READY || !truck) {
    pendingStart = true;
    const lb = $('loading'); if (lb) lb.classList.remove('hide');
    return;
  }
  if (!started) startGame();
}, true);

// A boot that fails must never leave a page that looks loaded and is dead. QA cold-loaded
// 09:56:31Z on a fresh profile, the model stalled at 10 percent, and what the player got was
// the truck at 6 m, speed 0, and nothing that started it: the loader had been hidden by the
// progress path, the start overlay never got 'on' because __READY was false, and a tap on the
// canvas only re-showed a bar with no way forward. So the failure state is its own overlay,
// created here, on top of everything, naming the asset and offering a retry that re-requests
// the failed file with a fresh URL instead of reloading into the same cache entry.
function fail(msg) {
  errors.push(msg);
  window.__BOOT.stage = 'failed'; window.__BOOT.err = msg;
  const e = $('err');
  if (e) e.textContent = msg;
  const lb = $('loading'); if (lb) lb.classList.remove('hide');
  const st = $('start'); if (st) st.classList.remove('on');
  let box = document.getElementById('bootfail');
  if (!box) {
    box = document.createElement('div');
    box.id = 'bootfail';
    box.style.cssText = 'position:fixed;inset:0;z-index:99999;display:flex;flex-direction:column;'
      + 'align-items:center;justify-content:center;gap:12px;padding:24px;text-align:center;'
      + 'background:rgba(10,10,12,.94);color:#f2efe9;font:500 14px/1.45 ui-monospace,SFMono-Regular,monospace';
    const t = document.createElement('div');
    t.textContent = 'THE GAME COULD NOT START';
    t.style.cssText = 'font:700 13px/1 ui-monospace,monospace;letter-spacing:.12em;color:#c8452f';
    const m = document.createElement('div');
    m.id = 'bootfailMsg';
    m.style.cssText = 'max-width:34em;opacity:.9;white-space:pre-wrap';
    const b = document.createElement('button');
    b.id = 'bootfailRetry';
    b.textContent = 'RETRY';
    b.style.cssText = 'margin-top:6px;padding:12px 22px;font:700 13px/1 ui-monospace,monospace;'
      + 'letter-spacing:.08em;background:#c8452f;color:#fff;border:0;border-radius:8px;cursor:pointer';
    b.addEventListener('click', () => bootRetry());
    box.appendChild(t); box.appendChild(m); box.appendChild(b);
    document.body.appendChild(box);
  }
  const m = document.getElementById('bootfailMsg');
  if (m) m.textContent = String(msg || 'unknown error') + '\n\nTap RETRY to fetch it again.';
}

// The retry has to be a NEW REQUEST, not a reload of the same cache entry: the GLB and the
// world textures both carry a ?cb= token that comes from the page URL, so a reload with a
// fresh token re-downloads exactly the files that failed and nothing else.
function bootRetry() {
  // NO CACHE-BUSTER. A retry that re-fetches the asset that just timed out guarantees a second
  // cold download and on a slow connection can loop: the point of a retry is to keep the bytes
  // already received, and the service worker's copy is exactly that.
  try { location.reload(); } catch (_) {}
}
if (typeof window !== 'undefined') { window.__RETRY = bootRetry; window.__BOOT_FAIL = fail; }

const canvas = $('c');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({
    canvas, antialias: false, powerPreference: 'high-performance',
    stencil: false, depth: true, alpha: false,
  });
} catch (err) {
  fail('This device could not start 3D rendering.\n' + err.message);
  throw err;
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.98;
// On the record, because every emissive and brightness figure derived off this build depends on
// it: an ACES curve is not three's default and a table derived under NoToneMapping lands about a
// stop low here. Printed as names as well as numbers so a reader does not have to look up 4.
{
  const tmName = (v) => ({ 0: 'NoToneMapping', 1: 'LinearToneMapping', 2: 'ReinhardToneMapping', 3: 'CineonToneMapping', 4: 'ACESFilmicToneMapping', 5: 'CustomToneMapping' }[v] || ('unknown(' + v + ')'));
  console.log('TONE mapping ' + tmName(renderer.toneMapping) + ' (' + renderer.toneMapping + ')'
    + ' | exposure ' + renderer.toneMappingExposure
    + ' | outputColorSpace ' + renderer.outputColorSpace
    + ' | toneMappingIsThreeDefault ' + (renderer.toneMapping === 0));
}
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
// the shadow map does not need rebuilding every frame: 15 Hz is invisible at speed
// and it takes half the draw calls off three frames in four
renderer.shadowMap.autoUpdate = false;
renderer.shadowMap.needsUpdate = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.4, 4000);

let renderScale = isMobile ? 0.9 : 1.0;
let mirrorEvery = 3;                    // mirror refresh interval, stepped by the same ladder
const DPR_MAX = 2.0;
// The Quality row caps the device pixel ratio. It used to call setPixelRatio() itself, and the
// adaptive scaler below rewrote it on the very next applySize() - which is why switching High,
// Medium and Low moved nothing at all. The cap now lives here and applySize() honours it.
let qCap = DPR_MAX;

function applySize() {
  const w = window.innerWidth, h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
  renderer.setPixelRatio(Math.min(dpr, qCap) * renderScale);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
applySize();
window.addEventListener('resize', () => { applySize(); checkOrientation(); });
window.addEventListener('orientationchange', () => setTimeout(() => { applySize(); checkOrientation(); }, 250));

function checkOrientation() {
  const portrait = window.innerHeight > window.innerWidth * 1.05;
  $('rotate').classList.toggle('on', portrait && started);
  portraitPaused = portrait && started;
  if (portrait) { input.reset(); }
}

// ---------------- loading ----------------
// The bar is BYTES RESOLVED, not phases. Counting phases was the defect he reported twice: the
// eleven-step version still reached 100 percent at 8.5 s while scania-v8.glb - 3.2 MB, the single
// biggest asset in the boot - only landed at 17.3 s. The weights below are the actual sizes of
// what the boot fetches, so the big model carries its real share and the bar cannot finish
// without it.
const W_CODE = 921000;      // bundle.js
const W_TEX = 1330758;      // the six ground textures + sky.jpg
const W_MODELS = 5329328;   // semi.glb + scania-v8.glb + semi_trailer_v2.glb
const W_TOTAL = W_CODE + W_TEX + W_MODELS;
let codeDone = 0, texSteps = 0, readyDone = 0;
const modelLoaded = new Map(), modelTotal = new Map();
function barFraction() {
  let md = 0;
  for (const v of modelLoaded.values()) md += v;
  return Math.min(0.995, (codeDone * W_CODE + Math.min(1, texSteps / 8) * W_TEX + md) / W_TOTAL);
}
function bump(what) {
  const __b0 = performance.now();
  if (window.__noteProgress) window.__noteProgress();
  if (what === 'code') codeDone = 1;
  else if (what === 'tex') texSteps++;
  else if (what === 'ready') readyDone = 1;
  const pct = readyDone ? 100 : Math.round(barFraction() * 100);
  $('bar').style.width = pct + '%';
  // the bar is steps done, not readiness: at 100 percent the model may still be decoding,
  // and a finished-looking screen with no start button is what a lost tap feels like
  $('pct').textContent = pct >= 100 ? 'starting\u2026' : pct + '%';
  if (window.__BOOT && window.__BOOT.tex) $('pct').textContent = pct + '% \u00b7 ' + String(window.__BOOT.tex).split('/').pop();
  if (window.__BOOT) {
    const dt = performance.now() - __b0;
    window.__BOOT.bumpMs = +((window.__BOOT.bumpMs || 0) + dt).toFixed(1);
    window.__BOOT.bumpMax = Math.max(window.__BOOT.bumpMax || 0, +dt.toFixed(1));
    window.__BOOT.bumpCount = (window.__BOOT.bumpCount || 0) + 1;
  }
}

// a URL flag keeps the test track out of the way of the game itself
try { if (/[?&]track=1/.test(location.search)) window.__TRACK = true; } catch (_) {}
const input = createInput(document);
const audio = createAudio();
window.__audio = audio;   // debug hook: a harness can drive update() at a fixed rate
let started = false;
let world = null;
let truck = null;
// boot is async and the start button exists in the DOM before the world does. A tap that
// lands in that window used to set `started` and throw the start screen away with no truck
// behind it, so the player saw a HUD and a frozen world. Count every tap, hold the ones
// that arrive early, and replay them the moment the world is ready.
let tapsReceived = 0;
// route completion: the bar used to clamp at the end of the road and nothing happened
let routeDone = false, routeT0 = 0, topKmh = 0;
// The load is a measurement mode, not a driving option: bobtail or the 40 t combination, and the
// acceleration curve is read per mode. It sets the mass on the truck AND the driveline and then
// resets, because a mass change without a reset leaves the traction limit computed for the
// previous mode - the tester proved that by hand before the control existed.
const MASS_BOBTAIL = 7677;   // kg, tractor unit only, from the reference vehicle's kerb weight
const MASS_LOADED = 40000;
// THE COUPLED TARE, and it is not 40 t. MASS_LOADED is the combination WITH a 26 t cement load,
// so the empty combination is 14,000 kg; the garage's 38/40 t cards are not tares either.
const TARE_COUPLED = MASS_LOADED - 26000;
let loadMode = 'loaded';
// The run's clock is the simulation's, not the wall's. When a frame needs more than fifteen
// steps the loop drops the leftover accumulator, so a slow device runs the simulation below
// real time; a wall clock then reports the run as longer and the average speed as lower than
// they were. This counts fixed steps, and the HUD's trip clock reads the same counter.
let simSeconds = 0;
window.__simSeconds = () => simSeconds;
// portrait: the rotate hint is up, so the world must stop. It used to keep running
// underneath - the rig went on at 112 km/h behind the overlay and arrived while nobody drove.
let portraitPaused = false;
// Three surfaces take the whole screen and each is owned by a different file: the settings panel
// (#panel.on, this file), the turn-your-phone overlay (#rotate.on, this file) and the garage
// (body.dh-garage-open, the HUD lane's contract). While any of them is up the truck must not
// move and the mission clock must not run: the tester opened settings and the truck rolled
// 4.85 m in half a second with the speed climbing, because only the portrait flag was wired.
function uiPaused() {
  const p = document.getElementById('panel');
  if (p && p.classList.contains('on')) return true;
  const r = document.getElementById('rotate');
  if (r && r.classList.contains('on')) return true;
  if (document.body && document.body.classList.contains('dh-garage-open')) return true;
  return false;
}
let pendingStart = false;
// texFailed is always present and null so a tester can tell 'no texture failed' from
// 'the field does not exist on this build' - the two are indistinguishable otherwise.
window.__BOOT = { stage: 'idle', t0: 0, err: null, texFailed: null };
// progress hook, defined before boot() runs: the watchdog below asks whether anything has moved
// recently, and every bump() and every model progress event answers it.
let lastProgressAt = performance.now();
window.__noteProgress = () => { lastProgressAt = performance.now(); };

async function boot() {
  window.__BOOT.stage = 'world'; window.__BOOT.t0 = performance.now();
  bump('code'); // bundle itself
  world = await buildWorld(scene, renderer, () => bump('tex'));
  // the world build is one unbroken task: print where its time went, so the yield work has a target
  if (window.__BOOT.stages && window.__BOOT.stages.length) {
    let prev = 0;
    const parts = window.__BOOT.stages.map(([n, t]) => { const d = t - prev; prev = t; return n + ' ' + d + 'ms'; });
    console.log('BOOT stages ' + parts.join(' | ') + ' | total ' + prev + 'ms');
  }
  window.__BOOT.stage = 'truck';
  truck = new Truck();
  window.__truck = truck;                 // the harness reads this the moment it exists
  if (world && world.barriers) truck.setBarriers(world.barriers);
  // traffic is solid: the truck is handed the live body list once, and reads each vehicle's pose
  // back out of the instance matrices every frame, so nothing here can go stale
  if (world && world.traffic) truck.setTraffic(world.traffic.bodies);
  if (world && world.centreQuery) truck.setCentreQuery(world.centreQuery);
  // PROGRESS BY ARC LENGTH, NOT WORLD Z. The road curves, so world z runs at 0.952 of arc
  // length near the end of this route: spawnAt(1850) lands at z 1760.7 and spawnAt(1990) at
  // z 1895.8, which means the mission card could never read past about 1,905 on a 2,000 m
  // road and the finish test `distance >= ROAD_LEN - 1` could never fire. The projection
  // already existed in world.js for the grading and the furniture; the truck just was not
  // using it.
  truck.progressAlong = (x, z) => pathNearest(x, z).dist;
  // skid marks: the world owns the geometry and the fade, the truck only says where a tyre
  // is sliding. Absent in this tree, so the call is a no-op until the world's sink lands.
  if (world && world.marks) truck.setMarks(world.marks);
  window.__MARKS = world && world.marks ? 'present' : 'absent';
  try {
    window.__BOOT.stage = 'model';
    const bar = $('bar'); if (bar && bar.firstElementChild) bar.firstElementChild.classList.add('indet');
    await truck.load(renderer, (ev) => {
      if (window.__noteProgress) window.__noteProgress();
      // the model's own byte progress drives the bar: this is the phase that used to be a
      // single step awarded only after the biggest file had already arrived
      if (ev && ev.url) {
        modelTotal.set(ev.url, ev.total || 0); modelLoaded.set(ev.url, ev.loaded || 0);
        bump();
      }
    });
    if (bar && bar.firstElementChild) bar.firstElementChild.classList.remove('indet');
    // every model is in and parsed: the load is done, so the bar is done. The compile that
    // follows says 'starting...' rather than pretending the download is still running.
    bump('ready');
  } catch (err) {
    window.__BOOT.stage = 'failed'; window.__BOOT.err = 'model: ' + err.message;
    fail('The truck model failed to load.\n' + err.message);
    console.error(err);
    return;
  }
  // give the textures a moment to finish decoding before we show the scene
  const warm = Date.now();
  scene.add(truck.root);
  world.update(truck.pos, camera.position);
  renderer.compile(scene, camera);
  // mirrors: bind now that the model is in, and pay the four cameras' shader compile behind the
  // loading bar rather than on the first cockpit switch, which is the first thing he does.
  if (truck.mirrors) {
    truck.mirrors.bind(renderer, scene, camera, () => camMode === 'cockpit');
    try { truck.mirrors.warm(); } catch (e) { console.warn('mirror warm failed: ' + (e && e.message)); }
  }
  // dash face detail: placed off the cockpit camera's own raycast, in the interior mesh's space
  try { installDashFace({ scene, camera, renderer, isCockpit: () => camMode === 'cockpit' }); }
  catch (e) { console.warn('dashface install failed: ' + (e && e.message)); }
  // TEXTURE BUDGET, THE CHEAP HALF: one cap the renderer will accept, mipmaps on, anisotropy
  // sane. Measured on the served build: 69 textures, the largest two at 2048 x 2048, five above
  // 1024, and the device reports a maximum of 8192 - so nothing is downscaled today and the cap
  // is a guard against the next asset, not a change to this one. A 1024 cap would take those two
  // from about 22.4 MB each to 5.6 MB each, roughly 33 MB of texture memory, at half the detail.
  try {
    const cap = 2048;
    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const seen = new Set();
    let downscaled = 0, mipsOn = 0, anisoSet = 0;
    scene.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap', 'bumpMap']) {
          const t = m[k];
          if (!t || !t.isTexture || seen.has(t.uuid)) continue;
          seen.add(t.uuid);
          const img = t.image;
          const w = img && (img.width || img.videoWidth) || 0;
          const h = img && (img.height || img.videoHeight) || 0;
          if (!w || !h) continue;
          if (Math.max(w, h) > cap && typeof document !== 'undefined') {
            const k2 = cap / Math.max(w, h);
            const cw = Math.max(1, Math.round(w * k2)), ch = Math.max(1, Math.round(h * k2));
            try {
              const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
              cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
              t.image = cv; t.needsUpdate = true; downscaled++;
            } catch (e) { /* a compressed texture cannot be drawn back; it is already small */ }
          }
          if (t.generateMipmaps === false && t.minFilter !== THREE.NearestFilter) { t.generateMipmaps = true; t.needsUpdate = true; mipsOn++; }
          // A FLOOR, NOT A CEILING: textures that already had 8 keep it, and only those below
          // the floor are raised. Clamping everything to 4 was a quality loss for no gain.
          if (t.anisotropy < maxAniso) { t.anisotropy = maxAniso; t.needsUpdate = true; anisoSet++; }
        }
      }
    });
    window.__TEXBUDGET = { cap, maxAniso, textures: seen.size, downscaled, mipsOn, anisoSet };
  } catch (e) { console.warn('texture budget failed: ' + (e && e.message)); }
  const wait = Math.max(0, 600 - (Date.now() - warm));
  setTimeout(() => {
    bump('ready');
    $('loading').classList.add('hide');
    $('start').classList.add('on');
    window.__READY = true;
    window.__BOOT.stage = 'ready';
    // THE FIRST FRAME MUST MATCH EVERY LATER ONE. applyCabVisibility() was only ever called from
    // setCam(), and the cab's trim group - headliner, header bar, the rest - is built visible, so
    // from load until the player pressed the camera key the interior trim was drawn in the
    // outside view: a dark plate 2.34 m wide hanging in front of the windscreen, 1.09 m ahead of
    // the cab's own face. Measured on the live build: trim.visible true on load in chase, true in
    // cockpit, false only after returning to chase. Calling it here, and again when a run starts,
    // makes the opening frame the same as every frame after it.
    applyCabVisibility();
    // a player who recovered must not still be reading a failure message
    window.__BOOT.err = null;
    try {
      const bf = document.getElementById('bootfail');
      if (bf) bf.remove();
      const er = $('err'); if (er) er.textContent = '';
    } catch (_) {}
    window.__truck = truck;
    if (window.__bakeRestEnv) { try { window.__bakeRestEnv(); } catch (e) {} }   // the other three sky environment maps, in idle time
    if (pendingStart || window.__earlyTap) {   // __earlyTap is set by the inline script in
      pendingStart = false; window.__earlyTap = false;   // index.html, before the bundle exists
      startGame();
    }
  }, wait);
}

// ---------------- camera ----------------
const UP = new THREE.Vector3(0, 1, 0);
const camPos = new THREE.Vector3(21, 9, 26);
const camLook = new THREE.Vector3(0, 2, 10);
const tmpA = new THREE.Vector3();
const tmpB = new THREE.Vector3();
let orbit = 0.66;
let camMode = 'chase';
// ---- game loop: one job, one run, one report ----------------------------------------------
// The board fixes a deadline from the route length the build actually drives; the run is the
// thing that scores. Both are inert until a run starts, so nothing here changes the driving.
const jobBoard = new JobBoard({ routeLengthM: ROAD_LEN });
let currentRun = null;
let currentJob = null;
// the board's pick event carries the weight, so the mass mapping needs no second lookup
if (typeof document !== 'undefined') {
  document.addEventListener('dhjobs:pick', (e) => {
    const d = (e && e.detail) || {};
    try {
      if (d.id) { currentJob = jobBoard.accept(d.id); if (!currentJob) console.error('JOBS: pick ' + d.id + ' matched no job'); }
      if (truck && d.weightT > 0) {
        // the job's own cargo mass replaces the fixed 40 t load: a 26 t job must not drive
        // like a 16 t one, or the deadline that makes the heavy job winnable is fiction
        // The job's payload REPLACES the fixed 40 t load rather than adding to it: the base is
        // MASS_EMPTY (16,000 kg, tractor + empty trailer), so a 22 t job runs at 38 t, a 26 t job
        // at 42 t and a 16 t job at 32 t. Adding a payload to a loaded 40 t combination would
        // make the heavy job a 66 t truck nobody meant to build.
        // NEVER fall back to truck.mass: a loaded mass is not a tare, and reading one applied the
        // cargo a second time (cement measured at 92,000 kg).
        const tare = (isFinite(truck.tareMass) && truck.tareMass > 0) ? truck.tareMass : TARE_COUPLED;
        truck.mass = tare + d.weightT * 1000;
        if (truck.dl) truck.dl.mass = truck.mass;
        console.log('JOBS weightT ' + d.weightT + ' -> truck mass ' + truck.mass);
      }
      // TAKE JOB HAS TO LEAVE THE BOARD, or the player is left looking at it with the truck
      // behind: measured, the board stayed open after a pick, #start stayed hidden and a real
      // pointer held on the throttle for 3.5 s read 0 km/h. Close it, then start.
      try { if (window.DesertJobs && window.DesertJobs.close) window.DesertJobs.close(); } catch (_) {}
      if (currentJob && !started) { if (window.__startGame) window.__startGame(); }
      else if (currentJob) { beginRunScreen(); startRun(); }   // run two gets the same start as run one
    } catch (err) { console.warn('job pick failed: ' + (err && err.message)); }
  });
  document.addEventListener('dhjobs:closed', (e) => {
    const to = (e && e.detail && e.detail.returnTo) || 'start';
    console.log('JOBS closed to ' + to);
  });
}
// THE GARAGE'S ONE REAL BUTTON. `Drive this truck` emitted garage:action and nothing listened,
// so the truck never changed and the screen closed nothing: a dead button on a screen that
// otherwise looks finished. These are the same two calls the settings buttons already make.
if (typeof document !== 'undefined') {
  document.addEventListener('garage:action', (e) => {
    const d = (e && e.detail) || {};
    if (d.action !== 'drive' || !d.engineId) return;
    try {
      // setEngine does NOT change the tare: the two trucks differ by engine (620 against 440),
      // not by two tonnes of steel. The garage's own card mass is not a tare either.
      if (truck && truck.setEngine) { truck.setEngine(d.engineId); console.log('GARAGE engine ' + d.engineId + ', tare stays ' + truck.tareMass + ' kg'); }
      if (audio && audio.setEngineProfile) audio.setEngineProfile(d.engineId);
      if (mirrors && mirrors.setEngineProfile) mirrors.setEngineProfile(d.engineId);
      if (window.DesertGarage && window.DesertGarage.close) window.DesertGarage.close();
      console.log('GARAGE drive ' + d.engineId);
    } catch (err) { console.warn('garage drive failed: ' + (err && err.message)); }
  });
}
if (typeof document !== 'undefined') {
  const bind = () => {
    const jb = document.getElementById('jobsBtn');
    if (jb) jb.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openJobs('start'); });
    const nj = document.getElementById('nextJob');
    if (nj) nj.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openJobs('done'); });
    const da = document.getElementById('doneAgain');
    if (da) da.addEventListener('click', (e) => { e.preventDefault(); openJobs('done'); }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();
}
// THE RUN IS OVER AND THE NEXT STEP IS THE BOARD. The HUD's CONTINUE dispatches this and also
// calls __afterRun() directly, so a missing listener cannot leave a dead button.
if (typeof document !== 'undefined') {
  document.addEventListener('dh:end-continue', () => { openJobs('start'); });
}
if (typeof window !== 'undefined') { window.__afterRun = () => openJobs('start'); }
function openJobs(returnTo) {
  try {
    if (!window.DesertJobs || !window.DesertJobs.open) return false;
    window.DesertJobs.open(jobBoard.offer(), { returnTo: returnTo || 'start', clock: formatClock });
    return true;
  } catch (e) { console.warn('jobs open failed: ' + (e && e.message)); return false; }
}
function startRun() {
  // A run that does not exist must say so, not vanish: the first wiring called accept() with
  // no id, got null, and tickRun skipped it silently - the loop looked installed and produced
  // nothing. Every dead end here is a console error and a visible state.
  try {
    if (!currentJob) {
      const offers = jobBoard.offer();
      if (!offers.length) { console.error('RUN: the job board offered no jobs'); return null; }
      currentJob = jobBoard.accept(offers[0].id);
    }
    if (!currentJob) { console.error('RUN: accept() returned no job'); return null; }
    currentRun = new Run(currentJob).start({ t: simSeconds, odometer: truck ? (truck.odometer || 0) : 0, litresUsed: truck ? (truck.litresUsed || 0) : 0 });
    // THE RUN OWNS THE PAYLOAD. The pick handler maps the weight too, but starting a run calls
    // setTrailer(true), which sets the fixed 40 t loaded mass back - measured: a 22 t job picked
    // from the board drove at 40,000 kg. Applying it here is the last word before the drive.
    try {
      const wT = Number(currentJob && currentJob.weightT);
      if (truck && isFinite(wT) && wT > 0) {
        // LOADED = THE TRUCK'S OWN EMPTY MASS + THE CARGO. The absolute 16,000 + weightT threw the
        // truck's own mass away, so a 26 t job read 42,000 kg on both the 620 and the lighter 440
        // and picking a truck changed nothing once loaded. tareMass is what the garage set.
        const tare = (isFinite(truck.tareMass) && truck.tareMass > 0) ? truck.tareMass : TARE_COUPLED;
        truck.mass = tare + wT * 1000;
        if (truck.dl) truck.dl.mass = truck.mass;
        console.log('RUN mass ' + truck.mass + ' kg for ' + wT + ' t of cargo');
      }
    } catch (_) {}
    window.__RUN = currentRun;   // the fault log has to be readable from outside the page
    if (window.__LOOP) { window.__LOOP.job = currentJob.id || currentJob.title || 'job'; window.__LOOP.run = true; window.__LOOP.jobError = null; }
    if (window.DesertHud && window.DesertHud.setMission) window.DesertHud.setMission(currentRun.mission());
    console.log('RUN started: ' + (currentJob.title || currentJob.id) + ' ' + currentJob.weightT + ' t');
    return currentRun;
  } catch (e) {
    console.warn('run start failed: ' + (e && e.message)); currentRun = null;
    if (window.__LOOP) window.__LOOP.jobError = String(e && e.message);
    return null;
  }
}

function tickRun(dt) {
  if (!currentRun || !truck) return;
  try {
    currentRun.tick({
      t: simSeconds, odometer: truck.odometer || 0, speedKmh: (truck.speed || 0) * 3.6,
      litresUsed: truck.litresUsed || 0, barrierContact: !!truck.barrierContact,
      barrierPenetration: truck.barrierPenetration || 0, trafficContact: !!truck.trafficContact,
      trafficImpact: truck.trafficImpact || 0, trafficPenetration: truck.trafficPenetration || 0,
      trafficClosing: truck.trafficClosing || 0,
      offroad: !!truck.offroad
    });
    if (window.DesertHud && window.DesertHud.setMission) window.DesertHud.setMission(currentRun.mission());
  } catch (e) { console.warn('run tick failed: ' + (e && e.message)); currentRun = null; }
}
let orbYaw = Math.PI, orbPitch = 0.30, orbDist = 21;
const tmpQ = new THREE.Quaternion();
const QP = new URLSearchParams(location.search);
if (QP.get('cab')) window.__CAB_URL = QP.get('cab');
if (QP.get('hide')) window.__CAB_HIDE = QP.get('hide');
if (QP.get('full')) window.__CAB_FULL = true;
const DEBUG = !!QP.get('debug');
if (QP.get('wheel')) window.__CAB_WHEEL = QP.get('wheel');
if (QP.get('eyey')) window.__CAB_EYE = { x: +QP.get('eyex'), y: +QP.get('eyey'), z: +QP.get('eyez'), tx: +QP.get('tx'), ty: +QP.get('ty'), tz: +QP.get('tz') };
if (QP.get('cabs')) window.__CAB_FIT = { scale: +QP.get('cabs'), x: +(QP.get('cabx') || 0), y: +(QP.get('cabyy') || 1.176), z: +(QP.get('cabz') || 7.10), ry: +(QP.get('cabry') || Math.PI) };

function updateCamera(dt) {
  if (!truck) return;
  lateralAccel(dt, truck);          // a_lat, once per frame, shared by both views
  if (camMode === 'cockpit' && started) {
    truck.eye.getWorldPosition(tmpA);
    truck.eyeTarget.getWorldPosition(tmpB);
    camera.position.copy(tmpA);
    (truck.eyeRig || truck.cabPivot).getWorldQuaternion(tmpQ);   // the damped eye, not the cab
    camera.up.set(0, 1, 0).applyQuaternion(tmpQ);
    camera.lookAt(tmpB);
    // lean and shake last, in camera-local space, after the transform exists
    applyLean(camera, dt, 'cockpit');
    applyShake(camera, dt, truck.speed, started);
    if (truck.scaniaBody) truck.scaniaBody.visible = false;
    // 62 degrees HORIZONTAL; at this viewport's 2.16 aspect that is 31 degrees vertical
    // Snap, do not lerp. The lerp left the cockpit lens at 48.6 deg vertical in a captured
    // frame while the eye geometry assumed 30.85, which shrank the wheel and the dials by
    // 1.57x and is what made the framing look wrong when the eye was in fact correct.
    const fovC = (typeof window !== 'undefined' && window.__CAB_FOV) || 31;
    if (Math.abs(camera.fov - fovC) > 0.01) {
      camera.fov = fovC;
      camera.updateProjectionMatrix();
    }
    if (!window.__DH_WHEELDIAG && truck.cabKit && truck.cabKit.wheelNode) {
      window.__DH_WHEELDIAG = 1;
      try {
        const wn = truck.cabKit.wheelNode;
        wn.updateWorldMatrix(true, true);
        const bb = new THREE.Box3().setFromObject(wn);
        const c = bb.getCenter(new THREE.Vector3());
        const sz = bb.getSize(new THREE.Vector3());
        let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, n = 0;
        const v = new THREE.Vector3();
        wn.traverse((o) => {
          if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
          const pos = o.geometry.attributes.position;
          for (let i = 0; i < pos.count; i++) {
            v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(camera);
            const px = (v.x * 0.5 + 0.5) * window.innerWidth;
            const py = (-v.y * 0.5 + 0.5) * window.innerHeight;
            if (px < minx) minx = px; if (px > maxx) maxx = px;
            if (py < miny) miny = py; if (py > maxy) maxy = py;
            n++;
          }
        });
        console.log('WHEELDIAG eye ' + truck.eye.getWorldPosition(new THREE.Vector3()).toArray().map((q) => q.toFixed(3)).join(',') +
          ' | wheel centre ' + c.toArray().map((q) => q.toFixed(3)).join(',') +
          ' | box ' + sz.toArray().map((q) => q.toFixed(3)).join(' x ') +
          ' | fov ' + camera.fov.toFixed(2) + ' aspect ' + camera.aspect.toFixed(4) +
          ' viewport ' + window.innerWidth + 'x' + window.innerHeight +
          ' | span px x ' + (maxx - minx).toFixed(1) + ' y ' + (maxy - miny).toFixed(1) +
          ' = ' + (100 * (maxx - minx) / window.innerWidth).toFixed(1) + ' percent of width over ' + n + ' verts' +
          ' | x ' + minx.toFixed(0) + '..' + maxx.toFixed(0) + ' y ' + miny.toFixed(0) + '..' + maxy.toFixed(0));
      } catch (e) { console.warn('WHEELDIAG failed: ' + e.message); }
    }
    sideGlassTint();
    // The pitch on the record, against the angle the spec implies rather than a pixel row: the
    // horizon at 43.8 percent of frame height with vertical fov 31 is 1.97 degrees down.
    if (!window.__PITCHLOGGED) {
      window.__PITCHLOGGED = 1;
      // camera.rotation is expressed in the camera's own frame (this rig looks along +z, so the
      // Euler reads about -178 degrees with roll -pi); the pitch that matters is the world
      // direction's y component, which is what QA measured on v112 and called -1.500.
      const dir = camera.getWorldDirection(new THREE.Vector3());
      const px = Math.asin(Math.max(-1, Math.min(1, dir.y))) * 180 / Math.PI;
      const want = -Math.atan((0.5 - 0.438) * 2 * Math.tan((camera.fov / 2) * Math.PI / 180)) * 180 / Math.PI;
      console.log('PITCH world dir y ' + dir.y.toFixed(4) + ' -> ' + px.toFixed(3) + ' deg | spec for horizon 43.8 percent at fov '
        + camera.fov.toFixed(2) + ' is ' + want.toFixed(3) + ' deg | delta ' + (px - want).toFixed(3) + ' deg'
        + ' | aspect ' + camera.aspect.toFixed(4) + ' viewport ' + window.innerWidth + 'x' + window.innerHeight);
    }
    return;
  }
  camera.up.set(0, 1, 0);
  if (truck.scaniaBody) truck.scaniaBody.visible = true;
  if (camMode === 'orbit') {
    tmpB.set(truck.renderPos.x, 2.3, truck.renderPos.z);
    const cp = Math.cos(orbPitch);
    tmpA.set(tmpB.x + Math.sin(orbYaw) * cp * orbDist,
             tmpB.y + Math.sin(orbPitch) * orbDist,
             tmpB.z + Math.cos(orbYaw) * cp * orbDist);
    tmpA.y = Math.max(tmpA.y, 0.7);
    camPos.lerp(tmpA, 1 - Math.exp(-dt * 9));
    camLook.lerp(tmpB, 1 - Math.exp(-dt * 9));
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    if (Math.abs(camera.fov - 58) > 0.05) { camera.fov += (58 - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
    return;
  }
  if (!started) {
    orbit += dt * 0.09;
    const r = 34;
    tmpA.set(Math.sin(orbit) * r, 9.0 + Math.sin(orbit * 0.7) * 1.6, Math.cos(orbit) * r + 4);
    camPos.lerp(tmpA, 1 - Math.exp(-dt * 2.2));
    tmpB.set(0, 2.7, 2);
    camLook.lerp(tmpB, 1 - Math.exp(-dt * 3));
  } else {
    const speedN = Math.min(1, truck.speed / 25);
    const back = 20.0 + speedN * 2.6;
    const side = truck.steer * 2.6;
    tmpA.set(-Math.sin(truck.renderYaw) * back + Math.cos(truck.renderYaw) * side, 6.5 + speedN * 0.8,
             -Math.cos(truck.renderYaw) * back - Math.sin(truck.renderYaw) * side).add(truck.renderPos);
    tmpA.y = Math.max(tmpA.y, 1.6);
    camPos.lerp(tmpA, 1 - Math.exp(-dt * 6.0));
    tmpB.set(Math.sin(truck.renderYaw) * 20, 3.4, Math.cos(truck.renderYaw) * 20).add(truck.renderPos);
    camLook.lerp(tmpB, 1 - Math.exp(-dt * 6));
  }
  camera.position.copy(camPos);
  camera.lookAt(camLook);
  // CAMERA LEAN AND SPEED SHAKE, after the look-at is built so both are camera-local:
  // the old block here was Math.random jitter on WORLD axes before the transform, so at 90
  // degrees of heading its "vertical" shake was horizontal, and its amplitude changed with
  // frame rate. See src/camera-fx.js and camera-lean-shake-spec.md.
  // ORDER MATTERS AND THIS IS WHY: applyShake translates the camera, so it ACCUMULATES. It is
  // safe here only because camera.position.copy(camPos) above rebuilds the position every frame.
  // Move this block before that copy and the shake integrates into a drift - which is exactly what
  // the module test measured (4-5 cm of apparent shake instead of 3.1) the first time it ran
  // without resetting the camera between frames.
  if (started) { applyLean(camera, dt, 'chase'); applyShake(camera, dt, truck.speed, true); }
  const fov = 58 + Math.min(1, truck.speed / 25) * 7;
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov += (fov - camera.fov) * Math.min(1, dt * 2.5);
    camera.updateProjectionMatrix();
  }
}

// ---------------- loop ----------------
let last = performance.now();
let fpsEMA = 60;
const FIXED_DT = 1 / 60;
let simAcc = 0;
let dbgT = 0;
let shadowT = 0;
let scaleCheckT = 0;
let slowCount = 0;
const hud = { spd: $('spd'), rpmval: $('rpmval'), needleSpd: $('needleSpd'), needleRpm: $('needleRpm'),
  track: $('track').querySelector('i'), lbl: $('tracklbl') };

// dial tick marks, 135deg to 405deg
(() => {
  const NS = 'http://www.w3.org/2000/svg';
  for (const [id, n] of [['ticksL', 12], ['ticksR', 12]]) {
    const g = $(id);
    for (let i = 0; i <= n; i++) {
      const a = Math.PI * 0.75 + (i / n) * Math.PI * 1.5;
      const maj = i % 2 === 0;
      const r1 = maj ? 27 : 30, r2 = 35;
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', 50 + Math.cos(a) * r1);
      l.setAttribute('y1', 50 + Math.sin(a) * r1);
      l.setAttribute('x2', 50 + Math.cos(a) * r2);
      l.setAttribute('y2', 50 + Math.sin(a) * r2);
      if (maj) l.setAttribute('class', 'maj');
      g.appendChild(l);
    }
  }
})();

// the coupling control: the only touch route to drop or collect the trailer
const hitchBtn = document.getElementById('hitch');
const hitchState = document.getElementById('hitchState');
if (hitchBtn) {
  const toggle = () => {
    if (!truck || !started) return;
    truck.hitchRefuse = null;
    const ok = truck.setCoupled(!truck.coupled);
    if (!ok && truck.hitchRefuse) {
      const n = document.getElementById('gearnote');
      if (n) {
        n.textContent = truck.hitchRefuse === 'fast' ? 'STOP TO HOOK (< 5 KM/H)' : 'TOO FAR (> 10 M)';
        n.hidden = false; clearTimeout(n.__t); n.__t = setTimeout(() => { n.hidden = true; }, 1800);
      }
    }
    // the button is written on the HUD tick, so without this it keeps showing the state from
    // before the press for up to a second - a button that lies about the thing it just did
    hitchLabel();
  };
  hitchBtn.addEventListener('click', (e) => { e.preventDefault(); toggle(); });
  hitchBtn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
}
function hitchLabel() {
  if (!hitchBtn || !hitchState) return;
  const on = truck ? truck.coupled : true;
  let text = 'ON', near = false;
  if (!on) {
    // the fifth wheel's offset, from the truck, not a number typed here: this said 2.20 while
    // HITCH_BACK is -0.444, so the hook range was being measured 2.64 m behind the real kingpin
    const hb = (typeof truck.hitchBack === 'number') ? truck.hitchBack : 0;
    const kx = truck.pos.x - Math.sin(truck.yaw) * hb;
    const kz = truck.pos.z - Math.cos(truck.yaw) * hb;
    const p = truck.parkedTrailer;
    const px = p ? p.elements[12] : kx, pz = p ? p.elements[14] : kz;
    const gap = Math.hypot(kx - px, kz - pz);
    // distance alone decides whether it offers HOOK; the speed refusal happens on the press
    // and says why, so a player who drops at speed is not locked out with no explanation
    near = gap <= 10;
    text = near ? 'HOOK' : Math.round(gap) + 'M';
  }
  hitchState.textContent = text;
  hitchBtn.classList.toggle('on', on);
  hitchBtn.classList.toggle('near', near);
}

document.querySelectorAll('#gearsel button').forEach((b) => {
  b.addEventListener('click', () => {
    input.dir = Number(b.dataset.dir);
    document.querySelectorAll('#gearsel button').forEach((o) => o.classList.toggle('on', o === b));
  });
});
let hudT = 0;
// the D button doubles as the live gear readout: D3, D12, and C1/C2 only in a crawler
const gearDBtn = document.querySelector('#gearsel button[data-dir="1"]');
hud.gearD = gearDBtn;

// ---- frame pacing instrumentation -------------------------------------------
// p50/p95/p99 and the share of frames over 33 ms (below 30 fps). The counter on
// screen is the only instrument that reflects the real device, so this reports
// from the same loop the picture is drawn in.
const ftBuf = new Float32Array(600);
let ftIdx = 0;
let ftStats = { p50: 0, p95: 0, p99: 0, long: 0, n: 0 };
function framePercentiles(buf) {
  const n = Math.min(ftIdx, buf.length);
  if (n < 10) return { p50: 0, p95: 0, p99: 0, long: 0, n };
  const a = Array.prototype.slice.call(buf, 0, n).sort((x, y) => x - y);
  const at = (q) => a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))];
  let long = 0;
  for (let i = 0; i < a.length; i++) if (a[i] > 33.4) long++;
  return { p50: +at(0.5).toFixed(1), p95: +at(0.95).toFixed(1), p99: +at(0.99).toFixed(1),
           long: Math.round(100 * long / a.length), n };
}

window.__LOOP = { frames: 0, playing: 0 };
function frame(now) {
  window.__LOOP.frames++;
  const raw = now - last;
  last = now;
  const dtRaw = Math.max(0.0005, raw / 1000);
  const dt = Math.min(0.05, dtRaw);
  fpsEMA += (1000 / raw - fpsEMA) * 0.08;
  // frame pacing: keep the last 600 frame times and report percentiles, because an
  // average hides the long frames a player actually feels
  ftBuf[ftIdx++ % ftBuf.length] = raw;
  if (ftIdx % 30 === 0) ftStats = framePercentiles(ftBuf);

  if (started && truck && !routeDone && !portraitPaused && !uiPaused()) {
    window.__LOOP.playing++;
    input.update(dtRaw, truck.speed);
    if (input.has('r')) doReset();
    // fixed timestep: a slow frame slows the picture, never the simulation
    // __MANUAL exists only so a capture harness can own the clock: it skips the loop's own
    // stepping and lets window.__step(n) advance the same truck.update with the same input.
    // It is inert when unset, so the build he runs is this build.
    if (!window.__MANUAL) {
      simAcc = Math.min(0.30, simAcc + dtRaw);
      let n = 0;
      // A COLLISION IS A SUB-STEP EVENT. collideTraffic() zeroes trafficImpact at the top of every
      // call, so a once-per-frame run.tick() saw only the last sub-step and a contact in any other
      // one was overwritten before it was read - which is why trafficCrashTotal accumulated 25.94
      // m/s inside the physics while the per-frame snapshot showed nothing, and why barrier
      // contacts were lost the same way. Sample per step.
      while (simAcc >= FIXED_DT && n < 15) {
        truck.update(FIXED_DT, input);
        if (window.__csvRow) window.__csvRow();
        simAcc -= FIXED_DT; n++; simSeconds += FIXED_DT;
        if (!window.__FROZEN) tickRun(FIXED_DT);   // a dead loop must not charge the player time
      }
      if (n >= 15) simAcc = 0;
      // draw between the last two steps: on a 90 or 120 Hz display most frames run no step at
      // all, and without this they would show the truck exactly where it already was
      truck.applyVisuals(simAcc / FIXED_DT, input);
      // telemetry: how many physics steps each frame actually advanced. A fixed-step loop
      // with no render interpolation shows up here as frames of 0 and 2 steps among frames
      // of 1, and that alternation is what reads as the vehicle juddering at a steady cruise.
      window.__STEPS = window.__STEPS || [];
      window.__STEPS.push(n);
      if (window.__STEPS.length > 4000) window.__STEPS.shift();
    }
    audio.update(truck.rpm, input.throttle * truck.shiftLoad, truck.speed, undefined, input.brake, truck.wheelSlip);
    updateImpacts();
    world.update(truck.pos, camera.position);
    // the cabin's fill follows the sun's own elevation, so dusk and night come for free when
    // the world lane's time of day starts moving it
    truck.setDaylight();
  } else if (truck && !routeDone && !portraitPaused && !uiPaused()) {
    truck.update(dt, { throttle: 0, brake: 0, steer: 0 });
  }
  shadowT += dtRaw;
  if (shadowT >= 0.066) { shadowT = 0; renderer.shadowMap.needsUpdate = true; }
  if (!window.__FREEZE) updateCamera(dt);

  // adaptive resolution
  scaleCheckT += dt;
  if (scaleCheckT > 0.8 && started) {
    scaleCheckT = 0;
    if (fpsEMA < 27 && renderScale > 0.5) { renderScale = Math.max(0.5, renderScale - 0.06); applySize(); slowCount = 0; }
    else if (fpsEMA > 42) { slowCount++; if (slowCount >= 2 && renderScale < 1.0) { renderScale = Math.min(1.0, renderScale + 0.04); applySize(); slowCount = 0; } }
    else slowCount = 0;
    // THE LADDER HAS TO MOVE THE MIRRORS TOO. Four render-target views are the largest per-frame
    // cost in the build, and a ladder that drops the scene to half resolution while four mirrors
    // keep refreshing every third frame has not understood its own cost. Refresh interval is the
    // lever mirrors.js already exposes; resolution scaling needs the cockpit lane's ruling.
    const wantEvery = renderScale >= 0.9 ? 3 : renderScale >= 0.7 ? 5 : renderScale >= 0.55 ? 8 : 12;
    if (wantEvery !== mirrorEvery && truck && truck.mirrors && truck.mirrors.setEvery) {
      mirrorEvery = wantEvery;
      try { truck.mirrors.setEvery(wantEvery); } catch (e) { console.warn('mirror every failed: ' + (e && e.message)); }
    }
  }

  renderer.render(scene, camera);

  if (DEBUG && started && truck) {
    dbgT += dtRaw;
    if (dbgT >= 1) {
      dbgT = 0;
      const hinge = (truck.hinge || 0) * 57.3;
      console.log('[dbg] spd ' + (truck.speed * 3.6).toFixed(1) + ' km/h | rpm ' + Math.round(truck.rpm) +
        ' | gear ' + gearLabel(truck.gear, input.dir) +
        ' | steer in ' + (input.steer || 0).toFixed(3) + ' | wheel ' + (truck.steer * 57.3).toFixed(1) + ' deg of ' +
        ((truck.steerLock || 0) * 57.3).toFixed(1) + ' | yaw ' + (truck.yaw * 57.3).toFixed(1) + ' deg | hinge ' + hinge.toFixed(1) + ' deg');
    }
  }
  hudT += dt;
  if (hudT > 0.1 && truck) {
    hudT = 0;
    const kmh = Math.abs(truck.speed) * 3.6;
    hud.spd.textContent = Math.round(kmh);
    hud.rpmval.textContent = Math.round(truck.rpm / 100);   // the face reads 0-25, not 0-2500
    hud.needleSpd.style.transform = 'rotate(' + (140.7 + (kmh / 120) * 221.6) + 'deg)';
    hud.needleRpm.style.transform = 'rotate(' + (138.7 + (Math.min(truck.rpm, 2500) / 2500) * 225) + 'deg)';
    // The strip shows the direction the driveline is actually in, not the one that was asked
    // for. It used to show the request, so selecting R at 15 km/h - which is refused - put a red
    // R on the HUD while the truck kept driving forward under throttle. The gate was working;
    // the display was lying about it.
    const engagedDir = (truck.dl && typeof truck.dl.dir === 'number') ? truck.dl.dir : input.dir;
    if (hud.gearD) hud.gearD.textContent = gearLabel(truck.gear, engagedDir);
    // the strip polls the lever button every 120 ms, so a gear change could show D5 on the
    // lever and D3 in the strip for one tick. Write both here, in the same frame.
    const gearNote = document.getElementById('gearnote');
    if (gearNote) {
      const refused = truck.dl && truck.dl.refuse === 'reverse';
      if (refused) {
        // held, not toasted: while the request is refused the note stays up and the refusal
        // stands, so a driver holding R at 15 km/h is told why instead of watching the truck
        // pull away from the trailer he is trying to reach.
        gearNote.hidden = false;
        clearTimeout(gearNote.__t); gearNote.__t = null;
        gearNote.textContent = 'STOP TO REVERSE (< 5 KM/H)';
      } else if (gearNote.__t !== null || !gearNote.hidden) {
        gearNote.__t = setTimeout(() => { gearNote.hidden = true; if (truck.dl) truck.dl.refuse = null; }, 1600);
      }
    }
    const stripGear = document.getElementById('dhStripGear');
    if (stripGear && hud.gearD) stripGear.textContent = hud.gearD.textContent;
    hitchLabel();
    // tickRun() is called per fixed step inside the while loop above, not once here: a collision
    // is a sub-step event and collideTraffic() zeroes its impact at the top of every call.
    const d = Math.min(ROAD_LEN, Math.round(truck.distance));
    hud.track.style.width = (d / ROAD_LEN) * 100 + '%';
    hud.lbl.textContent = d + ' / ' + ROAD_LEN + ' M';
    if (kmh > topKmh) topKmh = kmh;
    // THE FINISH MUST NOT DEPEND ON STILL BEING ON THE CENTRELINE. Measured: QA reached the
    // last metre of road at 1,924 m of a 2,003 m route with the minimap reading 2003/2003, and
    // the finish never fired because `distance` is the along-path projection and it saturates
    // the moment the truck leaves the centreline. The road module is 2,000 m and the route runs
    // out before the job does, so the rig ends in sand one metre short of a finish line it has
    // already passed. A player who has driven the route has finished it.
    if (!routeDone && (truck.distance >= ROAD_LEN - 1 || (truck.odometer || 0) >= ROAD_LEN)) finishRoute();
    const fe = $('fps'), se = $('scale'), te = $('ftime');
    if (fe && fe.querySelector('b')) fe.querySelector('b').textContent = Math.round(fpsEMA);
    if (se) se.textContent = renderScale.toFixed(2) + 'x' + (renderScale <= 0.5 && qCap > 1 ? ' (floor)' : '');
    if (te) te.textContent = ftStats.n ? ('p95 ' + ftStats.p95 + ' ms  p99 ' + ftStats.p99 + '  >33ms ' + ftStats.long + '%') : 'p95 --';
  }
  // QA hook. pos() reads the PHYSICS state, not the scene graph: truck.pos / distance / yaw are
  // what the integrator advances and what the barrier and traffic resolvers act on, so a
  // displacement measured through it cannot be a rendering lag. speed is km/h; speedMs is the
  // raw value. spawnAt() places the truck on the route by arc length using the same pathPlace
  // the world builds the road from, and zeroes speed, steer and trailer angle so a spawned
  // frame is not a jackknifed one. complete() runs the real finish path, not a flag.
  window.__DH_QA = {
    pos() {
      if (!truck) return null;
      return {
        x: +truck.pos.x.toFixed(4),
        z: +truck.pos.z.toFixed(4),
        along: +(truck.distance || 0).toFixed(3),
        speed: +((truck.speed || 0) * 3.6).toFixed(3),
        speedMs: +(truck.speed || 0).toFixed(4),
        yaw: +truck.yaw.toFixed(6),
      };
    },
    spawnAt(metres) {
      if (!truck || !window.__path || typeof window.__path.pathPlace !== 'function') return false;
      const m = Math.max(0, Math.min(ROAD_LEN, Number(metres) || 0));
      const p = window.__path.pathPlace(m, 0);
      truck.pos.x = p.x; truck.pos.z = p.z;
      truck.yaw = p.yaw; truck.trailerYaw = p.yaw; truck.trailerYawRate = 0;
      truck.speed = 0; truck.steer = 0; truck.roll = 0; truck.pitch = 0;
      truck.distance = m; truck.roadZ = m;
      simAcc = 0;
      return true;
    },
    // deterministic drive: pass null to hand control back to the keys
    recover() { return doRecover(); },
    drive(t, b, s) {
      if (!input || !input.setDrive) return false;
      return input.setDrive((t === null || t === undefined) ? null : { throttle: +t, brake: +(b || 0), steer: +(s || 0) });
    },
    complete() {
      if (!truck || routeDone) return false;
      finishRoute();
      return true;
    },
  };
  window.__STATS = {
    // `speed` IS METRES PER SECOND. The HUD shows km/h, and a tester measured 39 on screen against
    // 11.2 here and read it as a 3.5x bug - it is 40.3 km/h, the same number in another unit.
    // `speedKmh` is published beside it so nobody has to work out which one they are looking at.
    fps: Math.round(fpsEMA), renderScale, qCap, speed: truck ? truck.speed : 0,
    speedKmh: truck ? Math.round(Math.abs(truck.speed) * 3.6) : 0,
    distance: truck ? truck.distance : 0, roadZ: truck ? +(truck.roadZ || 0).toFixed(1) : 0, odometer: truck ? +(truck.odometer || 0).toFixed(1) : 0, gear: truck ? truck.gear : 0,
    camMode, calls: renderer.info.render.calls, tris: renderer.info.render.triangles, errors,
    x: truck ? +truck.pos.x.toFixed(3) : 0, yaw: truck ? +truck.yaw.toFixed(3) : 0, steer: truck ? +truck.steer.toFixed(3) : 0,
    ft: ftStats, ftIdx, railContact: truck ? !!truck.barrierContact : false, barrierHits: truck ? (truck.barrierHits || 0) : 0,
    // `truck.dbg` IS AN OBJECT, NOT A METHOD, and the driveline's own dbg() lives on truck.dl.
    // Publishing `truck.dbg()` threw "U.dbg is not a function" on every probe all afternoon, so
    // the clutch state was unreadable by anyone. Merge both into one snapshot.
    dbg: () => (truck ? Object.assign({}, truck.dbg || {}, (truck.dl && truck.dl.dbg) ? truck.dl.dbg() : {}) : null),
    thr: input.throttle, brk: input.brake,
    // grip and gearbox state: without these there is no way to see wheelspin or a held gear
    // from outside, which is exactly how a slip figure that never fires went unnoticed
    wheelSlip: truck ? +(truck.wheelSlip || 0).toFixed(4) : 0,
    tractionMax: truck ? Math.round(truck.tractionMax || 0) : 0,
    mu: truck ? truck.mu : 0,
    driveSpin: truck ? +truck.driveSpin.toFixed(2) : 0,
    gearName: truck ? (truck.gearName || '') : '',
    startGear: truck && truck.dl ? truck.dl.startGear : 0,
    shifts: truck && truck.dl ? truck.dl.shifts : 0,
    lastShift: truck && truck.dl ? truck.dl.lastShift : null,
    slipping: truck && truck.dl ? !!truck.dl.slipping : false,
    launching: truck && truck.dl ? !!truck.dl.launching : false,
    wheelSlipRaw: truck && truck.dl ? Math.round(truck.dl.wheelForceRaw || 0) : 0,
    // steer is the road-wheel angle in radians (above). This is the -1..1 wheel input that
    // produced it. They were both called `steer` in this object, so the input silently won
    // and the road-wheel value was dead - a harness reading `steer` as radians got a number
    // larger than the lock, which is impossible and cost a test cycle.
    steerIn: input.steer,
    wheelDeg: input.wheelAngle ? +(input.wheelAngle * 57.2958).toFixed(1) : 0,
    roadDeg: truck ? +(truck.steer * 57.2958).toFixed(2) : 0, slowManoeuvre: (truck ? truck.speed : 0) < 4.17, ctrlMode: input.ctrl ? input.ctrl.mode : 'wheel', steerAngle: truck ? +truck.steer.toFixed(4) : 0, steerLockDeg: truck && truck.steerLock ? +(truck.steerLock * 57.3).toFixed(1) : 0, keys: [...input.keys], pad: { ...input.pad }, started,
    tapsReceived, boot: window.__BOOT.stage, truckReady: !!truck,
    dzPx: input.dzPx, dzRad: input.dzRad, rateRad: input.rateRad, lockRad: input.lockRad,
  };
}
// ---- CSV telemetry (?csv=1) ------------------------------------------------
// One row per simulation step, 18 columns, so a test can take the drive away and analyse it
// instead of reading numbers off a screenshot. Inert unless the flag is on.
//   window.__CSV.dump()   -> the CSV text, header included
//   window.__CSV.stop()   -> stop recording, return the row count
if (QP.get('csv')) {
  const COLS = ['mode', 't', 'sim_t', 'speed_kmh', 'rpm', 'gear', 'throttle', 'brake', 'steer_in', 'road_deg',
    'steer_lock_deg', 'yaw_deg', 'trailer_yaw_deg', 'hinge_deg', 'x', 'z', 'roadZ',
    'odometer', 'mu', 'offroad'];
  const rows = [];
  const t0 = performance.now();
  let on = true;
  const f = (v, n) => (typeof v === 'number' && isFinite(v) ? v.toFixed(n) : '');
  window.__CSV = {
    columns: COLS,
    get rows() { return rows.length; },
    stop() { on = false; return rows.length; },
    dump() {
      const head = COLS.join(',');
      const body = rows.map((r) => COLS.map((c) => r[c]).join(',')).join('\n');
      return head + '\n' + body + '\n';
    },
  };
  window.__csvRow = () => {
    if (!on || !truck) return;
    const h = truck.hinge || 0;
    rows.push({
      mode: loadMode,
      t: f((performance.now() - t0) / 1000, 3),
      // the physics clock: `t` runs ahead of the simulation when a frame needs more than
      // fifteen steps, because the leftover accumulator is dropped
      sim_t: f(rows.length * FIXED_DT, 3),
      speed_kmh: f(truck.speed * 3.6, 2),
      rpm: f(truck.rpm, 0),
      gear: String(truck.gear),
      throttle: f(input.throttle, 3),
      brake: f(input.brake, 3),
      steer_in: f(input.steer, 3),
      road_deg: f(truck.steer * 57.2958, 2),
      steer_lock_deg: f((truck.steerLock || 0) * 57.2958, 2),
      yaw_deg: f(truck.yaw * 57.2958, 2),
      trailer_yaw_deg: f((truck.trailerYaw || 0) * 57.2958, 2),
      hinge_deg: f(h * 57.2958, 2),
      x: f(truck.pos.x, 3),
      z: f(truck.pos.z, 3),
      roadZ: f(truck.roadZ, 2),
      odometer: f(truck.odometer, 2),
      mu: f(truck.mu, 2),
      offroad: truck.offroad ? '1' : '0',
    });
  };
}

// visible without opening settings: he has to be able to say what he is running
try {
  const tag = document.createElement('div');
  tag.id = 'stampTag';
  tag.className = 'mono';
  tag.textContent = (typeof BUILD_STAMP !== 'undefined' ? BUILD_STAMP : '').slice(11, 19) + 'Z';
  tag.style.cssText = 'position:fixed;left:calc(10px + env(safe-area-inset-left));bottom:calc(6px + env(safe-area-inset-bottom));font-size:9px;letter-spacing:.08em;opacity:.42;color:#fff;pointer-events:none;z-index:6;text-shadow:0 1px 2px rgba(0,0,0,.9)';
  document.body.appendChild(tag);
} catch (_) {}
// ask the browser to re-check the worker on every load instead of waiting a day
try { navigator.serviceWorker?.getRegistration().then((r) => r && r.update()); } catch (_) {}
// the build stamp goes into the settings panel so he can always say what he is running
{
  const el = $('ver');
  if (el) {
    el.textContent = 'build ' + BUILD_STAMP;
    el.style.fontSize = '12px';
    el.style.letterSpacing = '0';
    el.style.opacity = '0.95';
  }
}
renderer.setAnimationLoop(frame);
window.__FX = fxState;
window.__scene = scene; window.__camera = camera; window.__THREE = THREE; window.__renderer = renderer; window.__world = world;
window.__path = { pathPlace: (along, lateral) => world.pathPlace(along, lateral),
  // the inverse, published so the progress metric can be checked at a known arc and a known
  // lateral offset instead of inferred from a driving run
  nearest: (x, z) => pathNearest(x, z) };   // HUD map contract: {x, z, yaw}, lateral positive = driver's left
// capture harness hook: n fixed steps of the same update the loop runs, on the same input
window.__step = (n) => { if (truck) for (let i = 0; i < (n || 1); i++) truck.update(FIXED_DT, input); };

window.__setCam = (px, py, pz, lx, ly, lz) => {
  window.__FREEZE = true;
  camera.position.set(px, py, pz);
  camera.up.set(0, 1, 0);
  camera.lookAt(lx, ly, lz);
};
window.__release = () => { window.__FREEZE = false; };

// ---------------- start ----------------
document.querySelectorAll('#loadMode button').forEach((b) => b.addEventListener('click', () => {
  // A dropped trailer stays dropped: this row used to re-couple silently, which is a second
  // recovery path nobody wrote down and it undid a deliberate drop.
  if (truck && truck.coupled === false) {
    const gn = document.getElementById('gearnote');
    if (gn) { gn.hidden = false; gn.textContent = 'COUPLE THE TRAILER FIRST'; clearTimeout(gn.__t); gn.__t = setTimeout(() => { gn.hidden = true; gn.__t = null; }, 2000); }
    return;
  }
  loadMode = b.dataset.load === 'bobtail' ? 'bobtail' : 'loaded';
  document.querySelectorAll('#loadMode button').forEach((x) => x.classList.toggle('on', x === b));
  if (truck) {
    truck.mass = loadMode === 'bobtail' ? MASS_BOBTAIL : MASS_LOADED;
    if (truck.dl) truck.dl.mass = truck.mass;
    truck.reset();                       // recomputes the traction limit for the new mass
    routeT0 = performance.now(); window.__routeT0 = routeT0; topKmh = 0; routeDone = false; simSeconds = 0;
    if (truck && truck.cab && truck.cab.cluster) truck.cab.cluster.visible = true;
  document.body.classList.remove('route-done');
    const dn = $('done'); if (dn) dn.classList.remove('on');
  }
  window.__LOAD_MODE = loadMode;
}));
window.__LOAD_MODE = loadMode;
$('doneAgain')?.addEventListener('click', () => { driveAgain(); });
// The inline script in index.html can reach this before the truck exists. Starting then sets
// `started` with no truck, and the ready handler's startGame() returns early - the cab never
// dresses. So the exported entry point refuses until the game is actually ready.
window.__startGame = function () { if (window.__READY && truck) startGame(); };
$('go').addEventListener('click', () => {
  window.__earlyTap = false;
  if (!window.__READY || !truck) {
    // the tap is real and the player is waiting: hold it and say so
    pendingStart = true;
    const st = $('start');
    if (st) st.classList.add('waiting');
    const lb = $('loading'); if (lb) lb.classList.remove('hide');
    return;
  }
  startGame();
});
// The end of the road used to be a dead end: the bar reached the last metre and nothing
// happened, so the only way on was to reload the page. Now it stops the rig, shows what the
// run was, and offers the only thing that makes sense - drive it again.
function finishRoute() {
  routeDone = true;
  window.__ROUTE_DONE = true;
  // THE RUN IS OVER, SO THE RULE ALLOWS IT NOW. If this device is holding an old cache, this is
  // the first instant a reload costs the player nothing - they are back at the menu with the
  // result in front of them, and the next thing they do is start again.
  if (window.__dhCheckBuild) { try { window.__dhCheckBuild('run end'); } catch (_) {} }
  const secs = Math.max(1, simSeconds);   // simulated seconds, not wall
  const km = (truck.odometer || 0) / 1000;
  const avg = (truck.odometer || 0) / secs * 3.6;
  // floor, not round: the card's formatter floors, and rounding here made the same 1.82 s
  // read 0:02 on the panel and 0:01 on the card - the disagreement this change exists to end
  const mm = Math.floor(secs / 60), ss = Math.floor(secs % 60);
  const fmt = (v) => (Math.round(v * 10) / 10).toFixed(1);
  const el = $('doneStats');
  // #doneStats lived inside #done, and #done was deleted. Gating the whole end-of-run path on
  // that element meant a missing node silently skipped currentRun.finish(), the report and the
  // end screen, while everything after the block still ran: the body got route-done, the HUD
  // hid, and the player was left on a blank screen after two kilometres. The stats box is
  // optional now; the run finishing is not.
  const statsHtml = '<b>' + fmt(km) + '</b> km driven &middot; <b>' + mm + ':' + (ss < 10 ? '0' + ss : ss) + '</b> on the road<br>' +
    'average <b>' + fmt(avg) + ' km/h</b> &middot; top <b>' + Math.round(topKmh) + ' km/h</b>';
  if (el) el.innerHTML = statsHtml;
  if (currentRun) {
    try {
      currentRun.finish({ t: simSeconds, odometer: truck ? (truck.odometer || 0) : 0, litresUsed: truck ? (truck.litresUsed || 0) : 0 });
      if (el) el.innerHTML += '<br>' + currentRun.reportLines().join('<br>');
      // THE GOOD END SCREEN, with the fault log he was promised. #done stays as the fallback
      // until this has rendered correctly in a real run: two end screens is a defect, but a
      // missing one is worse. The HUD also binds showEnd itself; the event is the seam.
      try {
        const rep = currentRun && currentRun.report;
        if (rep) {
          // CALL IT, DO NOT ONLY ANNOUNCE IT. Measured on the built page with a genuine report
          // from run.finish(): the 'dh:run-end' event alone opened nothing - the page stayed on
          // the HUD with no CONDITION/PAYOUT/FAULTS block and no page error. showEnd is the
          // documented seam, so it is called directly, and the event is kept for anything else
          // that wants to listen.
          if (window.DesertHud && window.DesertHud.showEnd) window.DesertHud.showEnd(rep);
          else document.dispatchEvent(new CustomEvent('dh:run-end', { detail: rep }));
          document.dispatchEvent(new CustomEvent('dh:run-end', { detail: rep }));
        }
      } catch (e) {
        // a swallowed exception here is what turned a one-line bug into a blank screen
        console.error('end screen failed: ' + (e && e.message));
        document.body.dataset.endError = 'screen: ' + (e && e.message);
        document.dispatchEvent(new CustomEvent('dh:end-error', { detail: String(e && e.message) }));
      }
    } catch (e) {
      console.error('run finish failed: ' + (e && e.message));
      document.body.dataset.endError = 'finish: ' + (e && e.message);
      document.dispatchEvent(new CustomEvent('dh:end-error', { detail: String(e && e.message) }));
    }
  }
  // the cockpit cluster is drawn in the 3D scene, so CSS cannot hide it: the panel is
  // translucent and the dials read straight through it. Hide the group itself.
  if (truck && truck.cab && truck.cab.cluster) truck.cab.cluster.visible = false;
  document.body.classList.add('route-done');
  const dn = $('done');
  if (dn) dn.classList.add('on');
}

function driveAgain() {
  routeDone = false;
  window.__ROUTE_DONE = false;
  if (truck) {
    truck.reset();
    camPos.set(-Math.sin(truck.yaw) * 26 + truck.pos.x, 13.5, -Math.cos(truck.yaw) * 26 + truck.pos.z);
    camLook.set(Math.sin(truck.yaw) * 14 + truck.pos.x, 5.6, Math.cos(truck.yaw) * 14 + truck.pos.z);
  }
  routeT0 = performance.now(); topKmh = 0; simSeconds = 0; window.__routeT0 = routeT0;
  document.body.classList.remove('route-done');
  const dn = $('done');
  if (dn) dn.classList.remove('on');
}
window.__driveAgain = driveAgain;

function startGame() {
  fxReset();   // a run starts from rest: no lean or shake time carried over from the last one
  if (started) return;                       // the page-level tap and the button both land
  started = true;
  // A start that throws halfway is the worst state in the game: the start screen is gone, the
  // HUD never came up, and the truck idles with nothing on screen - which reads as a slow load
  // rather than a failure. Catch it, say so on the page, and put the start screen back so the
  // player can try again instead of waiting for something that will never come.
  try {
    startGameBody();
  } catch (e) {
    started = false;
    window.__BOOT.startErr = String((e && e.message) || e);
    console.error('START failed: ' + window.__BOOT.startErr);
    const st = $('start'); if (st) st.classList.add('on');
    const hd = $('hud'); if (hd) hd.classList.remove('on');
  }
}

// EVERY RUN STARTS THROUGH THIS, first or fifth. The second job used to go straight to
// startRun() because `started` was already true, which skipped all of the screen work below -
// so body kept `route-done` from the end screen and the HUD stayed hidden (measured: #dhStrip,
// #dhMission and #dhGauge all display:none on run two at 667, 740 and 844, while the truck drove
// normally). The clocks and the distance are the run's own baselines now, so this resets the
// screen and the session clock and nothing else.
function beginRunScreen() {
  applyCabVisibility();          // the same rule at the start of every run, not just at load
  if (truck) {
    // the rig is 13.7 m of trailer: at 22 m back and 6.6 m up the chase camera sat just
    // behind the tail and the player saw a box, not a truck. Pull back and up so the
    // tractor, the coupling and the trailer's shoulder are all in frame.
    camPos.set(-Math.sin(truck.yaw) * 26 + truck.pos.x, 13.5, -Math.cos(truck.yaw) * 26 + truck.pos.z);
    camLook.set(Math.sin(truck.yaw) * 14 + truck.pos.x, 5.6, Math.cos(truck.yaw) * 14 + truck.pos.z);
  }
  $('start').classList.remove('on');
  routeDone = false; routeT0 = performance.now(); topKmh = 0; simSeconds = 0;
  // THE TRUCK'S RUN-RELATIVE NUMBERS START AT ZERO, like they do on the first run. The route
  // finishes on `truck.distance >= ROAD_LEN - 1 || truck.odometer >= ROAD_LEN`, and both carry
  // over from the last job - so a second job could finish itself on its first frame, which is
  // what set route-done (and hid the HUD) the moment TAKE JOB was pressed.
  if (truck) { truck.distance = 0; truck.odometer = 0; }
  window.__routeT0 = routeT0;   // the one clock the card and the panel both read
  document.body.classList.remove('route-done');
  document.body.classList.remove('dh-jobs-open');
  const dn = $('done'); if (dn) dn.classList.remove('on');
  $('hud').classList.add('on');
  $('ctl').classList.add('on');
  $('mute').classList.add('on');
  $('settingsBtn').classList.add('on');
  try { if (window.DesertHud && window.DesertHud.hideEnd) window.DesertHud.hideEnd(); } catch (_) {}
}

function startGameBody() {
  beginRunScreen();
  startRun();
  audio.start();
  checkOrientation();
  // a refused fullscreen request rejects the promise; a try/catch only catches a synchronous
  // throw, so the rejection escaped to the unhandled-rejection handler and landed in
  // __STATS.errors as "TypeError: Permissions check failed" on every platform that says no.
  try { const fp = document.documentElement.requestFullscreen?.(); if (fp && fp.catch) fp.catch(() => {}); } catch (_) {}
  try { screen.orientation?.lock?.('landscape').catch(() => {}); } catch (_) {}
}

// The fullscreen button is wired in assets/ui/hud.js, which owns the HUD controls and already
// catches the promise. Nothing here may bind it again: two handlers toggle it on and off.


const panel = $('panel');
const settingsBtn = $('settingsBtn');
settingsBtn.addEventListener('click', () => panel.classList.toggle('on'));
try {
  const srow = $('soundRow'); const mbtn = $('mute');
  const sync = () => { if (srow && mbtn) { const off = mbtn.textContent === '\u00d7'; srow.textContent = off ? 'Off' : 'On'; srow.classList.toggle('on', !off); } };
  srow?.addEventListener('click', () => { mbtn?.click(); sync(); });
  mbtn?.addEventListener('click', () => setTimeout(sync, 0));
  sync();
} catch (_) {}
try {
  const qseg = $('qseg');
  qseg?.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    qseg.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
    qCap = Number(b.dataset.q) || 2;
    applySize();
  });
} catch (_) {}
// The HUD publishes the quality pick as `dh-quality` with the button's own value, on tap and
// again on load. The stored value is the source of truth: read it once at startup so the cap
// holds even if the HUD script loads late, and take the event as the notification.
try {
  const saved = Number(localStorage.getItem('dh.q'));
  if (saved === 2 || saved === 1.5 || saved === 1) { qCap = saved; applySize(); }
} catch (_) {}
document.addEventListener('dh-quality', (e) => {
  const q = Number(e.detail && e.detail.q);
  if (q === 2 || q === 1.5 || q === 1) { qCap = q; applySize(); }
});
// ---- steering: control mode and sensitivity (persisted in localStorage) ----
{
  const seg = $('ctrlMode');
  const mark = (mode) => seg && seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
  const note = $('tiltNote');
  const cur = (input.ctrl && input.ctrl.mode) || 'wheel';
  mark(cur);
  document.body.classList.toggle('ctrl-buttons', cur === 'buttons');
  if (note) note.style.display = cur === 'tilt' ? 'block' : 'none';
  if (seg) seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const mode = b.dataset.mode;
    const applied = input.setCtrl({ mode });
    // mark what is actually in force, not what was tapped: tilt is refused, so the panel must
    // keep showing Wheel rather than claiming a mode that is not running
    const real = (applied && applied.mode) || 'wheel';
    mark(real);
    document.body.classList.toggle('ctrl-buttons', real === 'buttons');
    if (note) {
      note.style.display = mode === 'tilt' ? 'block' : 'none';
      if (mode === 'tilt') note.textContent = 'Tilt: not available yet on this build - steering stays on the wheel.';
    }
  });
  const sl = $('ctrlSens');
  if (sl) {
    sl.value = String(Math.round(((input.ctrl && input.ctrl.sens) || 1) * 100));
    // the engine part: 'heavy' is fitted, 'stock' is the truck every accepted number was
    // measured on, and it has to be one press away or "he can go back" is not true
    document.querySelectorAll('#engseg button').forEach((b) => {
      b.addEventListener('click', () => {
        if (!truck) return;
        if (truck.setEngine(b.dataset.eng)) {
          audio.setEngineProfile(b.dataset.eng);   // the note changes with the engine, not only the torque curve
          document.querySelectorAll('#engseg button').forEach((o) => o.classList.toggle('on', o === b));
        }
      });
    });
    const sensVal = document.getElementById('ctrlSensVal');
    const showSens = () => { if (sensVal) sensVal.textContent = (Number(sl.value) / 100).toFixed(2); };
    showSens();
    sl.addEventListener('input', () => { input.setCtrl({ sens: Number(sl.value) / 100 }); showSens(); });
  }
}
// ---- the side glass tint ------------------------------------------------------------------
// The cab has no glass mesh (the interior keeps Object_17, Object_18, Object_6, the wheel, the
// column, two needles and the gauge faces), so the driver's side window is an open hole: the
// frame's top-left corner reads 181-186, the same as the sky at 183. His corner is 82 against a
// sky of 101 - a multiplier of 0.81. So the plane takes 19 percent off whatever is behind it,
// which is exposure-independent; the absolute difference is the daylight-versus-dusk gap and
// not something to correct in the glass.
// It is a quad on the camera at 3 m, so it always lands in the same place in frame, and the
// cab's own A-pillar and door sill sit in front of it at 0.8 m and clip its edges. That is what
// stops the tint ending as a straight line across open sky.
function sideGlassTint() {
  let q = camera.userData.glassTint;
  if (!q) {
    const mat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.19, depthWrite: false });
    q = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    q.name = 'sideGlassTint';
    q.renderOrder = 2;
    camera.add(q);
    if (!camera.parent) scene.add(camera);   // a camera's children only render inside the graph
    camera.userData.glassTint = q;
  }
  // the aperture on screen: left edge of frame to the A-pillar at x 228 of 844, top edge down
  // to the door sill at row 296 of 390
  const d = 3;
  const h = d * Math.tan((camera.fov * Math.PI / 180) / 2);
  const w = h * camera.aspect;
  const nx = (228 / 844) * 2 - 1;          // -0.460
  const ny = 1 - 2 * (296 / 390);          // -0.518
  const x1 = nx * w, y1 = ny * h;
  q.position.set((-w + x1) / 2, (h + y1) / 2, -d);
  q.scale.set(w + x1, h - y1, 1);
}

function setCam(mode) {
  camMode = mode;
  document.body.classList.toggle('cam-cockpit', mode === 'cockpit');
  applyCabVisibility();
  document.querySelectorAll('#panel [data-cam]').forEach((b) => b.classList.toggle('on', b.dataset.cam === mode));
  if (mode === 'chase') camera.up.set(0, 1, 0);
}
function applyCabVisibility() {
  // A screen-locked quad belongs to the cockpit camera and to nothing else. The tint is sized to
  // a box in the cockpit's own frame, so any other camera shows it as a floating grey rectangle
  // over the world (measured on v49 in chase: 195 x 300 px over the desert). The camera switch
  // owns its visibility here, so a camera added later cannot inherit the bug.
  if (camera.userData.glassTint) camera.userData.glassTint.visible = camMode === 'cockpit';
  if (!truck) return;
  const inside = camMode === 'cockpit';
  const full = !!(truck.cab && truck.cab.full);
  // LATENT TRAP, WRITTEN DOWN WHERE THE TOGGLE IS. There are TWO copies of the Scania in the
  // scene: __CAB_ROOT (the kit's Sketchfab_Scene, 46 meshes, the one this line hides in chase)
  // and the one under __TRUCK_ROOT's cabPivot that is actually drawn from outside - measured at
  // 3.11 x 3.98 x 6.38 m, centred 8.3 m forward of the truck origin at 2.0 m up, and confirmed
  // complete on the live build from two fixed angles (glazing, grille, headlights, both mirrors,
  // front wheel and arch, door seams, roof fairing). Nothing is missing in chase today. But if
  // cab.full ever goes true, BOTH copies are drawn at once: the hidden one is not removed, only
  // switched off by the line below. Do not set full without deciding what happens to this one.
  if (truck.cab) truck.cab.group.visible = full ? true : inside;
  // The trim we build - headliner, header band, A-pillars, rear posts - is interior geometry
  // placed in world metres around the driver's head. It is not part of the cab's exterior shell,
  // so from outside it sticks out of the silhouette as a black plate at the front of the cab
  // (measured on v49 in the side view). It belongs to the cockpit view only.
  if (truck.cab && truck.cab.trim) truck.cab.trim.visible = inside;
  // The old semi's bodywork used to be switched on here in every non-cockpit view, which
  // resurrected the blue tractor on top of the Scania the moment the camera changed. It is
  // now removed from the scene graph at load, so there is nothing to switch on. The only
  // body visibility decision left is the Scania's, and that lives in updateCamera().
}
document.querySelectorAll('#panel [data-cam]').forEach((b) => {
  b.addEventListener('click', () => setCam(b.dataset.cam));
});
// ONE RESET PATH. The hint said "R to reset" and R did not reset, because the key had its own
// three lines and the button had another three. Anything that wants to reset the truck calls
// this, so a hint and a button cannot drift apart again.
function doReset() {
  if (!truck) return;
  truck.reset();
  camPos.set(0, 6, -12);
  input.reset();
  // THE RUN IS PART OF WHAT A RESET MEANS. Reset used to move the truck to the route start and
  // leave the run's clock and distance where they were, so a lateness the player had just asked
  // to clear survived the reset. A fresh Run carries its own baselines, so its clock starts at
  // zero and its distance measures from the truck's odometer at that moment.
  if (currentRun && currentRun.state === 'running' && currentJob) {
    currentRun = new Run(currentJob).start({
      t: simSeconds, odometer: truck.odometer || 0, litresUsed: truck.litresUsed || 0,
    });
    if (window.DesertHud && window.DesertHud.setMission) window.DesertHud.setMission(currentRun.mission());
    if (window.__LOOP) { window.__LOOP.run = true; }
  }
}
$('resetBtn').addEventListener('click', doReset);
// RECOVER IN PLACE. Reset sends the truck to the route start and leaves the clock running, so a
// strand at 1,874 m costs the whole 1,868 m on a 4:08 deadline and the run is lost. This puts it
// back on the centreline AT ITS OWN ARC, so the penalty is the time spent stuck and nothing
// else. The clock is deliberately NOT touched: a recover that gives time back is one a player
// will farm.
function doRecover() {
  if (!truck || !window.__path || typeof window.__path.nearest !== 'function') return false;
  const n = window.__path.nearest(truck.pos.x, truck.pos.z);
  const p = window.__path.pathPlace(n.dist, 0);
  truck.pos.x = p.x; truck.pos.z = p.z;
  truck.yaw = p.yaw; truck.trailerYaw = p.yaw; truck.trailerYawRate = 0;
  truck.speed = 0; truck.steer = 0; truck.roll = 0; truck.pitch = 0;
  truck.distance = Math.max(truck.distance || 0, n.dist);
  if (truck.dl) { truck.dl.v = 0; }
  input.reset();
  return true;
}
const recBtn = $('recoverBtn');
if (recBtn) recBtn.addEventListener('click', doRecover);
window.addEventListener('keydown', (e) => {
  if (e.key.toLowerCase() === 'c') setCam(camMode === 'cockpit' ? 'chase' : 'cockpit');
  // H drops the trailer or picks it up: the only way to drive the tractor as a bobtail.
  // Dropping it leaves it where it came off; picking it up needs the tractor within 10 m
  // of the kingpin and under 2 m/s, so it cannot be collected from across the map.
  if (e.key.toLowerCase() === 'h' && truck && started) { truck.setCoupled(!truck.coupled); hitchLabel(); }
  // THE START SCREEN SAYS "R TO RESET" AND R DID NOTHING. The in-loop reset keyed off the input
  // map, which does not carry 'r', so a stuck player pressed the key the game told them to press
  // and the truck kept driving. R now runs the same path as the reset button, held input
  // included, so the two cannot drift apart.
  if (e.key.toLowerCase() === 'r' && truck && started) doReset();
  if (e.key.toLowerCase() === 't' && truck && started) doRecover();
});
{
  const cv = $('c');
  let drag = null;
  cv.addEventListener('pointerdown', (e) => {
    if (camMode !== 'orbit') return;
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
    cv.setPointerCapture?.(e.pointerId);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!drag || camMode !== 'orbit' || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    drag.x = e.clientX; drag.y = e.clientY;
    orbYaw -= dx * 0.008;
    orbPitch = Math.max(-0.10, Math.min(1.25, orbPitch + dy * 0.006));
  });
  const endDrag = (e) => { if (drag && e.pointerId === drag.id) drag = null; };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  cv.addEventListener('wheel', (e) => {
    if (camMode !== 'orbit') return;
    e.preventDefault();
    orbDist = Math.max(9, Math.min(42, orbDist + Math.sign(e.deltaY) * 1.6));
  }, { passive: false });
}

$('mute').addEventListener('click', () => {
  const m = audio.toggleMute();
  $('mute').textContent = m ? '×' : '♪';
  $('mute').style.opacity = m ? 0.4 : 1;
});

window.addEventListener('error', (e) => {
  errors.push(String(e.message));
  if (!started) fail('Something went wrong while loading:\n' + e.message);
});
window.addEventListener('unhandledrejection', (e) => {
  errors.push(String(e.reason));
});

// a boot that throws must land in fail(), not in a silent unhandled rejection
boot().catch((err) => { console.error(err); fail('Startup failed.\n' + (err && err.message ? err.message : err)); });
// The watchdog used to be one 20 s timer from script start, which is the wrong question: a
// cold load pulls 11.4 MB, and on a slow connection that is 45 s of perfectly healthy download.
// It fired mid-transfer, showed RETRY, and the player started again from zero - which is the
// hang he reported. It now asks "has anything moved recently", and only gives up after 20 s of
// NO progress. Every bump() and every model progress event counts as movement.
// TWO QUESTIONS, NOT ONE. A slow download and a hung one both look like "nothing has happened",
// so the guard now asks how long the whole boot has taken as well as how long since the last
// movement: a cold load on a phone is 11.4 MB and 45 s of healthy transfer was being called a
// stall at 21 s, with the failure overlay up before the player ever met the truck.
// COLLISION AUDIO. The trigger is a RISING EDGE on trafficContact, not trafficCrashes: that
// counter drops anything under 0.05 m/s of drop, so a 5 km/h nudge made no sound at all.
// trafficContact flickers through the ten-frame lateral shove, so the edge is re-armed for
// 250 ms or one collision fires ten sounds. Level is the closing speed against 22 m/s, so an
// 11 km/h nudge sits ~8 dB under the engine and a 79 km/h hit ~10 dB above it.
let impPrevTraffic = false, impPrevBarrier = false, impTrafficAt = -1e9, impBarrierAt = -1e9;
function updateImpacts() {
  if (!truck || !audio || !audio.impact) return;
  const now = performance.now();
  const tc = !!truck.trafficContact;
  if (tc && !impPrevTraffic && now - impTrafficAt > 250) {
    const closing = Math.abs(truck.trafficClosing || 0);
    const kind = (truck._tveh && truck._tveh.body && truck._tveh.body.kind) || 'car';
    audio.impact(kind, Math.min(1, closing / 22));
    impTrafficAt = now;
  }
  impPrevTraffic = tc;
  const bc = !!truck.barrierContact;
  if (bc && !impPrevBarrier && now - impBarrierAt > 250) {
    const pen = Math.abs(truck.barrierPenetration || 0);
    const sp = Math.abs(truck.speed || 0);
    audio.impact('barrier', Math.min(1, 0.25 + pen / 0.35) * Math.min(1, Math.max(0.15, sp / 22)));
    impBarrierAt = now;
  }
  impPrevBarrier = bc;
}
if (typeof window !== 'undefined') window.__IMPACTS = () => ({ n: audio && audio.impactCount, last: audio && audio.lastImpact, missing: window.__audioMissing || [] });

// 90 s of NO progress, not 45. QA's two cold loads on 12:14:20Z put the model stage alone at
// 44.9 s against a 45 s window: it passed with 0.1 s to spare on an unthrottled desktop, so on
// a phone it crosses and he meets the failure screen. A false failure costs a player the game;
// a real hang reported 45 s later costs 45 s. BOOT_TOTAL_MS stays at 180 s.
// A FRAME CALLBACK THAT THROWS KILLS THE LOOP AND NOTHING NOTICES. Measured on 12:14:20Z: the
// game froze 10 m into every run with __BOOT.stage "ready", __BOOT.err null, no overlay, and the
// mission clock still counting down over a truck that would never move again.
function hardStop(msg) {
  if (typeof window === 'undefined') return;
  window.__STATS = window.__STATS || { errors: [] };
  window.__STATS.errors = window.__STATS.errors || [];
  window.__STATS.errors.push(String(msg));
  if (window.__FROZEN) return;              // the first cause is the one worth reading
  window.__FROZEN = true; window.__FROZEN_MSG = String(msg);
  try {
    let box = document.getElementById('hardstop');
    if (!box) {
      box = document.createElement('div');
      box.id = 'hardstop';
      box.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99998;padding:10px 14px;'
        + 'background:rgba(12,12,14,.94);color:#f2efe9;font:500 12px/1.4 ui-monospace,monospace;'
        + 'text-align:center;cursor:pointer;border-top:1px solid #c8452f';
      box.textContent = 'THE GAME STOPPED - tap to reload';
      box.addEventListener('click', () => { try { location.reload(); } catch (_) {} });
      document.body.appendChild(box);
    }
    console.error('HARD STOP ' + msg);
  } catch (_) {}
}
if (typeof window !== 'undefined') {
  window.addEventListener('error', (e) => hardStop((e && e.message) || 'script error'));
  window.addEventListener('unhandledrejection', (e) => {
    const r = e && e.reason;
    hardStop('unhandled rejection: ' + ((r && r.message) || r || 'unknown'));
  });
}
const BOOT_IDLE_MS = 90000;
const BOOT_TOTAL_MS = 180000;
const bootT0 = performance.now();
setInterval(() => {
  if (window.__READY || window.__BOOT.stage === 'failed' || window.__BOOT.stage === 'stalled') return;
  const idle = performance.now() - lastProgressAt;
  const total = performance.now() - bootT0;
  if (idle > BOOT_IDLE_MS && total > BOOT_IDLE_MS) {
    fail('Startup stalled at "' + window.__BOOT.stage + '" after ' + Math.round(idle / 1000) + ' s with no progress.');
    window.__BOOT.stage = 'stalled';
  }
  if (total > BOOT_TOTAL_MS && !window.__READY) {
    fail('Startup took longer than ' + Math.round(BOOT_TOTAL_MS / 1000) + ' s at "' + window.__BOOT.stage + '".');
    window.__BOOT.stage = 'stalled';
  }
}, 1000);
// Offline render of the game's own audio graph, for a sound sample: the same nodes and
// the same curves, driven by a scripted drive trace instead of live input.
window.__renderSound = async (seconds) => {
  seconds = seconds || 12;
  const sr = 44100;
  const off = new OfflineAudioContext(2, Math.floor(sr * seconds), sr);
  const a = createAudio({ makeContext: () => off });
  await a.start();
  const dt = 0.05;
  const ratios = [7.00, 4.60, 3.02, 1.98, 1.30, 0.855, 0.558];
  let speed = 0, gear = 1, rpm = 700, throttle = 0;
  for (let i = 0; i * dt < seconds; i++) {
    const t = i * dt;
    throttle = (t >= 1 && t < 8) ? 1 : 0;
    const ratio = ratios[gear - 1] * 4.3;
    const wheelRpm = (Math.abs(speed) / (2 * Math.PI * 0.52)) * 60;
    rpm = Math.min(2100, Math.max(700, wheelRpm * ratio + throttle * 700));
    if (rpm > 1600 && gear < 7) gear++;
    const accel = throttle * (0.9 / gear) - 0.02;
    speed = Math.max(0, Math.min(33.33, speed + accel * dt));
    a.update(rpm, throttle, speed, t);
  }
  const buf = await off.startRendering();
  const ch0 = buf.getChannelData(0), ch1 = buf.getChannelData(1);
  const n = buf.length;
  const ab = new ArrayBuffer(44 + n * 4);
  const out = new DataView(ab);
  const wr = (o, str) => { for (let i = 0; i < str.length; i++) out.setUint8(o + i, str.charCodeAt(i)); };
  wr(0, 'RIFF'); out.setUint32(4, 36 + n * 4, true); wr(8, 'WAVE'); wr(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 2, true);
  out.setUint32(24, sr, true); out.setUint32(28, sr * 4, true); out.setUint16(32, 4, true);
  out.setUint16(34, 16, true); wr(36, 'data'); out.setUint32(40, n * 4, true);
  let o = 44;
  for (let i = 0; i < n; i++) {
    for (const c of [ch0, ch1]) {
      const v = Math.max(-1, Math.min(1, c[i]));
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  const bytes = new Uint8Array(ab);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
};

window.__applyCabVisibility = applyCabVisibility;

if ('serviceWorker' in navigator) {
  // A tab that is never reloaded never asks the browser for a new worker, so it can serve a
  // cache from four builds ago all evening. Ask on a timer, and take the new build as soon as
  // it controls the page - but never reload mid-drive.
  const hadController = !!navigator.serviceWorker.controller;
  // A session in progress is NEVER interrupted. QA saw the page restart under a player twice,
  // because "idle" was |speed| < 1 m/s: a truck creeping at 2 km/h counted as stopped, and a
  // player sitting still in a started session counted as stopped too. A tab that restarts
  // under him is worse than a build that arrives one open later, so the rule is now absolute:
  // the new worker takes over silently, and the page it takes over keeps running the code it
  // loaded. The next load is the new build. Before the game starts, a reload costs nothing.
  // ONE RULE, ONE PLACE, TWO CALLERS. A build must never swap under a running game: a tab that
  // restarts mid-delivery is worse than a build that arrives one open later. safeToReload() is
  // the whole rule, and it is asked by exactly two things - the worker's controllerchange, and
  // the self-heal below - so the rule cannot drift between them. It refuses while a run is
  // started, and only while it is started: at the menu a reload costs the player nothing.
  // THE MODULE'S OWN FLAGS, NOT A PUBLISHED SNAPSHOT. This read window.__STATS.started, which is
  // only refreshed once per frame and only exists once the loop is running; QA reloaded mid-run
  // on a session it drove programmatically, and a guard that depends on a snapshot being current
  // is not a guard. `started` and `routeDone` are the same variables the loop and the result
  // screen use, and they are read here directly: a reload is allowed only before the game has
  // started, or once the route is finished and the player is looking at the result.
  const safeToReload = () => !started || routeDone;

  // THE SELF-HEAL, AND WHY IT RUNS AT THE END OF A RUN. The worker's own update check can leave
  // a page running from an old cache: a device was stuck four builds back until the worker was
  // unregistered by hand. So compare the cache name in the served sw.js with the caches this
  // device actually holds, and if the live one is not among them, drop the old caches and reload
  // once. It used to run only on load, which meant a player who left the page open never picked
  // a build up; it now also runs the moment a run finishes, which is the first instant the rule
  // above allows it. Guarded by sessionStorage so it can never loop.
  const checkForNewBuild = (why) => {
    fetch('./sw.js', { cache: 'no-store' }).then((r) => r.text()).then((t) => {
      const mm = t.match(/const CACHE = '([^']+)'/);
      if (!mm) return;
      const live = mm[1];
      return caches.keys().then((keys) => {
        const mine = keys.filter((k) => k.indexOf('desert-haul-') === 0);
        if (!mine.length || mine.indexOf(live) !== -1) return;
        if (sessionStorage.getItem('dh.reloaded') === '1') return;
        if (!safeToReload()) return;            // the one rule: never under a running game
        sessionStorage.setItem('dh.reloaded', '1');
        console.log('BUILD heal (' + (why || 'load') + '): device has ' + mine.join(',') + ', live is ' + live);
        return Promise.all(mine.map((k) => caches.delete(k))).then(() => {
          const regs = navigator.serviceWorker.getRegistrations ? navigator.serviceWorker.getRegistrations() : Promise.resolve([]);
          return regs.then((rs) => Promise.all(rs.map((r) => r.unregister()))).then(() => location.reload());
        });
      });
    }).catch(() => {});
  };
  window.__dhCheckBuild = checkForNewBuild;
  window.__dhSafeToReload = safeToReload;   // so the rule itself can be asserted, not assumed

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;                 // first install: claim() is not an update
    if (safeToReload()) location.reload();
  });
  window.addEventListener('load', () => {
    // updateViaCache: 'none' - THE UPDATE CHECK MUST NOT READ THE BROWSER'S COPY OF sw.js.
    // Pages serves sw.js with a max-age, and without this the browser can answer its own update
    // check from the HTTP cache, so a new deploy's worker is never seen and the device stays on
    // the old cache until that expires. Measured: after the v156 deploy a returning profile still
    // served v155's bundle and still held desert-haul-v155 only.
    navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then((reg) => {
      setInterval(() => { reg.update().catch(() => {}); }, 60000);
    }).catch(() => {});
    setTimeout(() => checkForNewBuild('load'), 4000);
  });
}
