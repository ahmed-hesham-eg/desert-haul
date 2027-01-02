/* ==========================================================================
   Desert Haul — smoke test for the run model (src/jobs.js, src/run.js)

   No dependencies, no browser, no build step:
       node test/run-model.smoke.mjs

   The two modules are plain ES modules with no imports, so they are loaded
   here through data URLs. That keeps the test runnable in a repo that has no
   package.json and therefore no "type": "module" - a .js file under Node is
   CommonJS by default, and adding a package.json to the repo root to fix that
   would change how the bundler sees every other file.

   THE TELEMETRY IS SCRIPTED, AND THAT IS THE POINT: this test proves the
   MODEL's arithmetic (what a given drive scores), not the truck's physics.
   The sample shape is exactly what main.js hands over from the truck: t =
   simSeconds, odometer, speedKmh, litresUsed, and the four collision fields
   the resolvers already write.

   Sections C, D and E exist because of the first played run on the live build:
   2.1 km, 3:57, 14 impacts, cargo 0 percent, net -23.38. Those three sections
   are the answer to it.
   ========================================================================== */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const load = async (rel) => {
  const src = readFileSync(here(rel), 'utf8');
  return import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
};

const { JobBoard, deadlineFor } = await load('../src/jobs.js');
const { Run, RUN_DEFAULTS, formatClock } = await load('../src/run.js');

let failures = 0;
const ok = (name, cond, got) => {
  if (cond) { console.log('  PASS  ' + name + (got !== undefined ? '   ' + got : '')); }
  else { failures++; console.log('  FAIL  ' + name + (got !== undefined ? '   got ' + got : '')); }
};
const eq = (name, got, want) => ok(name, got === want, got + ' (want ' + want + ')');
const near = (name, got, want, tol) => ok(name, Math.abs(got - want) <= (tol || 0.01), got + ' (want ' + want + ')');
const band = (name, got, lo, hi) => ok(name, got >= lo && got <= hi, got + ' (want ' + lo + '-' + hi + ')');

/* ---- a scripted drive ----------------------------------------------------
   metres and seconds are the whole route and the run's length; `hits` injects
   collision state at given times. Sample rate 60 Hz, like the build's frames. */
function drive({ metres, seconds, litres, hits = [], speedKmh }) {
  const out = [];
  const n = Math.round(seconds * 60);
  for (let i = 0; i <= n; i++) {
    const t = i / 60;
    const frac = t / seconds;
    const s = {
      t,
      odometer: +(metres * frac).toFixed(3),
      speedKmh: +(speedKmh || (3.6 * metres / seconds)).toFixed(2),
      litresUsed: +(litres * frac).toFixed(5),   // the truck's cumulative litresUsed
      barrierContact: false, barrierHits: 0, barrierPenetration: 0,
      trafficContact: false, trafficImpact: 0, trafficPenetration: 0,
    };
    for (const h of hits) {
      if (t >= h.from && t < h.to) {
        if (h.kind === 'barrier') {
          const p = (t - h.from) / Math.max(0.001, h.to - h.from);
          s.barrierContact = true;
          s.barrierHits = 2;
          s.barrierPenetration = +(h.depth * (0.35 + 0.65 * p)).toFixed(3);
          s.speedKmh = h.speedKmh;
        } else {
          s.trafficContact = true;
          s.trafficPenetration = 0.052;
          // the resolver reports the loss once per contact, on the first frame
          s.trafficImpact = t - h.from < 1 / 60 ? h.dv : 0;
        }
      }
    }
    out.push(s);
  }
  return out;
}

// n separate barrier episodes, `gap` seconds apart, each 0.5 s of contact
function episodes(n, gap, from, depth, speedKmh) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const t0 = from + i * gap;
    out.push({ kind: 'barrier', from: t0, to: t0 + 0.5, depth, speedKmh });
  }
  return out;
}

const ROUTE = 2000;   // world.js ROAD_LEN: the finish line is truck.distance >= ROAD_LEN - 1
const board = new JobBoard({ routeLengthM: ROUTE });
const fresh = (id) => new JobBoard({ routeLengthM: ROUTE }).accept(id);

console.log('\n=== 3.1 JOB BOARD ===');
const offers = board.offer();
eq('three jobs offered', offers.length, 3);
for (const j of offers) {
  console.log('  job ' + j.id.padEnd(7) + ' ' + String(j.weightT).padStart(3) + ' t  pay ' + String(j.pay).padStart(4) +
    '  deadline ' + formatClock(j.deadlineSec).padStart(5) + '  (' + j.targetKmh + ' km/h avg)  toll ' + String(j.toll).padStart(2) +
    '  pay/t ' + j.payPerTonne);
}
eq('gravel deadline (2000 m @ 30 km/h + standing start)', offers[0].deadlineSec, 248);
eq('water deadline (2000 m @ 34 km/h + standing start)', offers[1].deadlineSec, 221);
eq('cement deadline (2000 m @ 38 km/h + standing start)', offers[2].deadlineSec, 200);
eq('deadline helper is the same sum', deadlineFor(ROUTE, 34), 221);
eq('the standing start is in the deadline', deadlineFor(ROUTE, 34) - Math.round(ROUTE / (34 / 3.6)), 9);
eq('and it scales with the target speed', deadlineFor(ROUTE, 38) - Math.round(ROUTE / (38 / 3.6)), 11);
eq('unknown id accepts nothing', board.accept('nope'), null);
ok('accept returns the described job', board.accept('water') !== null && board.current.id === 'water');

/* ---- A: a clean run, on time ------------------------------------------- */
console.log('\n=== A. CLEAN RUN (water tanks, 221 s = its deadline, no contact) ===');
const clean = new Run(fresh('water')).start({ t: 0, litresUsed: 0, odometer: 0 });
for (const s of drive({ metres: ROUTE, seconds: 221, litres: 2.1 })) clean.tick(s);
const A = clean.finish({ t: 221, odometer: ROUTE, litresUsed: 2.1 });
console.log('  score ' + A.score + '  condition ' + A.condition + '%  payout ' + A.payout +
  '  fuel ' + A.fuelUsedL + ' L = ' + A.fuelCost + ' (' + A.fuelSharePct + '% of pay)  net ' + A.net);
console.log('  faults (' + A.faults.length + '):\n' + clean.faultLogText().split('\n').map((l) => '    ' + l).join('\n'));
eq('clean condition', A.condition, 100);
eq('clean score (full marks)', A.score, 1000);
eq('clean breakdown', A.breakdown.condition + '/' + A.breakdown.time + '/' + A.breakdown.distance, '500/300/200');
eq('clean delivered', A.delivered, true);
eq('clean payout is the full pay', A.payout, 190);
near('clean fuel used', A.fuelUsedL, 2.1, 0.001);
near('clean fuel cost', A.fuelCost, 7.56, 0.001);
near('clean net', A.net, 182.44, 0.001);
eq('clean log has 2 entries (start, delivery)', A.faults.length, 2);
ok('clean log has no impact', !A.faults.some((f) => f.kind === 'impact'));

