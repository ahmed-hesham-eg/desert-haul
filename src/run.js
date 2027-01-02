/* ==========================================================================
   Desert Haul — the run model (game loop 3.2, H3 and 3.4)

   One run, one object. It is fed a snapshot of the truck once per frame and it
   keeps the four things the build did not have: cargo condition, a score, a
   fault log, and an end-of-run money report.

   WHAT IT GRADES, AND WHY THOSE NUMBERS ARE NOT INVENTED PHYSICS
   The physics lane already resolves every contact and leaves the result on the
   truck. There is no event bus in this build, so this file reads the state the
   resolvers already write and turns a contact into one scored event:

     truck.barrierContact / barrierHits / barrierPenetration
       collideBarriers() sets contact for as long as any rig corner is past a
       rail, and penetration is the depth of the worst corner in metres before
       the push-out. So a scrape (a few millimetres, held) and a crash (half a
       metre, entered fast) are already different numbers on the truck; this
       file multiplies that depth by the speed the rig entered the contact at.
       One contact episode = one event, not one per frame.

     truck.trafficContact / trafficImpact / trafficPenetration
       collideTraffic() is mass-weighted and reports the speed the rig lost to
       the contact in m/s, already once per contact rather than once per frame.
       That figure IS the severity, so it is used as-is.

   The coefficients below (condition points per metre, per m/s) are authored
   grading, not physics, and they sit in RUN_DEFAULTS where they can be tuned
   in one line.

   ONE PHYSICAL CONTACT IS ONE EVENT, AND THE PHYSICS RE-ARMS IT.
   This is the defect the first played run exposed: 14 impacts on a 2 km route.
   collideBarriers() pushes the rig back to exactly the rail and sets
   barrierContact false the moment push is zero; collideTraffic() does the same
   and clears its own `_tveh` repeat guard in the same branch, so its "one
   impact per contact" also re-arms. A single scrape therefore reads
   contact/no/contact/no at frame rate, and closing an episode on the first
   false frame counted one second of rail as about fifteen impacts.
   An episode now ends only after contactHoldSec of silence, and it is scored
   once, on the worst penetration (rail) or the largest speed loss (traffic)
   it contained.

   WHAT IS A NAMED INPUT WITH A STATED DEFAULT, because the build has no such
   figure and inventing one would be the garage bug again:
     - fuelPricePerL: the build burns real litres (truck.litresUsed, a 400 L
       tank) and prices nothing. Default 3.6 credits per litre, set so diesel
       is a visible share of the pay rather than a rounding error.
     - tollsPaid: the build has no toll gates. Defaults to the job's own toll
       field (0 for two of the three jobs).
   Fuel USED is measured, never modelled here: the run takes the litres the
   truck reports at the start and at the finish and subtracts them.

   No imports, no DOM, no THREE.
   ========================================================================== */

