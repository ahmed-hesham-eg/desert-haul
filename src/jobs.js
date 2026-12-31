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
// the build's own ROAD_LEN. world.js exports ROAD_LEN = 2000 and main.js
// finishes the run at truck.distance >= ROAD_LEN - 1, so 2,000 m of arc is the
// finish line. The truck's ODOMETER reads 2,090-2,120 m at the end because it
// counts every metre driven, including the wobble and the stops; a deadline is
// measured on the route, not on the wobble.
export const JOB_DEFAULTS = { routeLengthM: 2000, launchAccel: 0.5 };

// THE UNIT IS THE GAME'S OWN CREDITS. Not EGP, not dollars, not any real
// currency: a job board needs a pay figure and this build has no economy to
// take one from, so the numbers are authored design data and are labelled as
// credits wherever they are shown.
//
// THE PAY SCALE IS SET AGAINST THE MEASURED FUEL BILL, not against a real
// currency and not against an estimate. Two runs have been measured on the live
// build over this 2,003 m route:
//   gentle, 4:36, 27.6 km/h average, top 48 km/h   4.78 L
//   hard,   3:57, 32.2 km/h average, top 68 km/h   6.49 L
// At 3.6 credits a litre that is 17.21 and 23.36 credits, so diesel runs from
// 11.9 to 16.1 percent of the cheapest job's pay: a cost the player feels, and
// one that punishes a heavy right foot on top of the impacts it causes. The pay
// scale is anchored on the GENTLE burn (4.78 L = 11.9 percent), because that is
// the ordinary run the economy has to be fair to; the hard burn is what a bad
// drive costs on top.
//
// Two earlier scales were wrong and both for the same reason - they were tuned
// on a number nobody had measured: 480-820 credits at 1.45 a litre put diesel at
// half a percent of the payout, and 60-96 was anchored on a 2.1 L guess that the
// build then contradicted by more than a factor of two.
//
// targetKmh is the average speed the deadline assumes over the whole route.
// These have been wrong twice and both times the same way: the card advertised an
// average the truck could not reach. 36 / 44 / 52 went first, then 30 / 36 / 44 -
// and the cement card still said 44 km/h while the truck's measured average on a
// real run was 37.1 with a 58 km/h top. A job that cannot be completed on time
// teaches the player to distrust every number on the board.
// 30 / 34 / 38 is set against that measured run: the safe job is beaten by 43 s,
// the middle job by 16 s, and the fast job needs 5 s more than that run found -
// a challenge tier that a better line clears, not a promise the vehicle cannot keep.
export const JOBS = [
  {
    id: 'gravel',
    title: 'Bagged gravel',
    cargo: 'bagged gravel',
    weightT: 22,
    pay: 145,
    targetKmh: 30,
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
    pay: 190,
    targetKmh: 34,
    toll: 0,
    fragility: 1.0,
    note: 'Middle weight, middle deadline, no toll. The honest run.',
  },
  {
    id: 'cement',
    title: 'Cement pallets',
    cargo: 'cement pallets',
    weightT: 26,
    pay: 235,
    targetKmh: 38,
    toll: 35,
    // pallets are the fragile one: the same jolt costs this cargo more.
    fragility: 1.2,
    note: 'Heaviest, tightest, and the only route with a toll. Pays the most and punishes a bad line.',
  },
];

// Seconds the route takes at the target average speed, PLUS the standing start.
// A deadline that assumes the truck is already at 36 km/h when the light turns
// green is a deadline no driver can meet. Accelerating from rest to v at a
// constant a takes v/a seconds and covers v^2/(2a) metres; driving those metres
// at v would have taken v/(2a), so a standing start costs exactly v/(2a)
// seconds. At 10 m/s and 0.5 m/s^2 that is 10 s - a fifth of a 2 km route's
// budget at that speed, which is the size of the error this fixes.
export function deadlineFor(routeM, targetKmh, launchAccel) {
  const m = Number(routeM), k = Number(targetKmh);
  const a = Number(launchAccel) > 0 ? Number(launchAccel) : JOB_DEFAULTS.launchAccel;
  if (!isFinite(m) || !isFinite(k) || m <= 0 || k <= 0) return null;
  const v = k / 3.6;
  return Math.round(m / v + v / (2 * a));
}

// The board. offer() hands the three jobs over with their deadline already
// computed for the route the game is actually driving; accept() fixes one for
// the run and returns it (or null for an unknown id, so a bad button cannot
// start a run with no job).
export class JobBoard {
  constructor(opts = {}) {
    const o = opts || {};
    this.routeLengthM = Number(o.routeLengthM) > 0 ? Number(o.routeLengthM) : JOB_DEFAULTS.routeLengthM;
    this.launchAccel = Number(o.launchAccel) > 0 ? Number(o.launchAccel) : JOB_DEFAULTS.launchAccel;
    this.jobs = Array.isArray(o.jobs) ? o.jobs : JOBS;
    this.current = null;
  }

  // one job, with everything the HUD and the end screen need already resolved
  describe(job) {
    const j = job || {};
    // THE DEADLINE IS COMPUTED HERE AND NOWHERE ELSE. One number, one place: the
    // HUD card, the countdown and the run all read this one, so a card that says
    // "by 3:20" while the clock counts to 3:30 is impossible by construction.
    const deadlineSec = isFinite(j.deadlineSec)
      ? Math.round(j.deadlineSec)
      : deadlineFor(this.routeLengthM, j.targetKmh, this.launchAccel);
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