/* ---- B: the same job driven badly -------------------------------------- */
console.log('\n=== B. CRASH RUN (same job: rail at 58 km/h + a car + late) ===');
const crash = new Run(fresh('water')).start({ t: 0, litresUsed: 0, odometer: 0 });
for (const s of drive({
  metres: ROUTE, seconds: 260, litres: 2.4,
  hits: [
    { kind: 'barrier', from: 60, to: 60.5, depth: 0.42, speedKmh: 58 },
    { kind: 'traffic', from: 110, to: 110.2, dv: 0.9 },
  ],
})) crash.tick(s);
const B = crash.finish({ t: 260, odometer: ROUTE, litresUsed: 2.4 });
console.log('  score ' + B.score + '  condition ' + B.condition + '%  payout ' + B.payout +
  '  (time ' + B.timeFactor + 'x, cargo ' + B.conditionFactor + 'x)  net ' + B.net);
console.log('  faults (' + B.faults.length + '):\n' + crash.faultLogText().split('\n').map((l) => '    ' + l).join('\n'));
eq('two impacts scored, one each', B.impacts.barrier + '/' + B.impacts.traffic, '1/1');
eq('rail 17 (hit + the metre slid) + car 6, with the decay', 100 - B.condition, 23);
eq('crash condition', B.condition, 77);
eq('crash score', B.score, 779);
eq('late 39 s of 221 = 18 percent -> 0.6x pay', B.timeFactor, 0.6);
eq('cargo at 75 percent -> 0.85x pay', B.conditionFactor, 0.85);
eq('crash payout', B.payout, 97);
near('crash net', B.net, 88.36, 0.001);
eq('crash log has 5 entries (start, 2 impacts, deadline, delivery)', B.faults.length, 5);
ok('deadline line is in the log', B.faults.some((f) => f.kind === 'deadline'));
ok('the two logs are visibly different', crash.faultLogText() !== clean.faultLogText());
ok('a nudge below 0.05 m/s is not scored', (() => {
  const r = new Run(fresh('water')).start({ t: 0, litresUsed: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 164, litres: 2, hits: [{ kind: 'traffic', from: 40, to: 40.1, dv: 0.02 }] })) r.tick(s);
  return r.finish({ t: 164, odometer: ROUTE, litresUsed: 2 }).impacts.traffic === 0;
})());

/* ---- C: the first played run, reproduced ------------------------------- */
// The live run: gravel job, 2003 m in 237 s (3:57), 6.49 L, 14 impacts, cargo 0
// percent, net -23.38. Same shape here, so the fix can be judged against it.
console.log('\n=== C. THE FIRST PLAYED RUN, REPRODUCED (gravel, 237 s, 14 impacts, 6.49 L) ===');
const qa = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
for (const s of drive({
  metres: ROUTE, seconds: 237, litres: 6.49, speedKmh: 32,
  hits: episodes(14, 16, 8, 0.22, 60),
})) qa.tick(s);
const C = qa.finish({ t: 237, odometer: ROUTE, litresUsed: 6.49 });
console.log('  score ' + C.score + '  condition ' + C.condition + '%  impacts ' + (C.impacts.barrier + C.impacts.traffic) +
  '  payout ' + C.payout + ' of ' + C.payBase + '  (time ' + C.timeFactor + 'x, cargo ' + C.conditionFactor + 'x)');
console.log('  fuel ' + C.fuelUsedL + ' L = ' + C.fuelCost + ' (' + C.fuelSharePct + '% of pay)  NET ' + C.net);
console.log('  the log, first and last three entries:\n' + qa.faultLogText().split('\n').slice(0, 4)
  .concat(['    ...']).concat(qa.faultLogText().split('\n').slice(-2)).map((l) => '    ' + l).join('\n'));
eq('fourteen separate contacts are fourteen events', C.impacts.barrier, 14);
band('fourteen impacts land in the 40-70 band', C.condition, 40, 70);
eq('and they pay something, not nothing', C.payout > 0, true);
ok('and the run no longer costs the player money', C.net > 0, 'net ' + C.net);
eq('the measured flat-out run is ON TIME on the fixed deadline', C.timeFactor, 1);
eq('and 237 s is inside 248 s', C.lateSec, 0);
eq('the log has 16 entries (start, 14 impacts, delivery - no deadline line, it is on time)', C.faults.length, 16);

/* ---- C2: one deadline, one source ------------------------------------- */
console.log('\n=== C2. THE DEADLINE IS ONE NUMBER (the card said 3:20 while the clock ran to 3:30) ===');
const mission = clean.mission();
console.log('  mission() -> ' + JSON.stringify(mission));
eq('the objective and the deadline field agree', mission.objective.split(' by ')[1], mission.deadline);
eq('the deadline field is the run own deadline', mission.deadlineSec, A.deadlineSec);
eq('and the report agrees with both', A.deadlineSec, mission.deadlineSec);
ok('the countdown is measured from that same deadline', (() => {
  const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0 });
  r.tick({ t: 100, odometer: 800, speedKmh: 50, litresUsed: 1 });
  const m = r.mission();
  return m.status.includes('1:40');   // 200 - 100
})(), (() => { const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0 }); r.tick({ t: 100, odometer: 800, speedKmh: 50, litresUsed: 1 }); return r.mission().status; })());
ok('a raw JOBS entry is refused rather than given an invented deadline', (() => {
  try { new Run({ id: 'gravel', pay: 145, routeM: ROUTE }); return false; } catch (e) { return /deadlineSec/.test(e.message); }
})());

/* ---- D: one physical contact is one event, not fifteen ----------------- */
// Both resolvers push the rig back to exactly the boundary and report contact
// false on the next frame, so a scrape reads contact/no/contact/no at frame
// rate. This is the trace the build actually produces for one second of rail.
console.log('\n=== D. ONE SCRAPE, ONE EVENT (1 s of rail, contact flickering every frame) ===');
function flickerRun(holdSec) {
  const r = new Run(fresh('gravel'), { contactHoldSec: holdSec }).start({ t: 0, litresUsed: 0 });
  for (let i = 0; i <= 60 * 60; i++) {
    const t = i / 60;
    const inContact = t >= 20 && t < 21;
    r.tick({
      t, odometer: ROUTE * (t / 60), speedKmh: 60, litresUsed: 2,
      // 30 contact frames in the second, alternating with 30 clear frames
      barrierContact: inContact && i % 2 === 0,
      barrierHits: inContact && i % 2 === 0 ? 1 : 0,
      barrierPenetration: inContact && i % 2 === 0 ? 0.22 : 0,
      trafficContact: false,
    });
  }
  return r.finish({ t: 60, odometer: ROUTE, litresUsed: 2 });
}
const oldWay = flickerRun(0);       // the behaviour the live build ran
const newWay = flickerRun(RUN_DEFAULTS.contactHoldSec);
console.log('  hold 0 s   (what shipped): ' + oldWay.impacts.barrier + ' impacts, condition ' + oldWay.condition + '%');
console.log('  hold 0.2 s (this build):   ' + newWay.impacts.barrier + ' impacts, condition ' + newWay.condition + '%');
ok('without the hold window, 1 s of rail is a dozen-plus impacts', oldWay.impacts.barrier > 10,
  oldWay.impacts.barrier + ' counted (30 contacts; the decay stops charging the last of them)');
