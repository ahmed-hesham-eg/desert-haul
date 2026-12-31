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
eq('water deadline (2000 m @ 36 km/h + standing start)', offers[1].deadlineSec, 210);
eq('cement deadline (2000 m @ 44 km/h + standing start)', offers[2].deadlineSec, 176);
eq('deadline helper is the same sum', deadlineFor(ROUTE, 36), 210);
eq('the standing start is in the deadline', deadlineFor(ROUTE, 36) - Math.round(ROUTE / 10), 10);
eq('and it scales with the target speed', deadlineFor(ROUTE, 44) - Math.round(ROUTE / (44 / 3.6)), 12);
eq('unknown id accepts nothing', board.accept('nope'), null);
ok('accept returns the described job', board.accept('water') !== null && board.current.id === 'water');

/* ---- A: a clean run, on time ------------------------------------------- */
console.log('\n=== A. CLEAN RUN (water tanks, 210 s = its deadline, no contact) ===');
const clean = new Run(fresh('water')).start({ t: 0, litresUsed: 0, odometer: 0 });
for (const s of drive({ metres: ROUTE, seconds: 210, litres: 2.1 })) clean.tick(s);
const A = clean.finish({ t: 210, odometer: ROUTE, litresUsed: 2.1 });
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
  metres: ROUTE, seconds: 240, litres: 2.4,
  hits: [
    { kind: 'barrier', from: 60, to: 60.5, depth: 0.42, speedKmh: 58 },
    { kind: 'traffic', from: 110, to: 110.2, dv: 0.9 },
  ],
})) crash.tick(s);
const B = crash.finish({ t: 240, odometer: ROUTE, litresUsed: 2.4 });
console.log('  score ' + B.score + '  condition ' + B.condition + '%  payout ' + B.payout +
  '  (time ' + B.timeFactor + 'x, cargo ' + B.conditionFactor + 'x)  net ' + B.net);
console.log('  faults (' + B.faults.length + '):\n' + crash.faultLogText().split('\n').map((l) => '    ' + l).join('\n'));
eq('two impacts scored, one each', B.impacts.barrier + '/' + B.impacts.traffic, '1/1');
eq('rail 16 + car 9 with the decay', 100 - B.condition, 25);
eq('crash condition', B.condition, 75);
eq('crash score', B.score, 789);
eq('late 30 s of 210 = 14 percent -> 0.6x pay', B.timeFactor, 0.6);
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
  return m.status.includes('0:76') === false && m.status.includes('1:16');   // 176 - 100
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
eq('without the hold window, 1 s of rail is 30 impacts', oldWay.impacts.barrier, 30);
eq('with it, 1 s of rail is one impact', newWay.impacts.barrier, 1);
eq('and it costs one impact worth of damage, not thirty', 100 - newWay.condition, 7);
ok('the hold window is what fixed it, not a change of coefficients', newWay.condition > oldWay.condition);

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
  { name: 'fast   176 s (cement deadline)', seconds: 176, want: ['cement', 'water', 'gravel'] },
  { name: 'middle 210 s (water deadline) ', seconds: 210, want: ['water', 'gravel', 'cement'] },
  { name: 'slow   237 s (the measured run)', seconds: 237, want: ['gravel', 'water', 'cement'] },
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
const fast = atPace['fast   176 s (cement deadline)'];
const middle = atPace['middle 210 s (water deadline) '];
ok('the tolled job wins when it is driven to its deadline', fast[2].net > fast[1].net,
  fast[2].net + ' vs ' + fast[1].net);
ok('and it loses when driven at the middle pace', middle[2].net < middle[1].net,
  middle[2].net + ' vs ' + middle[1].net);
ok('and it costs money when it is driven slowly', atPace['slow   237 s (the measured run)'][2].net < 0);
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

console.log('\n' + (failures ? failures + ' FAILURE(S)' : 'ALL CHECKS PASS') + '\n');
process.exit(failures ? 1 : 0);
