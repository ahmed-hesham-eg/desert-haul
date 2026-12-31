// Desert Haul — documented driveline model (proposal)
// Every constant is either quoted from a source (see drive-report.md) or marked ASSUMPTION.
// No dependencies. Units: SI (m, s, kg, N, rad/s), rpm only at the interfaces.

// Engine parts, as data. A profile is everything the driveline needs to know about the
// engine: the torque curve, the governed speed, the inertia, the braking torque and the
// heaviest combination it is rated to pull. The upgrade shop adds an entry to this table;
// nothing else in the driveline changes when it does.
export const ENGINES = {
  stock: {
    id: 'stock',
    name: 'Scania DC13 440',
    tPeak: 2300,          // Nm, flat 1000-1300   [Scania R440 spec sheet, Jun 2014]
    rpmPeakLo: 1000,
    rpmPeakHi: 1300,
    pRated: 324000,       // W @1900 rpm          [same]
    rpmRated: 1900,
    rpmGov: 2400,         // fuel cut             [engine-brake rating 261 kW @2400, same sheet]
    rpmIdle: 550,         // ASSUMPTION (Scania idle speed not in the sheet; 550 is typical)
    j: 4.0,               // kg m^2, crank+flywheel+clutch ASSUMPTION (13 L diesel 3-5)
    tFric1300: 290,       // Nm motoring torque at 1300 rpm ASSUMPTION (~12.6% of peak)
    brakeNm: 1039,        // Nm at the governor: the sheet's 261 kW at 2400 rpm
    maxGcw: 66000,        // kg, the R440 sheet's CMT
    note: 'The truck as built. Every accepted number in this project is this profile.',
  },
  heavy: {
    id: 'heavy',
    name: 'Scania DC16 620 V8',
    // The R620's figures from the same cab range: 620 hp, 3,000 Nm flat 1000-1400. It is a
    // real engine, not a fantasy one - it is just not the 440 the truck was audited against.
    tPeak: 3000,
    rpmPeakLo: 1000,
    rpmPeakHi: 1400,
    pRated: 456000,       // W @1900 rpm
    rpmRated: 1900,
    rpmGov: 2500,         // the V8 revs a little higher
    rpmIdle: 550,
    j: 4.6,               // ASSUMPTION, bigger crank and flywheel than the DC13
    tFric1300: 330,       // ASSUMPTION, 16 L V8 has more friction
    brakeNm: 1250,        // CHOSEN: a stronger retarder, not sourced
    maxGcw: 75000,        // CHOSEN: the heaviest combination this profile is rated to pull
    note: 'Upgrade profile. Faster and heavier, at the cost of being a different engine.',
  },
};
export const DEFAULT_ENGINE = 'heavy';
export const ENGINE = ENGINES.stock;   // the old name, so nothing that imports it breaks

// A profile, a profile id, or nothing. Nothing means stock, so every harness and every
// accepted number keeps meaning what it meant; the game passes 'heavy' itself.
function resolveEngine(e) {
  if (!e) return ENGINE;
  if (typeof e === 'string') return ENGINES[e] || ENGINE;
  return e;
}

// Full-load brake torque, read off Scania's own DC13 440 torque graph (G-series sheet, AU 2016):
// flat 2300 from 1000 to 1300, then a straight decline that passes 1628 Nm at 1900 rpm
// (which is exactly 324 kW) and would reach 1069 Nm at the 2400 rpm governor.
export function torqueFullLoad(rpm, e) {
  e = resolveEngine(e);
  if (rpm >= e.rpmGov) return 0;
  const tLow = 0.652 * e.tPeak;                      // 1,500 Nm on the 440: the graph starts at 1000, ASSUMPTION below it
  if (rpm < e.rpmPeakLo) {
    const u = (rpm - 600) / (e.rpmPeakLo - 600);
    const s = u * u * (3 - 2 * u);
    return tLow + (e.tPeak - tLow) * s;
  }
  if (rpm <= e.rpmPeakHi) return e.tPeak;
  const tRated = e.pRated / (e.rpmRated * 2 * Math.PI / 60);   // 1,628.4 Nm on the 440
  const slope = (e.tPeak - tRated) / (e.rpmRated - e.rpmPeakHi); // Nm/rpm
  return Math.max(0, e.tPeak - slope * (rpm - e.rpmPeakHi));
}