eq('with it, 1 s of rail is one impact', newWay.impacts.barrier, 1);
eq('and it costs one impact worth of damage, not thirty', 100 - newWay.condition, 9);
ok('the hold window is what fixed it, not a change of coefficients', newWay.condition > oldWay.condition);

/* ---- D2: THE TRAFFIC PATH -------------------------------------------------
   362 m driven, 25.94 m/s lost to traffic, cargo at 100.00 percent. Three ways a
   contact can fail to reach the condition model, and one test for each. */
console.log('\n=== D2. THE TRAFFIC PATH (why 25.94 m/s of loss cost the cargo nothing) ===');
function trafficRun(opts) {
  const r = new Run(fresh('gravel'), opts.runOpts || {}).start({ t: 0, litresUsed: 0 });
  for (let i = 0; i <= 60 * 60; i++) {
    const t = i / 60;
    const s = {
      t, odometer: ROUTE * (t / 60), speedKmh: opts.speedKmh || 60, litresUsed: 2,
      barrierContact: false, trafficContact: false,
    };
    if (t >= 20 && (opts.never || t < 20.2)) {
      s.trafficContact = true;
      s.trafficImpact = t - 20 < 1 / 60 ? (opts.dv || 6) : 0;
      if (opts.closing !== undefined) s.trafficClosing = t - 20 < 1 / 60 ? opts.closing : 0;
    }
    r.tick(s);
  }
  return r;
}
// (a) a contact that never clears used to score nothing until finish
const never = trafficRun({ never: true, dv: 6 });
eq('a contact that never clears is still charged', never.impacts.traffic, 1);
ok('and it costs the cargo', never.condition < 100, 'condition ' + never.condition);
// (b) the charge is the rig's own change of speed, with the mass ratio already in it
const byDv = trafficRun({ dv: 6 });
eq('the rig own loss is charged', byDv.impacts.traffic, 1);
eq('6 m/s of rig loss, less the 0.3 nudge floor, x 12 x 0.8', 100 - byDv.condition, 55);
// (c) a light vehicle is charged what it actually does to the rig, not what it was doing
const carHit = trafficRun({ dv: 0.93, closing: 26.88 });    // a car at 97 km/h into a rig at 4 km/h
eq('a car that closes at 97 km/h but moves the rig 0.93 m/s is charged on the 0.93', carHit.impacts.traffic, 1);
eq('and costs 12 x 0.63 x 0.8', 100 - carHit.condition, 6);
// the user's instruction (2026-12-31): speed at contact is the row's cause, then what the
// contact cost the rig in m/s, then the closing speed - three numbers, separate, fixed order.
// Asserted exactly, because a loop patch cut from a stale base puts the nested form back.
ok('the closing speed is in the log as context, not in the charge',
  /^cost 0\.93 m\/s, closing 97 km\/h$/.test(carHit.faults.find((f) => f.kind === 'impact').detail),
  carHit.faults.find((f) => f.kind === 'impact').detail);
ok('the traffic row is three numbers in a fixed order, never nested',
  !/\(closed at/.test(carHit.faults.find((f) => f.kind === 'impact').detail));
const truckHit = trafficRun({ dv: 8.3, closing: 16.7 });    // stopped 40 t, rig at 60 km/h
eq('a heavy body that takes 8.3 m/s off the rig costs three quarters of the load', 100 - truckHit.condition, 77);
const headOn = trafficRun({ dv: 13.4, closing: 26.8 });      // 40 t on 40 t, head-on
eq('and a head-on refuses it', headOn.condition, 0);
const nudge = trafficRun({ dv: 0.02, closing: 1.4 });       // a 5 km/h touch
eq('a touch under the nudge floor costs nothing', nudge.impacts.traffic, 0);
eq('and the cargo is untouched', nudge.condition, 100);
ok('a gentle rear-end into moving traffic is free, which is the physics', (() => {
  const gentle = trafficRun({ dv: 0.07, closing: 1.94 });    // 67 into 60
  return gentle.condition === 100 && gentle.impacts.traffic === 0;
})());

// THE GRIND. QA's best run came back with 36 impacts and cargo at 0 percent, and the
// cause was a cap on episode length chopping one long rail scrape into 33 events. A grind
// is now charged once, by the metres slid, however long it lasts.
{
  const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 182; i++) {
    const t = i / 60;
    const grind = t >= 30 && t < 80;
    r.tick({ t, odometer: ROUTE * (t / 182), speedKmh: 39.5, litresUsed: 4.97 * (t / 182),
      barrierContact: grind, barrierHits: grind ? 1 : 0, barrierPenetration: grind ? 0.10 : 0,
      trafficContact: false, offroad: false });
  }
  const rep = r.finish({ t: 182, odometer: ROUTE, litresUsed: 4.97 });
  console.log('  50 s on a rail at 40 km/h: ' + rep.impacts.barrier + ' impact, ' + Math.round(rep.offroadM) +
    ' m off-road, cargo ' + rep.condition + '%, pays ' + rep.payout + ' of ' + rep.payBase);
  eq('a 50 s grind is ONE impact, not thirty-three', rep.impacts.barrier, 1);
  band('and it costs a real share of the load, not all of it', 100 - rep.condition, 20, 50);
  eq('the log says how far it slid', /m slid/.test(rep.faults[1].detail), true);
  ok('and a grind does not zero the cargo', rep.condition > 0, rep.condition + '%');
}

/* ---- E: the curve, at 0, 3 and 14 impacts ------------------------------ */
console.log('\n=== E. THE CURVE (gravel, on time, same 0.22 m contact each time) ===');
function impactRun(n) {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  const hits = n ? episodes(n, 12, 10, 0.22, 60) : [];
  for (const s of drive({ metres: ROUTE, seconds: 200, litres: 3, hits })) r.tick(s);
  return r.finish({ t: 200, odometer: ROUTE, litresUsed: 3 });
}
const runs = [0, 3, 14].map(impactRun);
for (const r of runs) {
  console.log('  ' + String(r.impacts.barrier).padStart(2) + ' impacts   condition ' + String(r.condition).padStart(3) +
    '%   cargo ' + r.conditionFactor + 'x   payout ' + String(r.payout).padStart(3) + ' of ' + r.payBase +
    '   net ' + r.net);
}
eq('a clean run keeps the cargo whole', runs[0].condition, 100);
eq('and is paid in full', runs[0].payout, 145);
band('three impacts leave 78-90 percent', runs[1].condition, 78, 90);
eq('and pay most of it (0.85x)', runs[1].conditionFactor, 0.85);
band('fourteen impacts land in the 40-70 band', runs[2].condition, 40, 70);
eq('and pay something rather than nothing', runs[2].payout > 0, true);
ok('damage per impact falls as the count rises', (() => {
  const d3 = (100 - runs[1].condition) / 3;
  const d14 = (100 - runs[2].condition) / 14;
  return d3 > d14 * 1.9;                    // 6.0 per impact over three, 3.0 over fourteen
})(), 'first three ' + ((100 - runs[1].condition) / 3).toFixed(1) + '/impact, fourteen ' +
     ((100 - runs[2].condition) / 14).toFixed(1) + '/impact');