export const RUN_DEFAULTS = {
  routeLengthM: 2003,        // pass ROAD_LEN from world.js
  fuelPricePerL: 3.6,        // AUTHORED: the build prices no fuel. Set so diesel is 8-13
                             // percent of the pay, not half a percent - a cost the player
                             // never feels is decoration, and 3.4 exists to make it bite.
  tollsPaid: null,           // null = take the job's own toll

  // --- grading: condition points per unit of severity ---
  barrierDamagePerM: 40,     // per metre of deepest rail penetration, at the reference speed
  barrierRefSpeedKmh: 60,    // the speed the 40/m figure is quoted at
  barrierSpeedFloor: 0.25,   // a contact at walking pace still costs a quarter rate
  barrierSpeedCeil: 1.5,     // a 90 km/h hit costs at most 1.5x, never a runaway
  trafficDamagePerDv: 12,    // per m/s of speed lost to a traffic contact
  // THE JOLT IS THE RIG'S OWN CHANGE OF SPEED, and the mass ratio is already inside it.
  // This charged the CLOSING speed for one build, on the reasoning that a 40 t rig
  // rear-ending a car at 67 into 60 loses almost nothing and the load must feel more.
  // That was wrong, and QA's own log line showed it: a car closing at 26.88 m/s against a
  // rig doing 1.15 m/s moves the rig by 0.93 m/s, because the impulse is split by mass -
  // 41,500 kg against 1,500 kg is 27.7 to 1. Charging the closing speed over-charges every
  // light vehicle by that ratio and would refuse a load for being brushed by a car.
  // trafficImpact is pv - target, the rig's own loss, and that is the jolt.
  trafficMinDv: 0.3,         // a 1 km/h step is a nudge: below this, nothing
  // A RAIL GRIND IS ONE EVENT, WHATEVER ITS LENGTH, and it is charged by WORK rather than
  // by count: the hit term for the depth entered, and a grind term for the metres slid
  // while in contact. Two reasons. A cap on episode length - which this had for one build -
  // chopped a 50 s grind into 33 impacts, and with the damage following the count the
  // cargo was destroyed by arithmetic: measured, 36 impacts to 0 percent on a run where
  // the truck never stopped dead. And a grind that is charged by distance is independent
  // of how often tick() is called, which is the property that matters now that it runs per
  // physics sub-step.
  barrierGrindPerM2: 0.5,    // points per (metre of penetration x metre slid)
  // LEAVING THE ROAD. Measured by QA: 1.3 km across open desert at 18-24 m/s with
  // `offroad` true on every sample, and the cargo arrived untouched. A route you can
  // leave for free is not a route. The surface itself is the integrator's fix (drag);
  // this is the cargo's share of it - a loaded rig on washboard desert shakes its load,
  // and the cost is per metre because a long excursion is not one bump.
  // AUTHORED, not measured: 1 point per 100 m, so a 1.3 km excursion costs 13 percent of
  // the load - a real trade, not a death sentence. The first run with a real excursion
  // sets it.
  offroadDamagePer100m: 1.0,
  offroadMinExcursionM: 25,  // a wheel on the shoulder is not an excursion

  // A DELIVERED LOAD PAYS AT LEAST THIS MUCH OF ITS BASE. 78 of 235 is 33 percent, and a
  // delivery that pays a third reads as a failure even when the net is positive.
  deliveryFloor: 0.5,
  minScoredDamage: 1,        // a rounded damage below 1 point is not worth a log line

  // HOW LONG SILENCE ENDS A CONTACT. Both resolvers in truck.js push the rig back to exactly
  // the barrier or the vehicle and report contact false on the next frame, so a scrape that
  // lasts a second reads contact/no/contact/no at frame rate. This window is what makes one
  // physical contact one event: see the header note.
  // ONE SCRAPE THAT KEEPS RE-ARMING IS STILL ONE SCRAPE, and this window has to be longer
  // than a frame. It was 0.2 s, and one frame of physics in the capture environment is up to
  // 0.25 s of simulated time (15 sub-steps), so a contact that missed a single frame closed
  // and re-opened: measured on the live build, "Hit the rail at 32 km/h" logged at 1:07 for
  // 0.25 s and again at 1:16 for 2.27 s - one scrape, two charges. At 0.75 s a dropped frame
  // cannot split an episode, and two contacts closer together than that are one incident.
  contactHoldSec: 0.75,



  // DIMINISHING DAMAGE. The first impact costs full; each one after it costs 15 percent less.
  // Flat damage per impact made a 22 t load all-or-nothing: fourteen contacts at 7 points each
  // is 98 and the cargo is at zero, which tells a player nothing except "you failed".
  impactDecay: 0.85,

  // --- score weights, out of 1,000 ---
  scoreCondition: 500,
  scoreTime: 300,
  scoreDistance: 200,

  // --- payout tiers ---
  // lateness as a fraction of the deadline -> share of the pay
  timeTiers: [[0, 1.0], [0.10, 0.85], [0.25, 0.6]],
  // condition -> share of the pay. Below the last tier the cargo is refused. The top tier is
  // 90, not 80: at 80 a run with three scrapes was paid in full while the HUD read 82 percent,
  // and a number on the dashboard that does not match the money is a lie the player catches.
  conditionTiers: [[90, 1.0], [70, 0.85], [45, 0.55], [20, 0.3]],
};

// Every Run gets an id that only ever counts up, so a reader can tell at a glance whether the
// run on screen is the run `__RUN` points at. A stale currentRun after a restart was the failure
// that made "140 m cost 89 percent" look possible; the id makes it a one-second check.
let RUN_SEQ = 0;
// how many condition changes the trace keeps. Bounded on purpose: a run that damages the load
// continuously must not grow an array for the length of the run.
const CONDITION_TRACE_MAX = 64;

// THE SENTENCE AND THE NUMBER BESIDE IT MUST BE THE SAME QUANTITY. When the cargo is already
// destroyed the points are still computed and none can be taken, so a row that said "0 points
// of load shaken loose" next to a raw of 10 contradicted itself in words - on the saturated
// case, which is exactly what a destroyed load produces. Say what happened instead.
function damageWords(raw, taken, suffix) {
  const n = Math.max(0, Math.round(raw));
  const base = n + (n === 1 ? ' point' : ' points') + ' of load shaken loose';
  let tail = '';
  if (n > 0 && taken <= 0) tail = ', none left to take';
  else if (taken > 0 && taken < n) tail = ', ' + taken + ' taken';
  return base + tail + (suffix || '');
}

// 0.4 s late must not print as 0:00 beside a deadline that also prints 4:08
function lateText(sec) {
  return sec < 10 ? (Math.round(sec * 10) / 10) + ' s' : formatClock(sec);
}

export function formatClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return m + ':' + (r < 10 ? '0' + r : r);
}

// lateness fraction -> the tier that applies. Tiers are ordered low bound to
// high, and the FIRST tier whose bound covers the fraction wins: 5 percent late
// is inside the 10 percent tier, not the 25 percent one.
function lateFactor(fraction, tiers) {
  const f = Number(fraction);
  for (let i = 0; i < tiers.length; i++) {
    if (f <= tiers[i][0] + 1e-9) return tiers[i][1];
  }
  return 0;
}

// condition -> the share of the pay the cargo is worth. Tiers are ordered high
// condition to low, so the first threshold the cargo still meets wins; under
// the last threshold the cargo is refused outright.
function conditionFactor(condition, tiers) {
  const c = Number(condition);
  for (let i = 0; i < tiers.length; i++) {
    if (c >= tiers[i][0] - 1e-9) return tiers[i][1];
  }
  return 0;
}