// Engine brake: Scania R440 sheet rates the engine brake at 261 kW at 2400 rpm.
// 261 kW at 2400 rpm = 1039 Nm; torque is taken proportional to rpm (constant power).
export function engineBrakeTorque(rpm, e) {
  e = resolveEngine(e);
  return e.brakeNm * Math.min(1, Math.max(0, rpm / e.rpmGov));
}

export function frictionTorque(rpm, e) {
  e = resolveEngine(e);
  return e.tFric1300 * (0.35 + 0.65 * rpm / 1300);
}

// Scania GRS905 with Opticruise, 12 forward gears + 2 crawler [R440 spec sheet, Jun 2014]
export const GEARBOX = {
  name: 'Scania GRS905 + Opticruise',
  ratios: [16.41, 13.28, 11.32, 9.16, 7.19, 5.82, 4.63, 3.75, 3.02, 2.44, 1.92, 1.55, 1.24, 1.00],
  labels: ['CL', 'CH', '1L', '1H', '2L', '2H', '3L', '3H', '4L', '4H', '5L', '5H', '6L', '6H'],
  firstRoadGear: 2,      // index of 1L: crawlers are for heavy starts only
  finalDrive: 2.71,      // single reduction as built on the reference vehicle [Scania chassis
                         // datasheet, VIN YS2R4X20005304641]. 3.08 was one of the ratios on the
                         // R780 sheet; 2.71 is the axle this vehicle actually runs.
  efficiency: 0.92,      // ASSUMPTION, driveline mechanical efficiency
  T_CAP: 2700,           // Nm clutch/gearbox rating [Scania gearbox data sheet: GRS905 max 2700 Nm]
  shiftTime: 0.40,       // s, full torque interruption [Scania press release 21 Sep 2016: GRS905 changes gear in 0.4 s]
};

export const VEHICLE = {
  massLaden: 40000,      // kg, 5-axle combination at the EU legal limit [Dir. 96/53/EC]
  massEmpty: 15000,      // kg, tractor 7,677 kg + trailer ~7,000 kg [R440 sheet kerb 7,677 kg]
  wheelR: 0.52,          // m loaded radius, 295/80R22.5 or 315/80R22.5
  Crr: 0.0055,           // rolling resistance, VECTO standard trailer tyre RRC 5.5 N/kN
  rho: 1.225,            // kg/m^3 air density at 15 C, sea level
  CdA: 5.5,              // m^2, Cd 0.62 x A 8.9 (see report for the source)
  rotFactor: 1.05,       // rotating-mass factor for wheels/axles ASSUMPTION
  brakeDecel: 5.5,       // m/s^2 at full pedal. Was 3.1, which is a comfortable-braking
                         // figure, not a heavy application: a laden 40 t combination at full
                         // pedal on dry asphalt decelerates at 5-6 m/s^2 (0.5-0.6 g, the
                         // friction limit of the tyres, and what the tester asked for).
};

const RPM2RAD = 2 * Math.PI / 60;

// A drive force larger than the tyres can hold does not reach the road. The excess is
// wheelspin, which this model does not simulate (no wheel inertia), so the engine keeps
// its road-speed rpm while the force is capped: first-order, and the part that shows on
// screen - the truck accelerating at the grip limit instead of as if grip were infinite.
function gripClamp(F, tractionMax) {
  if (!(tractionMax > 0)) return F;
  return Math.sign(F) * Math.min(Math.abs(F), tractionMax);
}