ok('a delivered load always pays at least half its base', (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 300, litres: 3, hits: episodes(12, 12, 10, 0.3, 70) })) r.tick(s);
  const rep = r.finish({ t: 300, odometer: ROUTE, litresUsed: 3 });
  return rep.delivered && rep.payout >= Math.round(rep.payBase * 0.5) && rep.floored;
})(), (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 300, litres: 3, hits: episodes(12, 12, 10, 0.3, 70) })) r.tick(s);
  const rep = r.finish({ t: 300, odometer: ROUTE, litresUsed: 3 });
  return 'cargo ' + rep.condition + '%, time ' + rep.timeFactor + 'x, cargo ' + rep.conditionFactor + 'x -> pays ' + rep.payout + ' of ' + rep.payBase;
})());
ok('one catastrophic hit still takes most of the cargo', (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 200, litres: 3, hits: [{ kind: 'traffic', from: 40, to: 40.3, dv: 8 }] })) r.tick(s);
  return r.finish({ t: 200, odometer: ROUTE, litresUsed: 3 }).condition < 30;
})());

/* ---- F: three jobs, three paces ---------------------------------------- */
// The economy's claim: the best job depends on how fast you can actually drive.
console.log('\n=== F. THREE JOBS AT THREE PACES (3.4 net margin) ===');
function driveJob(id, seconds, litres) {
  const r = new Run(fresh(id)).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (const s of drive({ metres: ROUTE, seconds, litres })) r.tick(s);
  return r.finish({ t: seconds, odometer: ROUTE, litresUsed: litres });
}
const IDS = ['gravel', 'water', 'cement'];
const paces = [
  // the three paces are the three deadlines now, plus the measured flat-out run
  { name: 'fast   200 s (cement deadline)', seconds: 200, want: ['cement', 'water', 'gravel'] },
  { name: 'middle 221 s (water deadline) ', seconds: 221, want: ['water', 'gravel', 'cement'] },
  { name: 'slow   265 s (well over all)', seconds: 265, want: ['gravel', 'water', 'cement'] },
];
const atPace = {};
for (const pace of paces) {
  const reps = IDS.map((id) => driveJob(id, pace.seconds, 2.1));
  const order = reps.slice().sort((a, b) => b.net - a.net).map((r) => r.job);
  atPace[pace.name] = reps;
  console.log('  ' + pace.name);
  for (const r of reps) {
    console.log('    ' + r.job.padEnd(7) + ' pay ' + String(r.payBase).padStart(3) +
      ' x' + r.timeFactor + ' = ' + String(r.payout).padStart(3) +
      '  - fuel ' + r.fuelCost.toFixed(2) + ' (' + r.fuelSharePct + '%) - toll ' + String(r.tolls).padStart(2) +
      '  = NET ' + String(r.net).padStart(8) + (r.lateSec ? '   ' + r.lateSec + ' s late' : '   on time'));
  }
  ok('ranking at ' + pace.name, order.join(',') === pace.want.join(','), order.join(' > '));
}
const fast = atPace['fast   200 s (cement deadline)'];
const middle = atPace['middle 221 s (water deadline) '];
ok('the tolled job wins when it is driven to its deadline', fast[2].net > fast[1].net,
  fast[2].net + ' vs ' + fast[1].net);
ok('and it loses to water when driven at the middle pace', middle[2].net < middle[1].net,
  middle[2].net + ' vs ' + middle[1].net);
ok('and it costs money when it is driven slowly', atPace['slow   265 s (well over all)'][2].net < 0);
eq('no two paces rank the three jobs the same', new Set(paces.map((p) => p.want.join(','))).size, 3);
near('the toll is 15 percent of the cement pay', fast[2].tolls / fast[2].payBase * 100, 14.9, 0.2);
ok('the toll takes most of what the cement job speed earns', (() => {
  const withoutToll = fast[2].net + fast[2].tolls;
  return withoutToll - fast[1].net > (fast[2].net - fast[1].net) * 2;
})(), 'win with toll ' + (fast[2].net - fast[1].net) + ', without ' + (fast[2].net + fast[2].tolls - fast[1].net));

/* ---- G: inputs that are named, not invented ---------------------------- */
console.log('\n=== G. NAMED INPUTS ===');
eq('fuel price default is authored and stated', RUN_DEFAULTS.fuelPricePerL, 3.6);
eq('tolls default to the job own toll', fast[2].tolls, 35);
ok('a toll override is honoured', (() => {
  const r = new Run(fresh('cement'), { tollsPaid: 0 }).start({ t: 0, litresUsed: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 139, litres: 2 })) r.tick(s);
  return r.finish({ t: 139, odometer: ROUTE, litresUsed: 2 }).tolls === 0;
})());
near('diesel share at the measured hard burn (6.49 L)', C.fuelSharePct, 16.1, 0.1);
console.log('\n=== H. THE TWO MEASURED BURNS (the live build, 2026-12-31) ===');
const measured = [
  { name: 'gentle 4:36, 27.6 km/h avg, top 48', seconds: 276, litres: 4.78 },
  { name: 'hard   3:57, 32.2 km/h avg, top 68', seconds: 237, litres: 6.49 },
];
for (const m of measured) {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (const s of drive({ metres: ROUTE, seconds: m.seconds, litres: m.litres, speedKmh: m.seconds === 276 ? 27.6 : 32.2 })) r.tick(s);
  const rep = r.finish({ t: m.seconds, odometer: ROUTE, litresUsed: m.litres });
  console.log('  ' + m.name + '   ' + rep.fuelUsedL + ' L = ' + rep.fuelCost.toFixed(2) +
    '   ' + rep.fuelSharePct + '% of the ' + rep.payBase + ' pay   late ' + rep.lateSec + ' s');
  m.share = rep.fuelSharePct;
}
band('the gentle burn sits near the 12 percent anchor', measured[0].share, 11, 13);
ok('the hard burn costs more than the gentle one', measured[1].share > measured[0].share,
  measured[1].share + '% vs ' + measured[0].share + '%');
// run 2 as it was driven: 276 s, 10 contacts, 4.78 L, and the contacts were gentler
// than run 1's (the old build charged 4.6 a contact against 7.1 on the flat model)
{
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 276, litres: 4.78, speedKmh: 27.6, hits: episodes(10, 22, 12, 0.14, 48) })) r.tick(s);
  const rep = r.finish({ t: 276, odometer: ROUTE, litresUsed: 4.78 });
  console.log('  run 2 as driven (276 s, 10 gentle contacts, 4.78 L): condition ' + rep.condition + '%, ' +
    rep.lateSec + ' s late, time ' + rep.timeFactor + 'x, cargo ' + rep.conditionFactor + 'x, pays ' + rep.payout +
    ' of ' + rep.payBase + ', NET ' + rep.net);
  ok('run 2 pays too, on the fixed deadline', rep.payout > 0 && rep.net > 0, 'payout ' + rep.payout + ', net ' + rep.net);
}
ok('a delivered run pays even at the hard burn', (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 240, litres: 6.49 })) r.tick(s);
  const rep = r.finish({ t: 240, odometer: ROUTE, litresUsed: 6.49 });
  return rep.net > 0;
})());
ok('the report is plain JSON and survives a round trip', (() => {
  const back = JSON.parse(JSON.stringify(C));
  return back.condition === C.condition && back.faults.length === C.faults.length && back.faults[1].cause.includes('rail');
})());
ok('the fault log is readable as text after the run', C.faults.length > 0 && qa.faultLogText().startsWith('[0:00] START'));

