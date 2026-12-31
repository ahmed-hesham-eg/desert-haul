/* ==========================================================================
   Desert Haul — the job board (game loop 3.1)

   A job is a pay figure, a cargo weight and a deadline. Three of them ship
   here, and they differ in all three on purpose: the point of the board is
   that two jobs driven the same way end with visibly different net margins,
   which is what makes the choice before a run a decision instead of a click.

   WHAT IS AUTHORED AND WHAT IS MEASURED, because this project has been burned
   once by a garage full of invented figures:
     - authored (a job board needs numbers, and nothing in the build supplies
       them): pay, cargo name, weight, target speed, toll, fragility.
     - measured from the build at run time (run.js): distance, the run clock,
       fuel actually burnt, every impact and its severity.
   The deadline is not a free-floating number either: it is the time the
   build's own route takes at the job's target average speed, computed from
   the route length the caller passes in (ROAD_LEN from world.js). Change the
   road and the deadlines move with it instead of silently going wrong.

   No imports, no DOM, no THREE: this file is plain data plus two small
   functions, so the smoke test can load it on its own.
   ========================================================================== */

// The route the deadlines are computed against when the caller does not pass
// the build's own ROAD_LEN. 2,003 m is the length world.js builds today.
export const JOB_DEFAULTS = { routeLengthM: 2003 };

// THE UNIT IS THE GAME'S OWN CREDITS. Not EGP, not dollars, not any real
// currency: a job board needs a pay figure and this build has no economy to
// take one from, so the numbers are authored design data and are labelled as
// credits wherever they are shown.
//
// THE PAY SCALE IS SET AGAINST THE MEASURED FUEL BILL, not against a real
// currency and not against an estimate. The first played run on the live build
// burnt 6.49 L over this route - full throttle, top 68 km/h, 3:57 - and at 3.6
// credits a litre that is 23.38 credits, 11.7 percent of the cheapest job's
// pay. A gentle run burns about a third of that, so diesel lands between 4 and
// 12 percent of the pay depending on the right foot: a cost the player feels,
// and one that rewards driving smoothly twice over.
//
// The earlier scale (pay 480-820 at 1.45 a litre) put diesel at half a percent
// of the payout, and the pass before this one (pay 60-96) was tuned on a 2.1 L
// assumption the build then contradicted by a factor of three.
//
// targetKmh is the average speed the deadline assumes over the whole route.
// 36 km/h is a relaxed run; 52 km/h means holding most of the road near the
// truck's comfortable top speed, which is why that job pays the most.
export const JOBS = [
  {
    id: 'gravel',
    title: 'Bagged gravel',
    cargo: 'bagged gravel',
    weightT: 22,
    pay: 200,
    targetKmh: 36,
    toll: 0,
    // how much of an impact the cargo passes on. Gravel in bags barely cares.
    fragility: 0.8,
    note: 'Loose deadline, lowest pay. The job you take when the load is heavy.',
  },
  {
    id: 'water',
    title: 'Water tanks',
    cargo: 'water tanks',
    weightT: 16,
    pay: 260,
    targetKmh: 44,
    toll: 0,
    fragility: 1.0,
    note: 'Middle weight, middle deadline, no toll. The honest run.',
  },
  {
    id: 'cement',
    title: 'Cement pallets',
    cargo: 'cement pallets',
    weightT: 26,
    pay: 320,
    targetKmh: 52,
    toll: 48,
    // pallets are the fragile one: the same jolt costs this cargo more.
    fragility: 1.2,
    note: 'Heaviest, tightest, and the only route with a toll. Pays the most and punishes a bad line.',
  },
];

// seconds the route takes at a steady average speed
export function deadlineFor(routeM, targetKmh) {
  const m = Number(routeM), k = Number(targetKmh);
  if (!isFinite(m) || !isFinite(k) || m <= 0 || k <= 0) return null;
  return Math.round(m / (k / 3.6));
}

// The board. offer() hands the three jobs over with their deadline already
// computed for the route the game is actually driving; accept() fixes one for
// the run and returns it (or null for an unknown id, so a bad button cannot
// start a run with no job).
export class JobBoard {
  constructor(opts = {}) {
    const o = opts || {};
    this.routeLengthM = Number(o.routeLengthM) > 0 ? Number(o.routeLengthM) : JOB_DEFAULTS.routeLengthM;
    this.jobs = Array.isArray(o.jobs) ? o.jobs : JOBS;
    this.current = null;
  }

  // one job, with everything the HUD and the end screen need already resolved
  describe(job) {
    const j = job || {};
    const deadlineSec = isFinite(j.deadlineSec) ? Math.round(j.deadlineSec) : deadlineFor(this.routeLengthM, j.targetKmh);
    return {
      id: j.id,
      title: j.title,
      cargo: j.cargo || j.title,
      weightT: j.weightT,
      pay: j.pay,
      targetKmh: j.targetKmh,
      toll: isFinite(j.toll) ? j.toll : 0,
      fragility: isFinite(j.fragility) ? j.fragility : 1,
      note: j.note || '',
      routeM: this.routeLengthM,
      deadlineSec,
      // what the job is worth per tonne, so a player can see why the heavy
      // tight job pays more than the light loose one. One decimal, because the
      // three jobs round to 3 / 5 / 4 as integers and that hides the whole point.
      payPerTonne: j.weightT > 0 ? Math.round((j.pay / j.weightT) * 10) / 10 : null,
    };
  }

  offer() { return this.jobs.map((j) => this.describe(j)); }

  accept(id) {
    const j = this.jobs.find((x) => x && x.id === id);
    if (!j) { this.current = null; return null; }
    this.current = this.describe(j);
    return this.current;
  }

  reset() { this.current = null; }
}