// No automated start above 3L, whatever the load. pickStartGear() below picks the
// tallest gear that can still launch the mass, which is right for a laden combination
// but puts a light tractor in 6H: at 7,677 kg it chose the top gear, lugged to 21 km/h
// and then cascaded back down through four gears (0-60 in 12.3 s instead of 6.5).
// 3L is the gear a 40 t combination starts in, so capping there leaves the laden launch
// untouched and keeps a bobtail start sensible.
const START_GEAR_MAX = 6;   // index of 3L in GEARBOX.ratios: hard ceiling, belt and
                            // braces now that the slip-time rule picks the gear
const LAUNCH_RPM = 950;     // the launch governor's target, defined once
const SLIP_TIME_TARGET = 1.5;   // s of clutch slip the start gear may ask for
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export class Drivetrain {
  constructor(opts = {}) {
    this.v = 0;                 // m/s
    this.engine = resolveEngine(opts.engine);   // the engine part this truck is built with
    this.mass = opts.mass || VEHICLE.massLaden;
    this.we = this.engine.rpmIdle * RPM2RAD;   // engine speed rad/s
    this.gear = this.pickStartGear();      // index into ratios
    this.startGear = this.gear;            // the gear this mass launches in: the box may sit
                                           // in it while the clutch takes up, and nowhere above
    this.launchHold = true;
    this.dir = 1;                          // 1 = D, 0 = N
    this.shiftT = 0;                       // seconds left in the current shift
    this.shiftFrom = this.gear;
    this.shiftTo = this.gear;
    this.clutch = 1;                       // 0..1 commanded engagement
    this.accel = 0;
    this.roadLoad = 0;
    this.wheelForce = 0;
    this.engTorque = 0;
    this.clutchTorque = 0;
    this.slipping = false;
    this.shifts = 0;
    this.lastShift = null;
    this.launching = false;
    this.revMatchTarget = null;
    this.cutting = false;
    this.launchHold = true;
    this.cutting = false;
    this.wheelSlip = 0;         // excess drive force over the tyre limit, as a ratio
    this.wheelForceRaw = 0;     // what the tyres were asked for, before the grip clamp
  }

  // Start gear by clutch slip time, not by which gear can just move the load. The old rule
  // took the tallest gear that could launch, which is a fuel heuristic: at 40 t it chose 3L,
  // the fifth of twelve, and the clutch then had to slip from rest to 14.8 km/h - 3.5 s with
  // the engine held at the 950 rpm launch target, which the driver hears as the rpm hanging
  // on take-up. A laden combination starts in first or second, and the slip time is the
  // reason. Slip time rises monotonically with the gear, so the first miss ends the search.
  gearForSpeed(v) {
    // The TALLEST road gear that is not lugging at this speed. Counting up from first instead
    // picks the lowest gear - the highest ratio - and engaging D at 50 km/h then dragged the
    // engine to 6,292 rpm. Counting down finds the gear the box would actually be in.
    for (let g = GEARBOX.ratios.length - 1; g >= GEARBOX.firstRoadGear; g--) {
      const rpm = Math.abs(v) * GEARBOX.ratios[g] * GEARBOX.finalDrive / VEHICLE.wheelR / RPM2RAD;
      if (rpm >= 900) return g;
    }
    return GEARBOX.firstRoadGear;
  }

  pickStartGear() {
    const we = LAUNCH_RPM * RPM2RAD;
    const Te = torqueFullLoad(LAUNCH_RPM, this.engine);   // what the clutch carries while slipping
    let best = GEARBOX.firstRoadGear;
    for (let g = GEARBOX.firstRoadGear; g < GEARBOX.ratios.length; g++) {
      const i = GEARBOX.ratios[g] * GEARBOX.finalDrive;
      const vRelease = we * VEHICLE.wheelR / i;    // road speed at which the clutch locks
      const F = Te * i * GEARBOX.efficiency / VEHICLE.wheelR;
      const a = Math.max(0.05, F / (this.mass * VEHICLE.rotFactor));   // road load ~0 at rest
      if (vRelease / a <= SLIP_TIME_TARGET) best = Math.min(g, START_GEAR_MAX); else break;
    }
    return best;
  }

  get rpm() { return this.we / RPM2RAD; }
  get kmh() { return Math.abs(this.v) * 3.6; }

  ratio() { return GEARBOX.ratios[this.gear] * GEARBOX.finalDrive; }

  // A READ-ONLY SNAPSHOT, NOT A DEBUG HOOK. A stall with the engine driving and the wheels
  // spinning cannot be explained from outside the driveline: the clutch state decides whether
  // the engine's torque ever reaches the road, and nothing outside this file can see it. This is
  // the same kind of surface truck.dbg already offers, it reads existing fields, and it costs
  // nothing per frame because it only runs when someone asks.
  dbg() {
    const i = this.ratio();
    const win = Math.abs(this.v) * i / VEHICLE.wheelR;
    return {
      v: +this.v.toFixed(4),
      accel: +(this.accel || 0).toFixed(3),
      gear: this.gear,
      ratio: +i.toFixed(3),
      Te: +(this.engTorque || 0).toFixed(1),
      Tc: +(this.clutchTorque || 0).toFixed(1),
      we: +this.we.toFixed(3),
      weRpm: +(this.we / RPM2RAD).toFixed(0),
      win: +win.toFixed(3),
      slip: +(this.we - win).toFixed(3),
      wheelSlip: +(this.wheelSlip || 0).toFixed(3),
      clutch: +(this.clutch || 0).toFixed(3),
      locked: !!this.locked,
      slipping: !!this.slipping,
      launching: !!this.launching,
      shiftT: +(this.shiftT || 0).toFixed(3),
      wheelForce: +(this.wheelForce || 0).toFixed(0),
      roadLoad: +(this.roadLoad || 0).toFixed(0),
    };
  }

  // engine torque for a throttle command, rad/s engine speed
  engineTorque(throttle, we) {
    const rpm = we / RPM2RAD;
    if (rpm >= this.engine.rpmGov) return -frictionTorque(rpm, this.engine);   // fuel cut
    if (this.cutting) return -frictionTorque(rpm, this.engine);    // torque cut: fuel off
    if (this.revMatchTarget !== null) {                            // shift: ECU drives to target
      const err = this.revMatchTarget - we;
      return clamp(err * 18, -frictionTorque(rpm), torqueFullLoad(rpm) * 0.6);
    }
    if (throttle < 0.02) {
      // At a standstill the engine only fights its own friction, and the governor holds it
      // proportionally. It used to switch at one rpm - 1.10x friction below 610, full
      // engine braking above - which is a 663 Nm step at the crossing, 1,585 rpm/s on a
      // 4 kg m^2 crank, and it left the engine hunting between 600 and 620 rpm. 1.7 Nm per
      // rpm gives a 0.25 s first-order settle and no overshoot.
      if (Math.abs(this.v) < 0.6) {
        const target = this.engine.rpmIdle + 60;                  // 610 rpm on the 440
        // No friction feed-forward: in this model friction is only a torque the engine
        // returns, not a separate loss on the crank, so adding it here would push the
        // settle point up until the proportional term cancelled it (measured: 732 rpm
        // instead of 610). Pure proportional holds the target with no droop.
        return clamp((target - rpm) * 1.7, -frictionTorque(rpm, this.engine), torqueFullLoad(rpm, this.engine) * 0.5);
      }
      // rolling: the driveline is turning the engine, so motoring plus the retarder
      return -(frictionTorque(rpm, this.engine) + engineBrakeTorque(rpm, this.engine));
    }
    return throttle * torqueFullLoad(rpm, this.engine) - (1 - throttle) * frictionTorque(rpm, this.engine) * 0;
  }

  roadLoadForce(v) {
    return VEHICLE.Crr * this.mass * 9.81 * Math.sign(v) + 0.5 * VEHICLE.rho * VEHICLE.CdA * v * Math.abs(v);
  }

  brakeForce(brake, v) {
    // unchanged from the current build: 3.1 m/s^2 at full pedal, scaled by mass
    return (brake || 0) * VEHICLE.brakeDecel * this.mass * Math.sign(v);
  }

  update(dt, input) {
    const h = 1 / 120;
    const steps = Math.max(1, Math.ceil(dt / h));
    for (let i = 0; i < steps; i++) this.step(dt / steps, input);
    return this;
  }

  // input.tractionMax (N, optional): the drive force the tyres can actually put down.
  // The caller supplies the PREVIOUS step's value, because the axle load it comes from
  // depends on this step's acceleration: one frame of lag at 120 Hz, invisible, and the
  // alternative is a circular dependency inside the step. Omit it and the driveline
  // behaves exactly as before, so nothing that does not pass it changes.
  step(h, input) {
    const throttle = clamp(input.throttle || 0, 0, 1);
    const dir = input.dir === undefined ? 1 : input.dir;
    const tractionMax = input.tractionMax;
    if (dir !== this.dir) {
      // Reverse is only available below 5 km/h. Refusing is a state the driver can see, not
      // a silent no-op - and it must never be reached by slamming the speed to zero, which is
      // what the old code did at any speed.
      if (dir === -1 && Math.abs(this.v) * 3.6 > 5) {
        this.refuse = 'reverse';
      } else {
        this.dir = dir;
        this.refuse = null;
        this.shiftT = 0; this.cutting = false; this.revMatchTarget = null;
        if (dir === 0) {
          // neutral is a disconnect, not a brake: the momentum is untouched and the engine
          // falls to idle because the clutch opens. No engine braking, no brake application.
          this.clutch = 0;
          this.slipping = true; this.locked = false; this.launching = false;
        } else if (dir === -1) {
          this.v = 0;                       // only reachable below 5 km/h, so this is a stop
          this.gear = 0;                    // reverse uses the CL crawler ratio
        } else {
          // D out of N or R picks by the road speed it is actually doing, never by the gear
          // it happened to be in, and it never touches v
          this.gear = this.gearForSpeed(Math.abs(this.v));
        }
      }
    }
    const dirSign = this.dir < 0 ? -1 : (this.dir === 0 ? 0 : 1);

    const i = this.ratio();
    const win = Math.abs(this.v) * i / VEHICLE.wheelR;   // gearbox input shaft, rad/s (positive)

    // ---------- shift state machine: 0.40 s total, documented ----------
    if (this.shiftT > 0) {
      this.shiftT -= h;
      const el = GEARBOX.shiftTime - this.shiftT;   // elapsed
      if (el < 0.12) {                              // A: fuel cut, clutch opens
        this.clutch = Math.max(0, 1 - el / 0.12);
        this.gear = this.shiftFrom;
        this.cutting = true;
        this.revMatchTarget = null;
      } else if (el < 0.28) {                       // B: gear in, ECU rev-matches
        this.clutch = 0;
        this.gear = this.shiftTo;
        this.cutting = false;
        this.revMatchTarget = this.v * this.ratio() / VEHICLE.wheelR;
      } else {                                      // C: clutch closes, still no fuel
        this.gear = this.shiftTo;
        this.clutch = Math.min(1, (el - 0.28) / 0.12);
        this.cutting = true;
        this.revMatchTarget = null;
      }
      if (this.shiftT <= 0) {
        this.shiftT = 0;
        this.clutch = 1;
        this.revMatchTarget = null;
        this.cutting = false;
        this.gear = this.shiftTo;
      }
    }

    const iNow = this.ratio();
    const winNow = Math.abs(this.v) * iNow / VEHICLE.wheelR;
    const slip = this.we - winNow;

    // ---------- engine ----------
    let Te = this.engineTorque(throttle, this.we);

    // ---------- clutch ----------
    let Tc = 0;
    const lockWindow = 1.5;   // rad/s, engage below this
    // ...and let go only above 3.0. With one threshold the clutch flipped across it every
    // step while the engine braked: the +/-38.5 rpm that survived the braking-torque fix
    // is this, and hysteresis takes it to +/-17. Acceleration is unchanged to the
    // hundredth, because a driving clutch never sits near the boundary.
    const lockRelease = 3.0;
    if (this.dir === 0) {
      // neutral: the clutch is open, so no torque reaches the wheels at any speed
      Tc = 0;
      this.slipping = true; this.locked = false; this.launching = false;
    } else if (this.shiftT > 0 && this.clutch < 1) {
      Tc = 0;
      this.slipping = true;
    } else if (throttle < 0.05 && Math.abs(this.v) < 0.6) {
      // rolling to a stop: the automated clutch opens so the engine does not stall
      Tc = 0;
      this.slipping = true;
      this.launching = false;
    } else if (Math.abs(slip) > (this.locked ? lockRelease : lockWindow) && this.clutch > 0.02) {
      this.locked = false;
      this.launching = this.v < 6.0 && this.shiftT === 0 && this.launchHold;
      // slipping: the clutch carries what the engine makes, up to its capacity,
      // while a launch governor holds the engine near 950 rpm
      const launchTarget = LAUNCH_RPM * RPM2RAD;
      let mag;
      if (this.launching && slip > 0) {
        // launch governor: the clutch carries exactly what holds the engine at ~950 rpm
        mag = Math.max(0, Te + 45 * (this.we - launchTarget));
      } else if (Te < 0) {
        // closed clutch, engine braking: the clutch carries what the engine is actually
        // absorbing - motoring friction plus the retarder - and not its own capacity.
        // Using the capacity dragged the wheels through 2,700 Nm on every lift-off, which
        // overshot the 1.5 rad/s lock window and chattered the engine speed: measured in
        // gear 11 at zero throttle, 1340, 1197, 1273, 1347, 1205, 1281, a period-three
        // limit cycle of about +/-85 rpm. The braking figure is the model's own, 1,039 Nm
        // at 2,400 rpm from the sheet's 261 kW, scaled by rpm, plus friction.
        mag = Math.abs(Te);
      } else {
        // closed clutch, engine driving: it drags the engine to the driveline speed, up to
        // its capacity.
        mag = GEARBOX.T_CAP;
      }
      Tc = Math.sign(slip) * clamp(mag, 0, GEARBOX.T_CAP) * this.clutch;
      this.slipping = true;
    } else {
      // locked: one body, engine inertia reflected through the gearing
      const mEff = this.mass * VEHICLE.rotFactor;
      const jRefl = this.engine.j * (iNow / VEHICLE.wheelR) ** 2 * GEARBOX.efficiency;
      const Fraw = Te * iNow * GEARBOX.efficiency / VEHICLE.wheelR * dirSign;
      const Fdrive = gripClamp(Fraw, tractionMax);
      this.noteGrip(Fraw, tractionMax);
      const Froad = this.roadLoadForce(this.v) + this.brakeForce(input.brake, this.v);
      const a = (Fdrive - Froad) / (mEff + jRefl);
      this.v += a * h;
      this.accel = a;
      this.we = Math.abs(this.v) * iNow / VEHICLE.wheelR;
      Tc = Te - this.engine.j * a * (iNow / VEHICLE.wheelR);
      this.slipping = false;
      this.locked = true;
      this.launching = false;
      this.postStep(h, throttle, Te, Tc, Froad);
      return;
    }

    // ---------- slipping / open: two bodies ----------
    this.we += (Te - Tc) / this.engine.j * h;
    if (this.we < this.engine.rpmIdle * RPM2RAD) this.we = this.engine.rpmIdle * RPM2RAD;
    const Fraw = Tc * iNow * GEARBOX.efficiency / VEHICLE.wheelR * dirSign;
    const Fdrive = gripClamp(Fraw, tractionMax);
    this.noteGrip(Fraw, tractionMax);
    const Froad = this.roadLoadForce(this.v) + this.brakeForce(input.brake, this.v);
    const a = (Fdrive - Froad) / (this.mass * VEHICLE.rotFactor);
    this.v += a * h;
    this.accel = a;
    this.postStep(h, throttle, Te, Tc, Froad);
  }

  // The force the tyres were asked for, against what they can hold. The excess is wheelspin:
  // the road never sees it. This is the only place the two numbers meet, so it is the only
  // place a slip figure can be honest - the old one lived in truck.js and compared a force
  // that had already been clamped against the limit, so it could never fire.
  noteGrip(Fraw, tractionMax) {
    this.wheelForceRaw = Fraw;
    this.wheelSlip = (tractionMax > 0 && Math.abs(Fraw) > tractionMax)
      ? (Math.abs(Fraw) - tractionMax) / tractionMax : 0;
  }

  postStep(h, throttle, Te, Tc, Froad) {
    this.engTorque = Te;
    this.clutchTorque = Tc;
    this.wheelForce = Tc * this.ratio() * GEARBOX.efficiency / VEHICLE.wheelR * (this.dir < 0 ? -1 : (this.dir === 0 ? 0 : 1));
    this.roadLoad = Froad;
    if (this.prevV !== undefined && this.prevV !== 0 && Math.sign(this.v) !== Math.sign(this.prevV)) this.v = 0;
    this.prevV = this.v;
    this.decideShift(throttle);
  }

  decideShift(throttle) {
    if (this.shiftT > 0) return;
    if (this.v < 0.4) return;        // a stopped truck has no gear to choose: the start gear owns it
    // shift decisions read the GEARBOX INPUT speed, not the engine: while the clutch
    // slips the two are different, and using the engine made the box climb gears at rest.
    const winRpm = this.v * this.ratio() / VEHICLE.wheelR / RPM2RAD;
    const ref = winRpm;
    const upAt = 1250 + 800 * throttle;      // 2050 rpm at full throttle
    const downAt = 900;
    // A take-up must not hunt gears, but it must not hold a gear that cannot pull either.
    // The old gate was `launching` alone, and launching is true for ANY slip below 6 m/s:
    // a laden combination that reached 5.6 km/h in 9th stayed there at full throttle for
    // 17 s, clutch slipping, input shaft at 234 rpm, because every shift was refused by a
    // box that thought it was still taking up. The gate now holds only while the gear is at
    // or below the gear this mass starts in - the one case where sitting still is right.
    if (this.launching && this.gear <= this.startGear) return;
    if (ref > upAt) {
      let target = -1;
      for (let g = this.gear + 1; g < GEARBOX.ratios.length; g++) {
        const r = this.v * GEARBOX.ratios[g] * GEARBOX.finalDrive / VEHICLE.wheelR / RPM2RAD;
        if (r >= 1300) target = g; else break;
      }
      if (target > this.gear) this.beginShift(target);
    } else if (ref < downAt && this.gear > GEARBOX.firstRoadGear) {
      // Drop to the LOWEST gear that does not over-rev, at most three at a time. One gear per
      // 0.4 s shift is how a lugging box crawls out of the wrong gear: from 9th at 5.6 km/h
      // that is six shifts and 2.4 s with no drive at all. A skip shift is what the box
      // actually does, and the cap keeps it out of the crawler.
      let target = -1;
      for (let g = GEARBOX.firstRoadGear; g < this.gear; g++) {
        const r = this.v * GEARBOX.ratios[g] * GEARBOX.finalDrive / VEHICLE.wheelR / RPM2RAD;
        if (r <= 1900) { target = g; break; }
      }
      if (target < 0) target = this.gear - 1;                 // every gear over-revs: one down
      if (this.gear - target > 3) target = this.gear - 3;     // three at a time, no more
      this.beginShift(target);
    }
  }

  beginShift(to) {
    this.shiftFrom = this.gear;
    this.shiftTo = to;
    this.shiftT = GEARBOX.shiftTime;
    this.shifts++;
    this.lastShift = { from: GEARBOX.labels[this.shiftFrom], to: GEARBOX.labels[to], atKmh: this.kmh, rpm: this.rpm };
  }
}