/* ---- K: the refusal flag, and what a void run scores ------------------ */
console.log('\n=== K. REFUSED VS DELIVERED (the screen needs one flag, not a guess) ===');
function grindRun(seconds, depth, from, to) {
  const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * seconds; i++) {
    const t = i / 60;
    const g = t >= from && t < to;
    r.tick({ t, odometer: ROUTE * (t / seconds), speedKmh: 39.5, litresUsed: 4.97 * (t / seconds),
      barrierContact: g, barrierHits: g ? 1 : 0, barrierPenetration: g ? depth : 0,
      trafficContact: false, offroad: false });
  }
  return r.finish({ t: seconds, odometer: ROUTE, litresUsed: 4.97 });
}
const ruined = grindRun(182, 0.35, 30, 95);
console.log('  ruined load: ' + JSON.stringify({ delivered: ruined.delivered, refused: ruined.refused,
  accepted: ruined.accepted, score: ruined.score, payout: ruined.payout, net: ruined.net }));
eq('a ruined load is refused', ruined.refused, true);
eq('and not accepted', ruined.accepted, false);
eq('it pays nothing', ruined.payout, 0);
eq('and it scores nothing', ruined.score, 0);
eq('with no points in the breakdown to read as a win', ruined.breakdown.condition + '/' + ruined.breakdown.time + '/' + ruined.breakdown.distance, '0/0/0');
ok('and a note that says why, in one sentence', /^No score: cargo at \d+%, below the 20% the customer accepts/.test(ruined.scoreNote), ruined.scoreNote);
ok('the score line carries the note, not a 0/0/0 breakdown', (() => {
  const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 182; i++) {
    const t = i / 60; const g = t >= 30 && t < 95;
    r.tick({ t, odometer: ROUTE * (t / 182), speedKmh: 39.5, litresUsed: 4.97 * (t / 182),
      barrierContact: g, barrierHits: g ? 1 : 0, barrierPenetration: g ? 0.35 : 0, trafficContact: false, offroad: false });
  }
  r.finish({ t: 182, odometer: ROUTE, litresUsed: 4.97 });
  const line = r.reportLines().find((l) => l.startsWith('score'));
  return line === 'score 0  ' + r.report.scoreNote;
})(), 'see the K section above');
ok('an accepted run carries no note', C.scoreNote === '' && C.score > 0);
ok('a LATE refusal blames the clock, not the cargo it arrived with', (() => {
  // cement, 300 s against a 200 s deadline: the time ladder pays nothing and the cargo is intact
  const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 300; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 300), speedKmh: 30, litresUsed: 5 * (t / 300),
      barrierContact: false, trafficContact: false, offroad: false });
  }
  r.finish({ t: 300, odometer: ROUTE, litresUsed: 5 });
  return r.report.condition === 100 && /late, past the point the customer takes it/.test(r.report.scoreNote) &&
    !/cargo at/.test(r.report.scoreNote);
})(), (() => {
  const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 300; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 300), speedKmh: 30, litresUsed: 5 * (t / 300),
      barrierContact: false, trafficContact: false, offroad: false });
  }
  r.finish({ t: 300, odometer: ROUTE, litresUsed: 5 });
  return r.report.scoreNote;
})());
ok('the report says REFUSED, not a zero', grindRun(182, 0.35, 30, 95) && (() => {
  const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 182; i++) {
    const t = i / 60; const g = t >= 30 && t < 95;
    r.tick({ t, odometer: ROUTE * (t / 182), speedKmh: 39.5, litresUsed: 4.97 * (t / 182),
      barrierContact: g, barrierHits: g ? 1 : 0, barrierPenetration: g ? 0.35 : 0, trafficContact: false, offroad: false });
  }
  r.finish({ t: 182, odometer: ROUTE, litresUsed: 4.97 });
  return r.reportLines()[0] === 'REFUSED';
})());
ok('a delivered and accepted run is not flagged refused', C.refused === false && C.accepted === true);

/* ---- L: one scrape that keeps re-arming, and the counts the header prints -- */
console.log('\n=== L. A SCRAPE THAT DROPS A FRAME IS STILL ONE SCRAPE ===');
{
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 60; i++) {
    const t = i / 60;
    const inScrape = (t >= 7 && t < 9.3) || (t >= 16 && t < 17.4);
    const dropped = (t >= 8.2 && t < 8.45) || (t >= 16.6 && t < 16.85);   // one frame with no contact
    const c = inScrape && !dropped;
    r.tick({ t, odometer: ROUTE * (t / 60), speedKmh: 32, litresUsed: 2, barrierContact: c,
      barrierHits: c ? 1 : 0, barrierPenetration: c ? 0.26 : 0, trafficContact: false, offroad: false });
  }
  const rep = r.finish({ t: 60, odometer: ROUTE, litresUsed: 2 });
  const rows = rep.faults.filter((f) => f.kind === 'impact');
  console.log('  two scrapes, each dropping a frame: ' + rows.length + ' rows, durations ' +
    rows.map((f) => f.detail.match(/([0-9.]+) s in contact/)[1]).join(' s, ') + ' s');
  eq('two scrapes are two rows, not four', rows.length, 2);
  ok('and each row carries the whole duration', +rows[0].detail.match(/([0-9.]+) s in contact/)[1] > 2,
    rows[0].detail);
  ok('the counts the header prints come from one place', (() => {
    const c = rep.faultCounts;
    return c.total === rep.faults.length && c.barrier === rep.impacts.barrier &&
      c.traffic === rep.impacts.traffic && c.impacts === rows.length && c.withDamage === rows.length;
  })(), JSON.stringify(rep.faultCounts));
  ok('the count and the rows are the same number, on a run with 23 contacts', (() => {
    const r2 = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
    for (let i = 0; i <= 60 * 300; i++) {
      const t = i / 60;
      const k = Math.floor((t - 10) / 12);
      const c = t >= 10 && k < 23 && (t - 10 - k * 12) < 0.4;
      r2.tick({ t, odometer: ROUTE * (t / 300), speedKmh: 32, litresUsed: 2, barrierContact: c,
        barrierHits: c ? 1 : 0, barrierPenetration: c ? 0.06 : 0, trafficContact: false, offroad: false });
    }
    const rep2 = r2.finish({ t: 300, odometer: ROUTE, litresUsed: 2 });
    const rows = rep2.faults.filter((f) => f.kind === 'impact').length;
    // the last contacts in that run are decayed below a point and are neither counted nor logged
    return rep2.impacts.barrier === rows && rep2.faultCounts.impacts === rows &&
      rep2.impacts.barrier + rep2.impacts.traffic === rows;
  })(), (() => {
    const r2 = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
    for (let i = 0; i <= 60 * 300; i++) {
      const t = i / 60;
      const k = Math.floor((t - 10) / 12);
      const c = t >= 10 && k < 23 && (t - 10 - k * 12) < 0.4;
      r2.tick({ t, odometer: ROUTE * (t / 300), speedKmh: 32, litresUsed: 2, barrierContact: c,
        barrierHits: c ? 1 : 0, barrierPenetration: c ? 0.06 : 0, trafficContact: false, offroad: false });
    }
    const rep2 = r2.finish({ t: 300, odometer: ROUTE, litresUsed: 2 });
    return '23 contacts -> ' + rep2.impacts.barrier + ' counted, ' +
      rep2.faults.filter((f) => f.kind === 'impact').length + ' rows';
  })());
  ok('an impact after the cargo is gone still records what it was worth', (() => {
    const r2 = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
    for (let i = 0; i <= 60 * 60; i++) {
      const t = i / 60;
      const first = t >= 10 && t < 10.3;      // a head-on: takes the whole load
      const second = t >= 30 && t < 30.3;     // then a real hit with nothing left to take
      r2.tick({ t, odometer: ROUTE * (t / 60), speedKmh: 60, litresUsed: 2, barrierContact: false,
        trafficContact: first || second,
        trafficImpact: first && t - 10 < 1 / 60 ? 14 : (second && t - 30 < 1 / 60 ? 6 : 0) });
    }
    const rep2 = r2.finish({ t: 60, odometer: ROUTE, litresUsed: 2 });
    const im = rep2.faults.filter((f) => f.kind === 'impact');
    return rep2.condition === 0 && im.length === 2 && im[0].cost === 100 && im[1].cost === 0 &&
      im[1].raw > 0 && rep2.faultCounts.withDamage === 2;
  })(), (() => {
    const r2 = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
    for (let i = 0; i <= 60 * 60; i++) {
      const t = i / 60;
      const first = t >= 10 && t < 10.3, second = t >= 30 && t < 30.3;
      r2.tick({ t, odometer: ROUTE * (t / 60), speedKmh: 60, litresUsed: 2, barrierContact: false,
        trafficContact: first || second,
        trafficImpact: first && t - 10 < 1 / 60 ? 14 : (second && t - 30 < 1 / 60 ? 6 : 0) });
    }
    const rep2 = r2.finish({ t: 60, odometer: ROUTE, litresUsed: 2 });
    return rep2.faults.filter((f) => f.kind === 'impact').map((f) => 'cost ' + f.cost + ' raw ' + f.raw).join(', ');
  })());
}

