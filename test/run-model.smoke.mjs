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
   The sample shape is exactly what main.js can hand over from __STATS and the
   truck: t = simSeconds, odometer, speedKmh, litresUsed, and the four
   collision fields the resolvers already write.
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

/* ---- a scripted drive ----------------------------------------------------
   metres and seconds are the whole route and the run's length; `hits` injects
   collision state at given times. Sample rate 60 Hz, like the build's frames. */
function drive({ metres, seconds, litres, hits = [] }) {
  const out = [];
  const n = Math.round(seconds * 60);
  for (let i = 0; i <= n; i++) {
    const t = i / 60;
    const frac = t / seconds;
    const s = {
      t,
      odometer: +(metres * frac).toFixed(3),
      speedKmh: +(3.6 * metres / seconds).toFixed(2),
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

const ROUTE = 2003;
const board = new JobBoard({ routeLengthM: ROUTE });

console.log('\n=== 3.1 JOB BOARD ===');
const offers = board.offer();
eq('three jobs offered', offers.length, 3);
for (const j of offers) {
  console.log('  job ' + j.id.padEnd(7) + ' ' + String(j.weightT).padStart(3) + ' t  pay ' + String(j.pay).padStart(4) +
    '  deadline ' + formatClock(j.deadlineSec).padStart(5) + '  (' + j.targetKmh + ' km/h avg)  toll ' + j.toll +
    '  pay/t ' + j.payPerTonne);
}
eq('gravel deadline (2003 m @ 36 km/h)', offers[0].deadlineSec, 200);
eq('water deadline (2003 m @ 44 km/h)', offers[1].deadlineSec, 164);
eq('cement deadline (2003 m @ 52 km/h)', offers[2].deadlineSec, 139);
eq('deadline helper is the same sum', deadlineFor(ROUTE, 44), 164);
eq('unknown id accepts nothing', board.accept('nope'), null);
ok('accept returns the described job', board.accept('water') !== null && board.current.id === 'water');

/* ---- A: a clean run, on time ------------------------------------------- */
console.log('\n=== A. CLEAN RUN (water tanks, 164 s, no contact) ===');
const cleanJob = new JobBoard({ routeLengthM: ROUTE }).accept('water');
const clean = new Run(cleanJob).start({ t: 0, litresUsed: 0, odometer: 0 });
for (const s of drive({ metres: ROUTE, seconds: 164, litres: 2.1 })) clean.tick(s);
const A = clean.finish({ t: 164, odometer: ROUTE, litresUsed: 2.1 });
console.log('  score ' + A.score + '  condition ' + A.condition + '%  payout ' + A.payout +
  '  fuel ' + A.fuelUsedL + ' L = ' + A.fuelCost + '  net ' + A.net);
console.log('  faults (' + A.faults.length + '):\n' + clean.faultLogText().split('\n').map((l) => '    ' + l).join('\n'));
eq('clean condition', A.condition, 100);
eq('clean score (full marks)', A.score, 1000);
eq('clean breakdown', A.breakdown.condition + '/' + A.breakdown.time + '/' + A.breakdown.distance, '500/300/200');
eq('clean delivered', A.delivered, true);
eq('clean payout is the full pay', A.payout, 78);
near('clean fuel used', A.fuelUsedL, 2.1, 0.001);
near('clean fuel cost', A.fuelCost, 7.56, 0.001);
near('clean fuel share of pay', A.fuelSharePct, 9.7, 0.05);
near('clean net', A.net, 70.44, 0.001);
eq('clean log has 2 entries (start, delivery)', A.faults.length, 2);
ok('clean log has no impact', !A.faults.some((f) => f.kind === 'impact'));

/* ---- B: the same job driven badly -------------------------------------- */
console.log('\n=== B. CRASH RUN (same job: rail at 58 km/h + a car + late) ===');
const crashJob = new JobBoard({ routeLengthM: ROUTE }).accept('water');
const crash = new Run(crashJob).start({ t: 0, litresUsed: 0, odometer: 0 });
for (const s of drive({
  metres: ROUTE, seconds: 185, litres: 2.4,
  hits: [
    { kind: 'barrier', from: 60, to: 60.5, depth: 0.42, speedKmh: 58 },
    { kind: 'traffic', from: 110, to: 110.2, dv: 0.9 },
  ],
})) crash.tick(s);
const B = crash.finish({ t: 185, odometer: ROUTE, litresUsed: 2.4 });
console.log('  score ' + B.score + '  condition ' + B.condition + '%  payout ' + B.payout +
  '  (time ' + B.timeFactor + 'x, cargo ' + B.conditionFactor + 'x)  net ' + B.net +
  '  fuel share ' + B.fuelSharePct + '%');
console.log('  faults (' + B.faults.length + '):\n' + crash.faultLogText().split('\n').map((l) => '    ' + l).join('\n'));
eq('rail damage (0.42 m at 58 km/h)', 100 - B.condition, 27);
eq('one scored barrier event', B.impacts.barrier, 1);
eq('one scored traffic event', B.impacts.traffic, 1);
eq('crash condition', B.condition, 73);
eq('crash score', B.score, 788);
eq('late 21 s of 164 = 13 percent -> 0.6x pay', B.timeFactor, 0.6);
eq('cargo at 73 percent -> 0.85x pay', B.conditionFactor, 0.85);
eq('crash payout', B.payout, 40);
near('crash net', B.net, 31.36, 0.001);
eq('crash log has 5 entries (start, 2 impacts, deadline, delivery)', B.faults.length, 5);
ok('deadline line is in the log', B.faults.some((f) => f.kind === 'deadline'));
ok('the two logs are visibly different', crash.faultLogText() !== clean.faultLogText());
ok('score dropped by 212 for the same route', A.score - B.score === 212);
ok('a nudge below 0.05 m/s is not scored', (() => {
  const r = new Run(new JobBoard({ routeLengthM: ROUTE }).accept('water')).start({ t: 0, litresUsed: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 164, litres: 2, hits: [{ kind: 'traffic', from: 40, to: 40.1, dv: 0.02 }] })) r.tick(s);
  return r.finish({ t: 164, odometer: ROUTE, litresUsed: 2 }).impacts.traffic === 0;
})());

/* ---- C: three jobs, three paces ---------------------------------------- */
// The economy's whole claim is that the best job depends on how fast you can
// actually drive. Three paces, the same route, the same 2.1 L: the ranking has
// to change every time, and it has to change for the authored reasons (pay,
// toll, and the deadline each job sets) rather than by luck.
console.log('\n=== C. THREE JOBS AT THREE PACES (3.4 net margin) ===');
function driveJob(id, seconds, litres) {
  const job = new JobBoard({ routeLengthM: ROUTE }).accept(id);
  const r = new Run(job).start({ t: 0, litresUsed: 0, odometer: 0 });
  for (const s of drive({ metres: ROUTE, seconds, litres })) r.tick(s);
  return r.finish({ t: seconds, odometer: ROUTE, litresUsed: litres });
}
const IDS = ['gravel', 'water', 'cement'];
const paces = [
  { name: 'fast  139 s', seconds: 139, want: ['cement', 'water', 'gravel'] },
  { name: 'middle 164 s', seconds: 164, want: ['water', 'gravel', 'cement'] },
  { name: 'slow  185 s', seconds: 185, want: ['gravel', 'water', 'cement'] },
];
const runs = {};
for (const pace of paces) {
  const reps = IDS.map((id) => driveJob(id, pace.seconds, 2.1));
  const order = reps.slice().sort((a, b) => b.net - a.net).map((r) => r.job);
  runs[pace.name] = reps;
  console.log('  ' + pace.name);
  for (const r of reps) {
    console.log('    ' + r.job.padEnd(7) + ' pay ' + String(r.payBase).padStart(3) +
      ' x' + r.timeFactor + ' = ' + String(r.payout).padStart(3) +
      '  - fuel ' + r.fuelCost.toFixed(2) + ' (' + r.fuelSharePct + '%) - toll ' + String(r.tolls).padStart(2) +
      '  = NET ' + String(r.net).padStart(7) + (r.lateSec ? '   ' + r.lateSec + ' s late' : '   on time'));
  }
  ok('ranking at ' + pace.name, order.join(',') === pace.want.join(','), order.join(' > '));
}
const fast = runs['fast  139 s'];
eq('the tolled job wins when it is driven to its deadline', fast[2].net > fast[1].net, true);
eq('and it loses when driven at the middle pace', runs['middle 164 s'][2].net < runs['middle 164 s'][1].net, true);
eq('and it costs money when it is driven slowly', runs['slow  185 s'][2].net < 0, true);
eq('no two paces rank the three jobs the same', new Set(paces.map((p) => p.want.join(','))).size, 3);
near('gravel diesel share of its pay', fast[0].fuelSharePct, 12.6, 0.05);
near('water diesel share of its pay', fast[1].fuelSharePct, 9.7, 0.05);
near('cement diesel share of its pay', fast[2].fuelSharePct, 7.9, 0.05);
near('cement running cost with the toll', (fast[2].fuelCost + fast[2].tolls) / fast[2].payBase * 100, 20.375, 0.001);
ok('every pace leaves three different margins',
  paces.every((p) => new Set(runs[p.name].map((r) => r.net)).size === 3));

/* ---- D: inputs that are named, not invented ---------------------------- */
console.log('\n=== D. NAMED INPUTS ===');
eq('fuel price default is authored and stated', RUN_DEFAULTS.fuelPricePerL, 3.6);
eq('tolls default to the job own toll', fast[2].tolls, 12);
ok('a toll override is honoured', (() => {
  const job = new JobBoard({ routeLengthM: ROUTE }).accept('cement');
  const r = new Run(job, { tollsPaid: 0 }).start({ t: 0, litresUsed: 0 });
  for (const s of drive({ metres: ROUTE, seconds: 139, litres: 2 })) r.tick(s);
  return r.finish({ t: 139, odometer: ROUTE, litresUsed: 2 }).tolls === 0;
})());
ok('the report is plain JSON and survives a round trip', (() => {
  const back = JSON.parse(JSON.stringify(B));
  return back.score === 788 && back.faults.length === 5 && back.faults[1].cause.includes('rail') && back.fuelSharePct > 0;
})());

console.log('\n' + (failures ? failures + ' FAILURE(S)' : 'ALL CHECKS PASS') + '\n');
process.exit(failures ? 1 : 0);