const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class Run {
  /* job: the object JobBoard.accept() returned (id, title, cargo, weightT, pay,
     toll, fragility, routeM, deadlineSec). opts: any RUN_DEFAULTS override.

     THE JOB MUST CARRY ITS DEADLINE, and this refuses to invent one. The mission
     card said "by 3:20" while its own countdown ran to 3:30, because the card
     and the run each had their own deadline; a run that computes its own is how
     that happens. The deadline is computed once, in jobs.js, and this reads it. */
  constructor(job, opts = {}) {
    if (!job || !job.id) throw new Error('Run needs a job');
    if (!isFinite(job.deadlineSec)) {
      throw new Error('Run needs job.deadlineSec - use the object JobBoard.accept() returned, ' +
        'not a raw entry from JOBS: the deadline is computed once, in jobs.js');
    }
    this.job = job;
    this.o = Object.assign({}, RUN_DEFAULTS, opts || {});
    this.routeM = Number(job.routeM) > 0 ? Number(job.routeM) : this.o.routeLengthM;
    this.deadlineSec = Math.round(job.deadlineSec);
    this.fragility = num(job.fragility, 1);
    this.tolls = this.o.tollsPaid === null || this.o.tollsPaid === undefined
      ? num(job.toll, 0) : num(this.o.tollsPaid, 0);

    this.state = 'ready';          // ready -> running -> done
    this.t = 0;                    // the run's own clock, seconds
    this.distanceM = 0;
    this.speedKmh = 0;
    this.maxSpeedKmh = 0;
    this.condition = 100;          // cargo condition, percent
    // identity, so "is this the run on screen" is answerable without a hunt
    this.runId = ++RUN_SEQ;
    this.startedAt = this.t;
    this.startedAtWall = (typeof Date !== 'undefined' && Date.now) ? Date.now() : 0;
    // a ring of the last changes to condition, each with what caused it: the next time a
    // condition value surprises someone, the shape of the loss is already recorded
    this.conditionTrace = [];
    this._traceCondition(100, 0, 'start');
    this.faults = [];              // H3: every scored event, timestamped, with a cause
    this.impacts = { barrier: 0, traffic: 0 };
    this.impactsScored = 0;        // how many events have already cost damage: drives the decay
    this.damageTotal = 0;

    this._barrier = null;          // open barrier contact episode
    this._traffic = null;          // open traffic contact episode
    this.fuelUsedL = 0;            // litres burnt on THIS run, accumulated from the truck
    this._litreLast = null;
    this._deadlineLogged = false;
    this._deadlineRow = null;
    this.offroadM = 0;             // metres driven off the tarmac on this run
    this.offroadEpisodes = [];     // one entry per excursion: metres, when, what it cost
    this._offroad = null;          // open excursion: { t0, m }
    this._lastOdo = null;
    this._lastT = null;
    this.report = null;
  }

  /* ---- log ------------------------------------------------------------- */
  // Record a change to the cargo condition. Cheap by construction: the caller has already
  // decided the condition moved, so this is one small object per change and nothing per frame.
  _traceCondition(cond, delta, why) {
    const row = { t: +this.t.toFixed(2), cond: Math.round(cond), delta: Math.round(delta), why: why };
    this.conditionTrace.push(row);
    if (this.conditionTrace.length > CONDITION_TRACE_MAX) this.conditionTrace.shift();
    return row;
  }

  // One entry per scored event. `cause` is the plain sentence a player reads;
  // `detail` carries the numbers behind it so the log can be audited later.
  _log(kind, cause, detail, cost, raw) {
    const e = {
      t: +this.t.toFixed(2),
      at: formatClock(this.t),
      kind,
      cause,
      detail: detail || '',
      cost: num(cost, 0),
      // `cost` is what the cargo actually lost; `raw` is what the impact was worth before
      // the cargo ran out. Without it a run whose first hit took the load to zero logs
      // every later hit as costing nothing, which reads as "no damage" on a destroyed load.
      raw: num(raw, num(cost, 0)),
    };
    this.faults.push(e);
    return e;
  }

  // THE COUNTER AND THE LOG MOVE TOGETHER, OR THE HEADER LIES. The type's counter used to be
  // incremented by the caller BEFORE this ran, and this returns early when the decay has
  // rounded the damage to nothing - so an impact that cost less than a point was counted and
  // never logged. Measured on the live build: `23 impacts (14 traffic, 9 rail)` over a log of
  // 18 impact rows, five counted and missing. `type` is now the only place the count moves.
  _damage(points, cause, detail, type) {
    // the first impact costs what it costs, the tenth costs about a fifth of that
    const scaled = points * Math.pow(this.o.impactDecay, this.impactsScored);
    const pts = Math.max(0, Math.round(scaled));
    if (pts < this.o.minScoredDamage) return 0;
    this.impactsScored++;
    if (type && this.impacts[type] !== undefined) this.impacts[type]++;
    const before = this.condition;
    this.condition = Math.max(0, this.condition - pts);
    this.damageTotal += before - this.condition;
    if (before !== this.condition) this._traceCondition(this.condition, this.condition - before, type);
    this._log('impact', cause, detail, before - this.condition, pts);
    return before - this.condition;
  }

  // Score a closed barrier episode: the worst penetration it contained, at the speed the rig
  // entered it. One event, whatever the resolver did frame by frame.
  _closeBarrier() {
    const ep = this._barrier;
    this._barrier = null;
    if (!ep || !(ep.maxPen > 0)) return 0;
    const speedFrac = clamp(ep.vEntry / this.o.barrierRefSpeedKmh,
      this.o.barrierSpeedFloor, this.o.barrierSpeedCeil);
    const hit = this.o.barrierDamagePerM * ep.maxPen * speedFrac;
    const grind = this.o.barrierGrindPerM2 * ep.maxPen * ep.dist;
    const dmg = (hit + grind) * this.fragility;
    if (dmg < this.o.minScoredDamage) return 0;
    // THE DEPTH IS NOT PRINTED, and this is deliberate. `barrierPenetration` is the deepest
    // corner past the rail line in ONE 1/60 s fixed step (truck.js 2647-2673, sampled per step
    // by main.js:731-735), so it is bounded by how far the rig travels or sweeps in one step -
    // 0.12 m at 26 km/h, 0.26 m at 56 km/h, plus the resolver's own capped yaw snap. Nine rail
    // contacts at 26-56 km/h all read "25 cm past the rail": true, and carrying almost nothing,
    // because it cannot move. A number that cannot move teaches a player to ignore the bracket.
    // It still drives the charge below; it just does not pretend to be a severity reading.
    // What varies, and what a player can act on, is the entry speed and the metres slid.
    return this._damage(dmg, 'Hit the rail at ' + Math.round(ep.vEntry) + ' km/h',
      (ep.lastT - ep.t0).toFixed(2) + ' s in contact, ' + Math.round(ep.dist) + ' m slid', 'barrier');
  }

  // Charge a traffic contact the frame it is reported. Severity is the CLOSING speed when
  // the caller supplies it, and the rig's own speed loss otherwise.
  _scoreTraffic(sample) {
    const ep = this._traffic;
    if (!ep || ep.scored) return 0;
    const dv = num(sample.trafficImpact, 0);
    if (!(dv >= this.o.trafficMinDv)) return 0;      // a nudge so far; a later frame may be a hit
    ep.scored = true;
    // the closing speed is context for the log, not the charge: it is how fast the two
    // bodies met, and it is 27x the rig's loss when the other body is a car
    const closing = num(sample.trafficClosing, null);
    // THREE NUMBERS, SEPARATE, FIXED ORDER (user's instruction 2026-12-31): speed at contact is
    // the row's cause, then what the contact cost the rig in m/s, then the closing speed. Every
    // loop patch since has been cut from a base without this and puts the nested form back.
    // THE LOG SPEAKS TO THE PLAYER, NOT TO A PHYSICS ENGINE. It used to read "cost 2.28 m/s,
    // closing 92 km/h", which is the impulse and the other body's speed - neither is anything a
    // driver can act on. What he lost is the speed the rig gave up, in km/h, and what it cost the
    // load is already the row's own damage figure.
    const detail = 'you lost ' + Math.round(dv * 3.6) + ' km/h' +
      (closing !== null && closing > 0 ? ', they were doing ' + Math.round(closing * 3.6) + ' km/h' : '');
    return this._damage(this.o.trafficDamagePerDv * (dv - this.o.trafficMinDv) * this.fragility,
      'Hit traffic at ' + Math.round(ep.vAt) + ' km/h', detail, 'traffic');
  }

  // THE EXCURSION IS PRICED AS IT HAPPENS, not only when it ends. The condition percentage is
  // what the player actually watches, and a truck driving through the sand used to show no
  // damage at all until it came back - which teaches that leaving the road is free until you
  // return, and a player who never returns never sees a cost. One row, written when the truck
  // leaves, whose cost tracks the charge while it is open and whose wording says "so far".
  _accrueOffroad() {
    const ex = this._offroad;
    if (!ex) return 0;
    const due = Math.round(ex.m / 100 * this.o.offroadDamagePer100m);
    if (due <= ex.raw) return 0;          // nothing has changed since the last frame
    ex.raw = due;
    // what can actually be taken, which is nothing once the cargo is already destroyed - the
    // points still accrue, so the row keeps saying so rather than reading as free
    const take = Math.min(due - ex.charged, this.condition);
    if (take > 0) {
      this.condition -= take;
      this.damageTotal += take;
      ex.charged += take;
      this._traceCondition(this.condition, -take, 'offroad');
    }
    ex.row.cost = ex.charged;
    ex.row.raw = ex.raw;
    ex.row.detail = 'off the road, ' + Math.round(ex.m) + ' m in, ' +
      damageWords(ex.raw, ex.charged, ' so far');
    // the episode reads live too: a panel drawing per-episode rows does not have to wait for
    // the truck to come back before it can show what the excursion is costing
    if (ex.episode) {
      ex.episode.m = Math.round(ex.m);
      ex.episode.points = ex.raw;
      ex.episode.cost = ex.charged;
      if (ex.charged > 0) ex.episode.scored = true;
    }
    return Math.max(0, take);
  }

  // Finalise an excursion: one log line per excursion, not one per frame, and a rate rather
  // than a bump, so it does not consume the impact decay.
  _closeOffroad(atFinish) {
    const ex = this._offroad;
    if (!ex) return 0;
    this._accrueOffroad();                 // charge the metres driven since the last frame
    this._offroad = null;
    const pts = Math.round(ex.m / 100 * this.o.offroadDamagePer100m);
    // EVERY excursion is recorded, including the ones the gate drops. A run whose report says
    // episodes [12, 8, 43] with no row is telling you the 25 m gate worked; a run that says
    // [63] with no row is telling you it did not. Without this the total is all a reader has,
    // and a total cannot distinguish three brushes from one continuous excursion.
    const episode = ex.episode;
    // a wheel on the shoulder is not an excursion: no row, and nothing charged for it
    if (ex.m < this.o.offroadMinExcursionM || pts < this.o.minScoredDamage) {
      const i = this.faults.indexOf(ex.row);
      if (i >= 0) this.faults.splice(i, 1);
      if (ex.charged > 0) {
        this.condition = Math.min(100, this.condition + ex.charged);
        this.damageTotal -= ex.charged;
        this._traceCondition(this.condition, ex.charged, 'offroad-refund');
      }
      if (episode) {
        episode.m = Math.round(ex.m);
        episode.to = +this.t.toFixed(2);
        episode.points = pts;
        episode.cost = 0;
        episode.scored = false;
      }
      return 0;
    }
    // the row is already in the log at the moment it started; this fills in what it cost
    ex.row.detail = (atFinish
      ? 'still off the road when the run ended, ' + Math.round(ex.m) + ' m'
      : 'back on at ' + formatClock(this.t) + ' after ' + Math.round(ex.m) + ' m') +
      ', ' + damageWords(pts, ex.charged);
    ex.row.cost = ex.charged;
    ex.row.raw = pts;
    if (episode) {
      episode.m = Math.round(ex.m);
      episode.to = +this.t.toFixed(2);
      episode.points = pts;
      episode.cost = ex.charged;
      episode.scored = true;
    }
    return ex.charged;
  }

  // A traffic episode is already charged on its first frame; closing it is only bookkeeping.
  _closeTraffic() { this._traffic = null; }

  /* ---- lifecycle ------------------------------------------------------- */
  // sample: the truck snapshot at the start. Only litresUsed matters here.
  start(sample) {
    const s = sample || {};
    this.state = 'running';
    // A RUN OWNS ITS OWN CLOCK AND ITS OWN DISTANCE. main.js hands over the session's clock and the
    // truck's odometer, which both keep running across jobs, so a second job used to open at
    // t=377.92 with distanceM 2004 on a 2003 m route and a lateness it never earned. The values
    // handed in are BASELINES now: the run measures from them, and the run's own t starts at zero.
    this._tBase = num(s.t, 0);
    this._odoBase = num(s.odometer, 0);
    this.t = 0;
    this._lastT = 0;
    this._litreLast = num(s.litresUsed, null);
    this.distanceM = 0;
    this._log('start', 'Run started: ' + (this.job.title || this.job.id) + ', ' +
      num(this.job.weightT, 0) + ' t of ' + (this.job.cargo || 'cargo'),
      'deadline ' + formatClock(this.deadlineSec) + ' for ' + Math.round(this.routeM) + ' m', 0);
    return this;
  }

  /* Feed the truck once per frame. Fields are all optional except a clock:
     { t, dt, speedKmh, odometer, litresUsed,
       barrierContact, barrierHits, barrierPenetration,
       trafficContact, trafficImpact, trafficPenetration }
     `t` is the run's own clock (main.js's simSeconds). If it is absent the run
     accumulates `dt` instead, so a caller that only has a frame delta still
     gets a correct deadline. */
  tick(sample) {
    if (this.state !== 'running') return this;
    const s = sample || {};

    // --- clock ---
    if (isFinite(s.t)) {
      this.t = Math.max(0, s.t - (this._tBase || 0));
      this._lastT = s.t;
    } else {
      this.t += Math.max(0, num(s.dt, 0));
    }

    // --- distance and speed ---
    const odo = num(s.odometer, null);
    if (odo !== null) this.distanceM = Math.max(0, odo - (this._odoBase || 0));
    const kmh = num(s.speedKmh, this.speedKmh);
    this.speedKmh = kmh;
    if (kmh > this.maxSpeedKmh) this.maxSpeedKmh = kmh;

    // --- off road: an excursion, and the cargo's share of it ---
    const odoDelta = (odo !== null && this._lastOdo !== null) ? Math.max(0, odo - this._lastOdo) : 0;   // absolute readings, so the baseline cancels
    if (odo !== null) this._lastOdo = odo;
    if (s.offroad) {
      if (!this._offroad) {
        // THE ROW IS STAMPED WHEN THE TRUCK LEAVES THE ROAD, and the distance fills in when it
        // comes back. It used to be written on close, so a 534 m excursion at t 89 appeared in
        // the log at the moment it ENDED - damage arriving while the player was already back on
        // the tarmac. In a log ordered by time that is a lie about when it happened, and it also
        // hides the one moment the player could still do something about it.
        // THE EPISODE IS OPENED WITH THE ROW, not when the excursion closes. A live reader
        // saw a fault row and an empty offroadEpisodes at the same instant, which read as a
        // contradiction: the row said an excursion existed and the array said none did. They
        // describe one event, so they are created together and filled in together.
        const episode = { m: 0, from: +this.t.toFixed(2), to: null, points: 0, cost: 0, scored: false };
        this.offroadEpisodes.push(episode);
        this._offroad = { t0: this.t, m: 0, charged: 0, raw: 0, episode: episode,
          row: this._log('offroad', 'Off the road', 'off the road, nothing charged yet', 0) };
      }
      this._offroad.m += odoDelta;
      this.offroadM += odoDelta;
      this._accrueOffroad();
    } else if (this._offroad) {
      this._closeOffroad(false);   // came back on the road: fill in the distance
    }

    // --- fuel: the truck's own litres, differenced between frames ---
    // `litresUsed` is cumulative on the truck and a reset can move it either way
    // (back to 0, or back to a full 400 L tank). A frame's burn is a fraction of
    // a litre, so a jump of a litre or more between two frames is a discontinuity
    // and is skipped rather than counted as fuel this run never burnt.
    const lit = num(s.litresUsed, null);
    if (lit !== null) {
      if (this._litreLast !== null) {
        const d = lit - this._litreLast;
        if (d >= 0 && d < 1) this.fuelUsedL += d;
      }
      this._litreLast = lit;
    }

    // --- barrier contact: one episode, and it has to survive the resolver's re-arm ---
    const bc = !!s.barrierContact;
    if (bc) {
      if (!this._barrier) this._barrier = { t0: this.t, lastT: this.t, vEntry: kmh, maxPen: 0, dist: 0 };
      this._barrier.lastT = this.t;
      this._barrier.dist += odoDelta;          // the grind term: metres slid along the rail
      const pen = num(s.barrierPenetration, 0);
      if (pen > this._barrier.maxPen) this._barrier.maxPen = pen;
    } else if (this._barrier && this.t - this._barrier.lastT >= this.o.contactHoldSec) {
      this._closeBarrier();
    }

    // --- traffic contact: severity is the speed the rig lost, already reported ---
    const tc = !!s.trafficContact;
    if (tc) {
      if (!this._traffic) {
        this._traffic = { t0: this.t, lastT: this.t, maxDv: 0, maxPen: 0, vAt: kmh, scored: false };
      }
      this._traffic.lastT = this.t;
      const dv = num(s.trafficImpact, 0);
      if (dv > this._traffic.maxDv) this._traffic.maxDv = dv;
      const pen = num(s.trafficPenetration, 0);
      if (pen > this._traffic.maxPen) this._traffic.maxPen = pen;
      // SCORED HERE, ON THE FRAME THE LOSS IS REPORTED, not when the contact ends.
      // The resolver reports the loss once per contact, so there is nothing to gain by
      // waiting, and a contact that never clears would never be charged at all.
      if (!this._traffic.scored) this._scoreTraffic(s);
    } else if (this._traffic && this.t - this._traffic.lastT >= this.o.contactHoldSec) {
      this._traffic = null;          // the episode is over; the damage was already charged
    }

    // --- the deadline is a moment, so it gets one log line, not one per frame ---
    if (!this._deadlineLogged && this.t > this.deadlineSec) {
      this._deadlineLogged = true;
      // what the crossing COSTS is not known at the stroke - the pay keeps dropping after it -
      // so the row says the deadline now and the cost is filled in at the finish. "clock 4:08,
      // deadline was 4:08" was two identical figures that read as a bug.
      this._deadlineRow = this._log('deadline', 'Crossed the deadline',
        'deadline was ' + formatClock(this.deadlineSec), 0);
    }
    return this;
  }

  /* Close the run and score it. Call it from the build's own finish path.
     Optional sample so the final litres and odometer are the ones on the
     truck at the moment it stopped. */
  finish(sample) {
    if (this.state === 'done') return this.report;
    const s = sample || {};
    if (s && (isFinite(s.t) || isFinite(s.odometer) || isFinite(s.litresUsed))) {
      // a final tick so a contact open at the moment of delivery still counts
      const tail = Object.assign({}, s);
      if (tail.barrierContact === undefined) tail.barrierContact = false;
      if (tail.trafficContact === undefined) tail.trafficContact = false;
      // an excursion is not a contact: if the sample does not say the truck came back, it is
      // still in the sand, and defaulting that to false closed the row as "back on the road"
      // when the run ended. The truck's position has not changed; keep it.
      if (tail.offroad === undefined) tail.offroad = !!this._offroad;
      this.tick(tail);
    }
    // a contact or an excursion still open when the run ends is scored, not thrown away
    this._closeBarrier();
    this._closeTraffic();
    this._closeOffroad(true);
    this.state = 'done';

    const delivered = this.distanceM >= this.routeM - 1;
    const lateSec = Math.max(0, this.t - this.deadlineSec);
    const lateness = lateSec / this.deadlineSec;

    // --- money (3.4), and the acceptance the score depends on ---
    const timeFactor = lateFactor(lateness, this.o.timeTiers);
    const condFactor = conditionFactor(this.condition, this.o.conditionTiers);
    const payBase = num(this.job.pay, 0);
    // THE FLOOR PROTECTS A DELIVERY THE CUSTOMER ACCEPTED, not one they refused. A load
    // that is late past the last tier pays nothing - the tiers say the load is not wanted
    // any more - but a load that arrives late or marked, and is taken, always pays at
    // least half. A DESTROYED LOAD IS NOT A DELIVERY: cargo under the last tier is
    // refused outright, and paying half for it teaches that the cargo does not matter.
    const accepted = delivered && timeFactor > 0 && condFactor > 0;
    // the deadline row is written at the stroke and priced at the finish
    if (this._deadlineRow && lateSec > 0) {
      this._deadlineRow.detail = 'deadline was ' + formatClock(this.deadlineSec) + ', ' +
        lateText(lateSec) + ' late, time paid at ' + timeFactor + 'x';
    }
    const earned = payBase * timeFactor * condFactor;
    const payout = accepted ? Math.round(Math.max(payBase * this.o.deliveryFloor, earned)) : 0;

    // --- score: condition, time against the deadline, distance ---
    // THE SCORE IS THE FACTS AND THE PAYOUT IS THE MONEY. A refused load pays nothing, but
    // the run still happened: it covered 2 km, it was on time, and the cargo is why it was
    // refused. Zeroing the score as well hid all of that and put `score 0 (condition 0,
    // time 0, distance 0)` directly above `time 1x` on the same screen - the screen arguing
    // with itself. `score` is computed from the facts on every run, and `refused` is the
    // flag that says why the payout is zero.
    const condPts = this.o.scoreCondition * (this.condition / 100);
    const timePts = this.o.scoreTime * (1 - Math.min(1, lateness / 0.5));
    const distPts = this.o.scoreDistance * Math.min(1, this.distanceM / this.routeM);
    // A REFUSED LOAD SCORES 0, and the breakdown says why instead of showing points nobody
    // earned. This REVERSES the earlier rule (refused explains a zero payout, the score still
    // tells the truth about the drive): on screen, 500 SCORE with condition 0 / time 300 /
    // distance 200 sat beside -19.62 LOSS, and 300 of those points were paid for being quick
    // with cargo the customer would not take. Time and distance are earned on a delivered load
    // and on nothing else. `scoreNote` carries the sentence; one place computes it.
    const score = accepted ? Math.round(condPts + timePts + distPts) : 0;
    const breakdown = accepted
      ? { condition: Math.round(condPts), time: Math.round(timePts), distance: Math.round(distPts) }
      : { condition: 0, time: 0, distance: 0 };
    // THE NOTE NAMES THE REASON THE LOAD WAS REFUSED, and there are two of them: the cargo is
    // below the bottom condition tier, or the run is so late the time ladder pays nothing. A
    // note that always blamed the cargo told a player with an intact load and a slow drive that
    // their cargo was at fault. The threshold is the ladder's own bottom rung, not the pay floor.
    const cargoOut = condFactor <= 0;
    const lateOut = timeFactor <= 0;
    const refuseFloorPct = Math.round(this.o.conditionTiers[this.o.conditionTiers.length - 1][0]);
    const scoreNote = accepted ? '' : !delivered
      ? 'No score: ' + Math.round(Math.max(0, this.routeM - this.distanceM)) + ' m short of the drop.'
      : 'No score: ' + (cargoOut && lateOut
        ? 'the load is ' + lateText(lateSec) + ' late and the cargo is at ' + Math.round(this.condition) + '%'
        : lateOut
          ? 'the load is ' + lateText(lateSec) + ' late, past the point the customer takes it'
          : 'cargo at ' + Math.round(this.condition) + '%, below the ' + refuseFloorPct + '% the customer accepts') +
        '. A refused load pays and scores nothing.';

    const fuelUsedL = this.fuelUsedL;
    const fuelCost = Math.round(fuelUsedL * this.o.fuelPricePerL * 100) / 100;
    const tolls = this.tolls;
    const net = Math.round((payout - fuelCost - tolls) * 100) / 100;

    if (delivered) {
      this._log(accepted ? 'delivery' : 'refused', accepted
        ? 'Delivered ' + Math.round(this.distanceM) + ' m in ' + formatClock(this.t)
        : 'Delivered ' + Math.round(this.distanceM) + ' m in ' + formatClock(this.t) + ' but the load was refused',
        'condition ' + Math.round(this.condition) + '%, ' +
        (timeFactor === 1 ? 'on time' : 'late') + ', paid ' + payout + ' of ' + payBase, 0);
    } else {
      this._log('refused', 'Run ended ' + Math.round(this.routeM - this.distanceM) + ' m short of the drop',
        'no delivery, no pay', 0);
    }

    this.report = {
      job: this.job.id,
      title: this.job.title,
      cargo: this.job.cargo,
      weightT: num(this.job.weightT, 0),
      delivered,
      // THE ONE FLAG A SCREEN NEEDS TO TELL A REFUSAL FROM AN ORDINARY ZERO: the run
      // reached the drop and the load was not taken (too late, or ruined). `delivered`
      // false is the other case - the run never got there.
      refused: delivered && !accepted,
      accepted,
      t: +this.t.toFixed(2),
      clock: formatClock(this.t),
      deadlineSec: this.deadlineSec,
      lateSec: Math.round(lateSec),
      distanceM: Math.round(this.distanceM),
      routeM: Math.round(this.routeM),
      maxSpeedKmh: Math.round(this.maxSpeedKmh),
      condition: Math.round(this.condition),
      // identity and the shape of any loss, readable off __RUN with no rebuild
      runId: this.runId,
      startedAt: +this.startedAt.toFixed(2),
      startedAtWall: this.startedAtWall,
      conditionTrace: this.conditionTrace.slice(),
      damage: Math.round(this.damageTotal),
      impacts: { barrier: this.impacts.barrier, traffic: this.impacts.traffic },
      offroadM: Math.round(this.offroadM),
      // what was actually charged, and each excursion behind it: `offroadM` is an odometer and
      // a total cannot tell three brushes apart from one continuous excursion through the sand
      offroadChargedM: this.offroadEpisodes.reduce((n, e) => n + (e.scored ? e.m : 0), 0),
      offroadEpisodes: this.offroadEpisodes,
      // The mean damage one contact cost. 13 impacts at 74 percent is 26 points over 13
      // contacts, 2.0 each - a set of light touches, not a broken counter. Without this
      // number a reader cannot tell a lenient curve from a miscount, and both have been
      // reported as the same thing.
      damagePerImpact: (this.impacts.barrier + this.impacts.traffic) > 0
        ? Math.round((this.damageTotal / (this.impacts.barrier + this.impacts.traffic)) * 10) / 10 : 0,
      score,
      breakdown,
      scoreNote,
      payBase,
      timeFactor,
      conditionFactor: condFactor,
      deliveryFloor: this.o.deliveryFloor,
      floored: accepted && earned < payBase * this.o.deliveryFloor,
      payout,
      fuelUsedL: Math.round(fuelUsedL * 100) / 100,
      fuelPricePerL: this.o.fuelPricePerL,
      fuelCost,
      // diesel as a percentage of the job's base pay: the figure the economy is
      // tuned on, so it is visible on the end screen instead of being derived by hand
      fuelSharePct: payBase > 0 ? Math.round((fuelCost / payBase) * 1000) / 10 : null,
      tolls,
      net,
      faults: this.faults.slice(),
      // THE HEADER'S NUMBERS, COUNTED ONCE. The screen showed "23 impacts" beside a log
      // holding 18 rows, and "1 with damage" beside a cargo at 0 percent, because it was
      // counting its own rows. These are the totals, and `withDamage` counts entries whose
      // RAW damage was above zero - an impact after the cargo is already gone still happened
      // and still shook the load, it just had nothing left to take.
      faultCounts: {
        total: this.faults.length,
        impacts: this.faults.filter((f) => f.kind === 'impact').length,
        barrier: this.impacts.barrier,
        traffic: this.impacts.traffic,
        offroad: this.faults.filter((f) => f.kind === 'offroad').length,
        withDamage: this.faults.filter((f) => f.raw > 0).length,
      },
    };
    return this.report;
  }

  /* ---- what the HUD and the end screen read ---------------------------- */
  // mission card: the same three strings DesertHud.setMission() already takes
  mission() {
    const left = this.deadlineSec - this.t;
    // BOTH STRINGS FROM THE ONE DEADLINE, and the deadline itself is handed over
    // as a field so a screen never has to derive it. "by 3:20" and a countdown to
    // 3:30 on the same line is what happens when two places each compute one.
    return {
      job: this.job.title || this.job.id,
      objective: 'Deliver ' + num(this.job.weightT, 0) + ' t of ' + (this.job.cargo || 'cargo') +
        ' by ' + formatClock(this.deadlineSec),
      // LATE IS ANNOUNCED, NOT JUST COUNTED. The run does not end at the deadline - the truck
      // still has to reach the route end and the pay is already gone - and nothing on screen said
      // so, so "-0:19 late" read as a bug rather than as a rule.
      status: 'COND ' + Math.round(this.condition) + '% \u00b7 ' +
        (left >= 0 ? formatClock(left) + ' left'
          : '+' + formatClock(-left) + ' late - pay gone, finish the route'),
      deadline: formatClock(this.deadlineSec),
      deadlineSec: this.deadlineSec,
    };
  }

  // end screen: the 3.4 report as lines. Call after finish().
  reportLines() {
    const r = this.report;
    if (!r) return [];
    return [
      r.refused ? 'REFUSED' : (r.delivered ? 'DELIVERED' : 'NOT DELIVERED'),
      r.scoreNote
        ? 'score 0  ' + r.scoreNote
        : 'score ' + r.score + '  (condition ' + r.breakdown.condition + ', time ' + r.breakdown.time + ', distance ' + r.breakdown.distance + ')',
      'cargo ' + r.condition + '%  ' + ((r.impacts.barrier + r.impacts.traffic) === 0
        ? 'no impacts'
        : (r.impacts.barrier + r.impacts.traffic) +
          ((r.impacts.barrier + r.impacts.traffic) === 1 ? ' impact (' : ' impacts (') +
          r.impacts.traffic + ' traffic, ' + r.impacts.barrier + ' rail)  ' + r.damagePerImpact + ' pts each'),
      'pay ' + r.payout + ' of ' + r.payBase + ' EGP  (time ' + r.timeFactor + 'x, cargo ' + r.conditionFactor + 'x)',
      'fuel ' + r.fuelUsedL + ' L  =  ' + r.fuelCost + ' EGP   tolls ' + r.tolls + ' EGP' +
        // "off-road 63 m" beside a log with no off-road row read as a contradiction. This
        // prints the distance that was actually charged, and nothing when nothing was: an
        // uncharged brush cost the player nothing, so there is nothing to report on the line.
        (r.offroadChargedM ? '   off-road ' + r.offroadChargedM + ' m' : ''),
      'NET ' + r.net + ' EGP',
    ];
  }

  // H3: the fault log as text. Plain lines, so it survives in a save file, a
  // copyable bug report or the console without any of this code running.
  faultLogText() {
    if (!this.faults.length) return '(no entries)';
    return this.faults.map((e) => '[' + e.at + '] ' + e.kind.toUpperCase() + '  ' + e.cause +
      (e.detail ? '  (' + e.detail + ')' : '') + (e.cost ? '  -' + e.cost : '')).join('\n');
  }
}