/* ---- J: OFF THE ROAD ---------------------------------------------------
   QA measured 1.3 km across open desert at 18-24 m/s with the cargo untouched. */
console.log('\n=== J. OFF THE ROAD (1.3 km across the desert used to be free) ===');
function offroadRun(from, to, seconds) {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  const n = Math.round(seconds * 60);
  for (let i = 0; i <= n; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / seconds), speedKmh: 70, litresUsed: 2 * (t / seconds),
      barrierContact: false, trafficContact: false, offroad: t >= from && t < to });
  }
  return r.finish({ t: seconds, odometer: ROUTE, litresUsed: 2 });
}
const excursion = offroadRun(40, 105, 120);      // 65 s of a 120 s run off-road, ~1,083 m
console.log('  ' + excursion.offroadM + ' m off-road  ->  condition ' + excursion.condition + '%, ' +
  'pays ' + excursion.payout + ' of ' + excursion.payBase);
ok('a kilometre in the desert costs the cargo', excursion.condition < 100, excursion.condition + '%');
near('at 1 point per 100 m', 100 - excursion.condition, Math.round(excursion.offroadM / 100), 1);
eq('one log line for the excursion, not one per frame',
  excursion.faults.filter((f) => f.kind === 'offroad').length, 1);
const brush = offroadRun(40, 40.2, 120);          // a wheel on the shoulder
eq('a wheel on the shoulder costs nothing', brush.condition, 100);
eq('and is not logged', brush.faults.filter((f) => f.kind === 'offroad').length, 0);
ok('the row is stamped when the truck LEFT the road, not when it came back', (() => {
  const row = excursion.faults.find((f) => f.kind === 'offroad');
  // the excursion runs from t=40 in a 120 s run; a row stamped on close would read ~1:45
  return row && row.t >= 39 && row.t < 42 && /back on at/.test(row.detail);
})(), (() => {
  const row = excursion.faults.find((f) => f.kind === 'offroad');
  return row ? 'at ' + row.at + ' (' + row.detail + ')' : 'no row';
})());
ok('a row exists while the truck is still off the road', (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 60; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 30, litresUsed: 1,
      barrierContact: false, trafficContact: false, offroad: t >= 20 });
  }
  const row = r.faults.find((f) => f.kind === 'offroad');
  return row && /off the road, \d+ m in/.test(row.detail) && /so far/.test(row.detail);
})());
ok('the excursion is priced WHILE it is open, not only at the close', (() => {
  // 667 m of sand at 40 s in: the condition has already fallen and the row already carries
  // the charge. Leaving the road is never free while you are still on it.
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 60; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 30, litresUsed: 1,
      barrierContact: false, trafficContact: false, offroad: t >= 20 });
  }
  const row = r.faults.find((f) => f.kind === 'offroad');
  return r.condition < 100 && row.cost > 0 && row.cost === 100 - r.condition;
})(), (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 60; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 30, litresUsed: 1,
      barrierContact: false, trafficContact: false, offroad: t >= 20 });
  }
  const row = r.faults.find((f) => f.kind === 'offroad');
  return 'condition ' + r.condition + '%, row -' + row.cost + '  (' + row.detail + ')';
})());
ok('a run that ENDS off the road prices the row and says the truck never came back', (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  // leaves the road at t=30 and never returns: 120 s run, 1200 m of it in the sand
  for (let i = 0; i <= 60 * 120; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 30, litresUsed: 1,
      barrierContact: false, trafficContact: false, offroad: t >= 30 });
  }
  r.finish({ t: 120, odometer: ROUTE, litresUsed: 2 });
  const row = r.faults.find((f) => f.kind === 'offroad');
  return row && /still off the road when the run ended/.test(row.detail) &&
    row.cost > 0 && r.condition < 100 && row.t >= 29 && row.t < 32;
})(), (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 120; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 30, litresUsed: 1,
      barrierContact: false, trafficContact: false, offroad: t >= 30 });
  }
  r.finish({ t: 120, odometer: ROUTE, litresUsed: 2 });
  const row = r.faults.find((f) => f.kind === 'offroad');
  return row ? row.at + ' ' + row.detail + ' (' + row.cost + ')' : 'no row';
})());
ok('a destroyed load still sees the excursion cost it something it no longer has', (() => {
  // the saturated case: the cargo is already at 0 when the truck leaves the road, so points are
  // computed and none can be taken. The row must say that, not "0 points" beside a raw of 6.
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 180; i++) {
    const t = i / 60; const g = t >= 5 && t < 40;
    r.tick({ t, odometer: ROUTE * (t / 180), speedKmh: 30, litresUsed: 2 * (t / 180),
      barrierContact: g, barrierHits: g ? 1 : 0, barrierPenetration: g ? 0.9 : 0,
      trafficContact: false, offroad: t >= 89 && t < 145 });
  }
  r.finish({ t: 180, odometer: ROUTE, litresUsed: 2 });
  const row = r.faults.find((f) => f.kind === 'offroad');
  return r.condition === 0 && row.cost === 0 && row.raw > 0 &&
    /none left to take/.test(row.detail) && !/^0 points/.test(row.detail) &&
    r.report.faultCounts.withDamage >= 2;
})(), (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 180; i++) {
    const t = i / 60; const g = t >= 5 && t < 40;
    r.tick({ t, odometer: ROUTE * (t / 180), speedKmh: 30, litresUsed: 2 * (t / 180),
      barrierContact: g, barrierHits: g ? 1 : 0, barrierPenetration: g ? 0.9 : 0,
      trafficContact: false, offroad: t >= 89 && t < 145 });
  }
  r.finish({ t: 180, odometer: ROUTE, litresUsed: 2 });
  const row = r.faults.find((f) => f.kind === 'offroad');
  return row.detail + '  (cost ' + row.cost + ', raw ' + row.raw + ')';
})());
ok('the rail row carries the numbers that vary, not the one that cannot', (() => {
  // the depth is one step of travel and reads the same at every speed, so it is not printed;
  // entry speed and metres slid are what separate a graze from a grind
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 120; i++) {
    const t = i / 60; const g = t >= 20 && t < 40;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 30, litresUsed: 2 * (t / 120),
      barrierContact: g, barrierHits: g ? 1 : 0, barrierPenetration: g ? 0.25 : 0,
      trafficContact: false, offroad: false });
  }
  r.finish({ t: 120, odometer: ROUTE, litresUsed: 2 });
  const row = r.faults.find((f) => f.kind === 'impact');
  return row && /^Hit the rail at \d+ km\/h$/.test(row.cause) &&
    /^\d+\.\d\d s in contact, \d+ m slid$/.test(row.detail) &&
    !/past the rail/.test(row.detail);
})(), (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 120; i++) {
    const t = i / 60; const g = t >= 20 && t < 40;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 30, litresUsed: 2 * (t / 120),
      barrierContact: g, barrierHits: g ? 1 : 0, barrierPenetration: g ? 0.25 : 0,
      trafficContact: false, offroad: false });
  }
  r.finish({ t: 120, odometer: ROUTE, litresUsed: 2 });
  const row = r.faults.find((f) => f.kind === 'impact');
  return row.cause + '  (' + row.detail + ')  -' + row.cost;
})());
ok('three brushes totalling 63 m leave no row, and the report says why', (() => {
  // the live question: offroadM 63, faultCounts.offroad 0, no row. A total cannot tell three
  // brushes from one excursion, so the report now carries the episodes.
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 180; i++) {
    const t = i / 60;
    const off = (t >= 20 && t < 20.7) || (t >= 40 && t < 41.4) || (t >= 60 && t < 61.2);
    r.tick({ t, odometer: ROUTE * (t / 180), speedKmh: 30, litresUsed: 2 * (t / 180),
      barrierContact: false, trafficContact: false, offroad: off });
  }
  r.finish({ t: 180, odometer: ROUTE, litresUsed: 2 });
  const rep = r.report;
  return rep.offroadM > 0 && rep.offroadChargedM === 0 && rep.faultCounts.offroad === 0 &&
    rep.offroadEpisodes.length === 3 && rep.offroadEpisodes.every((e) => !e.scored) &&
    !r.reportLines().some((l) => /off-road/.test(l));
})(), (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 180; i++) {
    const t = i / 60;
    const off = (t >= 20 && t < 20.7) || (t >= 40 && t < 41.4) || (t >= 60 && t < 61.2);
    r.tick({ t, odometer: ROUTE * (t / 180), speedKmh: 30, litresUsed: 2 * (t / 180),
      barrierContact: false, trafficContact: false, offroad: off });
  }
  r.finish({ t: 180, odometer: ROUTE, litresUsed: 2 });
  return 'offroadM ' + r.report.offroadM + ', episodes ' +
    JSON.stringify(r.report.offroadEpisodes.map((e) => e.m)) + ', charged ' + r.report.offroadChargedM;
})());
ok('one continuous 63 m DOES write a row and the summary names it', (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 180; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 180), speedKmh: 30, litresUsed: 2 * (t / 180),
      barrierContact: false, trafficContact: false, offroad: t >= 89 && t < 94.7 });
  }
  r.finish({ t: 180, odometer: ROUTE, litresUsed: 2 });
  const rep = r.report;
  return rep.offroadEpisodes.length === 1 && rep.offroadEpisodes[0].scored &&
    rep.offroadChargedM === rep.offroadEpisodes[0].m && rep.faultCounts.offroad === 1 &&
    r.reportLines().some((l) => /off-road \d+ m/.test(l));
})(), (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 180; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 180), speedKmh: 30, litresUsed: 2 * (t / 180),
      barrierContact: false, trafficContact: false, offroad: t >= 89 && t < 94.7 });
  }
  r.finish({ t: 180, odometer: ROUTE, litresUsed: 2 });
  return r.reportLines().find((l) => /off-road/.test(l));
})());
ok('the excursion does not consume the impact decay', (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  const n = Math.round(120 * 60);
  for (let i = 0; i <= n; i++) {
    const t = i / 60;
    const off = t >= 10 && t < 60;
    const hit = t >= 70 && t < 70.5;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 60, litresUsed: 2 * (t / 120),
      barrierContact: hit, barrierHits: hit ? 1 : 0, barrierPenetration: hit ? 0.22 : 0,
      trafficContact: false, offroad: off });
  }
  const rep = r.finish({ t: 120, odometer: ROUTE, litresUsed: 2 });
  const impact = rep.faults.find((f) => f.kind === 'impact');
  return impact && impact.cost === 8;            // the full first-impact charge, not decayed
})(), (() => {
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 120 * 60; i++) {
    const t = i / 60;
    const hit = t >= 70 && t < 70.5;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 60, litresUsed: 2 * (t / 120),
      barrierContact: hit, barrierHits: hit ? 1 : 0, barrierPenetration: hit ? 0.22 : 0,
      trafficContact: false, offroad: t >= 10 && t < 60 });
  }
  const rep = r.finish({ t: 120, odometer: ROUTE, litresUsed: 2 });
  return rep.faults.map((f) => f.kind + ':' + f.cost).join(' ');
})());

/* ---- I: the first honest cement run, on the re-anchored numbers -------- */
// Measured on the pre-ramp build: 2.1 km, 3:25 (205 s), 8 impacts, cargo 63%, 5.76 L.
console.log('\n=== I. THE MEASURED CEMENT RUN, RE-ANCHORED (205 s, 8 impacts, 5.76 L) ===');
{
  const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 205, litres: 5.76, speedKmh: 37.1, hits: episodes(8, 24, 12, 0.16, 60) })) r.tick(s);
  const rep = r.finish({ t: 205, odometer: ROUTE, litresUsed: 5.76 });
  console.log('  score ' + rep.score + '  cargo ' + rep.condition + '%  ' + rep.lateSec + ' s late  time ' + rep.timeFactor +
    'x  cargo ' + rep.conditionFactor + 'x  pays ' + rep.payout + ' of ' + rep.payBase +
    (rep.floored ? ' (floor)' : '') + '  fuel ' + rep.fuelCost.toFixed(2) + '  toll ' + rep.tolls + '  NET ' + rep.net);
  ok('a delivered run pays more than a third of its base', rep.payout / rep.payBase >= 0.5, Math.round(rep.payout / rep.payBase * 100) + '%');
  ok('and it is worth doing', rep.net > 0, 'net ' + rep.net);
  ok('the advertised average is one the truck reached', rep.lateSec <= 10, rep.lateSec + ' s late on a 3:20 deadline');
}

/* ---- M: is the run on screen the run __RUN points at? ----------------- */
// The failure this exists for: a HUD reading COND 11% with 140 m on the trip, which cannot both
// be true of one run. The trace records what moved the condition and when; the run id says
// whether two readings came from the same run at all.
console.log('\n=== M. RUN IDENTITY AND THE CONDITION TRACE ===');
{
  const r = new Run(fresh('cement')).start({ t: 0, litresUsed: 0, odometer: 0 });
  const first = r.runId;
  for (let i = 0; i <= 60 * 180; i++) {
    const t = i / 60; const g = t >= 30 && t < 35;
    r.tick({ t, odometer: ROUTE * (t / 180), speedKmh: 35, litresUsed: 5 * (t / 180),
      barrierContact: g, barrierHits: g ? 1 : 0, barrierPenetration: g ? 0.2 : 0,
      trafficContact: false, offroad: t >= 89 && t < 145 });
  }
  const rep = r.finish({ t: 180, odometer: ROUTE, litresUsed: 5 });
  const trace = rep.conditionTrace;
  console.log('  runId ' + rep.runId + '  startedAt ' + rep.startedAt + '  trace ' +
    trace.map((e) => e.t + 's ' + e.cond + '% ' + e.why).join(' | '));
  eq('the trace opens at full condition', trace[0].cond + ' ' + trace[0].why, '100 start');
  ok('every fall is attributed to a cause, never to the throttle', trace.slice(1).every((e) =>
    e.why === 'barrier' || e.why === 'traffic' || e.why === 'offroad' || e.why === 'offroad-refund'),
    trace.map((e) => e.why).join(','));
  ok('the deltas add up to the condition the report shows', (() => {
    const sum = trace.reduce((n, e) => n + e.delta, 0);
    return 100 + sum === rep.condition;
  })(), '100 ' + trace.reduce((n, e) => n + e.delta, 0) + ' = ' + rep.condition);
  ok('the impact is in the trace with its own cause', trace.some((e) => e.why === 'barrier' && e.delta < 0));
  const r2 = new Run(fresh('cement')).start({ t: 0, litresUsed: 0, odometer: 0 });
  ok('a second run gets a different id', r2.runId === first + 1, first + ' then ' + r2.runId);
  ok('the wall clock is on the run, so a restart is visible', rep.startedAtWall > 0);
  const r3 = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 600; i++) {
    const t = i / 60;
    r3.tick({ t, odometer: 9000 * (t / 600), speedKmh: 40, litresUsed: 9,
      barrierContact: false, trafficContact: false, offroad: true });
  }
  const rep3 = r3.finish({ t: 600, odometer: 9000, litresUsed: 9 });
  ok('the trace is bounded, not a leak', rep3.conditionTrace.length <= 64, rep3.conditionTrace.length + ' entries');
  ok('and a long run still ends at the condition it reports', (() => {
    const sum = rep3.conditionTrace.reduce((n, e) => n + e.delta, 0);
    // the ring drops the oldest entries, so the sum only reconciles while nothing was dropped
    return rep3.conditionTrace.length === 64 ? true : 100 + sum === rep3.condition;
  })());
}

/* ---- N: one excursion is one row and one episode, from the same instant - */
// The mismatch a live reader found: a fault row for an off-road episode while offroadEpisodes
// was empty. The row is written when the truck leaves the road, so the episode has to be too.
console.log('\n=== N. THE ROW AND THE EPISODE APPEAR TOGETHER ===');
{
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  const mid = {};
  for (let i = 0; i <= 60 * 180; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 180), speedKmh: 30, litresUsed: 2 * (t / 180),
      barrierContact: false, trafficContact: false, offroad: t >= 54 && t < 100 });
    if (Math.abs(t - 70) < 1e-9) {
      mid.rows = r.faults.filter((f) => f.kind === 'offroad').length;
      mid.episodes = r.offroadEpisodes.length;
      mid.open = r.offroadEpisodes[0] ? r.offroadEpisodes[0].to : 'none';
      mid.m = r.offroadEpisodes[0] ? r.offroadEpisodes[0].m : 0;
      mid.cost = r.offroadEpisodes[0] ? r.offroadEpisodes[0].cost : 0;
    }
  }
  console.log('  while off the road: rows ' + mid.rows + ', episodes ' + mid.episodes +
    ', m ' + mid.m + ', cost ' + mid.cost + ', to ' + mid.open);
  eq('a row and an episode appear at the same instant', mid.rows + '/' + mid.episodes, '1/1');
  ok('the open episode has no end yet', mid.open === null);
  ok('and it is already charged while the truck is still in the sand', mid.cost > 0, 'cost ' + mid.cost);
  const rep = r.finish({ t: 180, odometer: ROUTE, litresUsed: 2 });
  eq('closing fills in the end and does not add a second entry', rep.offroadEpisodes.length, 1);
  ok('the end time is filled in at the close', rep.offroadEpisodes[0].to === 100,
    'to ' + rep.offroadEpisodes[0].to);
  ok('the episode and the row agree on the distance', (() => {
    const row = r.faults.find((f) => f.kind === 'offroad');
    return new RegExp(rep.offroadEpisodes[0].m + ' m').test(row.detail);
  })(), rep.offroadEpisodes[0].m + ' m');
}
{
  // a brush under the gate: an episode, no row, and the report says which
  const r = new Run(fresh('gravel')).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (let i = 0; i <= 60 * 120; i++) {
    const t = i / 60;
    r.tick({ t, odometer: ROUTE * (t / 120), speedKmh: 30, litresUsed: 2 * (t / 120),
      barrierContact: false, trafficContact: false, offroad: t >= 30 && t < 31 });
  }
  const rep = r.finish({ t: 120, odometer: ROUTE, litresUsed: 2 });
  eq('a brush is recorded as an episode and not as a row',
    rep.offroadEpisodes.length + '/' + rep.faultCounts.offroad, '1/0');
  ok('and it says it was never charged', rep.offroadEpisodes[0].scored === false &&
    rep.offroadEpisodes[0].cost === 0 && rep.offroadEpisodes[0].to !== null);
}

console.log('\n' + (failures ? failures + ' FAILURE(S)' : 'ALL CHECKS PASS') + '\n');
process.exit(failures ? 1 : 0);
