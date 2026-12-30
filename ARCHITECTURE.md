# Desert Haul - architecture and game states

**Status:** reference document, approved by the owner on 2026-12-30. It describes the architecture the
project is built to from here on. **Almost none of it is implemented yet**; where something already
exists, this document says so and names the file. Nothing in this document changed the build that was
live when it was written.

**Source:** the owner's architecture review, reproduced in full in [Appendix A](#appendix-a-the-specification-as-sent).
His state names are kept exactly as he wrote them. Where this document adds a definition, it is because
the plan needed one, and it is marked as such.

---

## 1. Core game states

| State | What it means | What exists today | Interface it will need |
|---|---|---|---|
| `BOOT / ASSET_GATE` | Every model and reference must be loaded and verified before play; **no build or frame without a matching timestamp**. | Partly real. `src/version.js` carries `BUILD_STAMP`, `build.sh` writes it on every build, and the stamp is rendered in frame bottom-left. Assets load through `src/main.js` with per-load try/catch and a progress bar; there is no hard gate that refuses to start on a missing or mismatched asset. | `AssetGate.check(): {ok, missing[], stamp}` - manifest of required assets + expected build stamp; the start button stays disabled until `ok`. |
| `FREE_ROAM_BOBTAIL` | Driving the tractor alone, no trailer: lower mass, lower drag, **a completely different acceleration**. | Does not exist. The trailer is permanently attached; the physics always runs the laden 40 t profile. | `VehicleProfile` selected by state - see §3.2. |
| `JOB_SELECT_DISPATCH` | Choosing the job/load, and fixing the trailer pickup point and the delivery point. | Does not exist. One road, one fixed 2 km route, no jobs. | `Job {id, load, pickup: {x,z}, dropoff: {x,z}, mass}` + a dispatcher that writes the current job into the world and the HUD mission strip. |
| `COUPLING_APPROACH_DOCK` | Reversing to align with the trailer at the fifth wheel, **with a readiness indicator for the coupling**. | Does not exist. | `Hitch {state: DETACHED/IN_RANGE/LOCKED, distance, angle, offset}`; readiness shown when distance and angle are inside the capture window. |
| `COUPLED_HAUL` | Full combination: total mass drives drag, braking and consumption. | This is the only mode that exists today (40 t laden, `VEHICLE.massLaden` in `src/driveline.js`). | Same `VehicleProfile` switch as bobtail; total mass = tractor kerb + trailer tare + load. |
| `UNCOUPLING_PARK` | Dropping the trailer at the delivery or parking point, leaving it where it stands, and returning to `FREE_ROAM_BOBTAIL` or `JOB_SELECT_DISPATCH`. | Does not exist. | `Hitch.detach()`; the dropped trailer keeps its own world transform and becomes a map object (see `MINIMAP_ROUTE_GUIDANCE`). |
| `CAMERA_MODE_CONTROLLER` | A clear separation of three views: `COCKPIT_VIEW` (bottom HUD hidden entirely, cabin fixed, interior cluster), `CHASE_VIEW` (chase gauges and HUD as measured for the phone), `EXTERIOR_INSPECT` (body review, right-front wheel, coupling with the trailer). | Three views exist as `camMode` in `src/main.js`: **`chase`, `cockpit`, `orbit`**. Cockpit already hides the bottom HUD. The third view is named `orbit` today, not `EXTERIOR_INSPECT`. | `CameraController.set(view)`; `orbit` is renamed or aliased to `EXTERIOR_INSPECT` when that state is built - the code is not renamed now (§6). |
| `PAUSED / BUILD_FREEZE` | Simulation, audio and physics stop, **while the published build reference is preserved**. | Does not exist. `window.__FREEZE` exists but only stops the camera update; the simulation keeps running. | `Pause.begin()/end()` freezing the fixed-step accumulator, the audio graph and the HUD clock, keeping `BUILD_STAMP` readable on screen. |

---

## 2. Systems he named as missing, and deferred

His instruction: the implementation may wait, but **the interfaces and the data sources are recorded now**.
Each entry below is an interface with a name and a data source, not an implementation.

### 2.1 Trailer lifecycle and hitch joint
- **Interface:** `Hitch` - `state` (`DETACHED` / `IN_RANGE` / `LOCKED`), `attach()`, `detach()`, `trailerPose`.
  A dropped trailer keeps its own position and heading in the world and stays where it was left.
- **Data sources:** trailer model `assets/semi_trailer_v2.glb` (in the tree); fifth-wheel position derived
  from the tractor model, not typed in; trailer tare mass to be declared (§4).
- **Today:** the trailer is a fixed child of the truck (`trailerPivot` in `src/truck.js`). No attach, no detach,
  no stored pose.

### 2.2 Dynamic mass and aero profile
- **Interface:** `VehicleProfile {mass, cg, frontalArea, Cd, brakeLimit}` with two named instances,
  `BOBTAIL` and `COUPLED`, swapped in one tick (§5, rule R2).
- **Data sources:** tractor kerb mass **7,677 kg** (Scania R440 sheet, published); laden combination
  **40,000 kg** (project target, already the physics input). **Frontal area and drag coefficient for the
  tractor alone have no published source in our material** - they are declared tuning values (§4).
- **Today:** a single `VEHICLE` block in `src/driveline.js` (`massLaden`, `massEmpty`, `CdA`, `Crr`).
  Config-driven, but one profile only.

### 2.3 Pneumatic and brake states
- **Interface:** `AirSystem {tankPressure, compressorOn, brakeApplied, releaseEvent, lowPressureWarning}`
  with the warning thresholds hung off the pressure value rather than hard-coded in the HUD.
- **Data sources:** **no tank pressure figure from any source** - the working pressure and every threshold
  are declared tuning numbers (§4). The licensed air audio is in the tree (`assets/air.ogg`).
  Engine brake: **261 kW** is the published figure for this engine and is the value the audio and the
  deceleration are tied to; the torque curve already exists as `engineBrakeTorque(rpm)` in `src/driveline.js`.
- **Today:** no air system at all. `air.ogg` is loaded and played, but not driven by any pressure state.

### 2.4 Drivetrain state machine
- **Interface:** `DrivetrainState` - `IDLE_COLD`, `LAUNCH_SLIP`, `SHIFT_DISENGAGE`, `SYNC_MATCH`,
  `LOCKED_DRIVE`, exposed read-only for the HUD, the audio bus and the tests.
- **Data sources:** the model already in `src/driveline.js` (12+2 gearbox, final drive 3.08, 2,300 Nm flat
  1,000-1,300 rpm, 0.40 s torque cut, clutch slip, engine brake).
- **Today:** **the physics already does all five of these.** They are behaviour, not named states:
  the launch slip, the torque cut, the synchronisation and the lock all exist in `Drivetrain.step()`.
  **This item is naming and exposing something that already works - it is not new work, and nobody should
  rebuild it.** The separation he asks for (published Scania figures vs tuning) is recorded in §4.

### 2.5 Cockpit interaction states
- **Interface:** `CockpitState {indicators, lighting, centreDisplayWarnings, hands, eyeHeight}`.
- **Data sources:** indicators and lighting are state the simulation owns; **hand positions and eye height
  are visual tuning values**, recorded as such, measured against his own cockpit photo at 1600x720.
- **Today:** the centre display draws gear, speed and rpm only. No indicators, no lighting state, no hands.
  Eye height is a fit constant in `src/truck.js` (`EY`, `EZ`, `TILT`).

### 2.6 Audio bus states
- **Interface:** `AudioBus` - sounds bound to **events** (couple/uncouple, air brake, shift, warnings),
  not started ad hoc; one state per event with a defined start and end.
- **Data sources:** the licensed audio set in `assets/` (`idle.ogg`, `engine.ogg`, `tyre.ogg`, `air.ogg`),
  ledger in `LICENSES.md`. **The ledger currently records only `engine.ogg`** - the other three are in the
  tree and licensed but not written up; that gap is recorded here and left alone (§6).
- **Today:** `src/controls.js` loads engine, tyre and air and mixes them from rpm and throttle. No event bus.

---

## 3. States added to the plan

### 3.1 `MINIMAP_ROUTE_GUIDANCE`
Joins the **trailer lifecycle itself**, not a later milestone: the moment detach exists, a dropped trailer
must be marked on the minimap. Otherwise the first thing that happens when he unhooks is that he loses the
trailer. Interface: the minimap reads `Hitch.state` and `trailerPose` and draws the trailer marker plus a
bearing from the truck.

### 3.2 `DAMAGE_LIGHT / WEIGHT_STATION`
A later milestone, and the reason it belongs in the plan: **a weigh station is what gives the mass a visible
reason to exist.** Without one, the 40 t is a number in the code that only shows up as slow acceleration.
Interface: `WeighStation {axleLoads, grossMass, legalLimit, verdict}`; the light and the stopping distance
hang off the same profile that drives the physics.

---

## 4. Declared tuning values versus published figures

The line between the two is part of the plan, and every number below must carry its own label wherever it
appears in code, HUD or documentation.

| Value | Number | Status |
|---|---|---|
| Tractor kerb mass | 7,677 kg | **Published** - Scania R440 sheet |
| Laden combination mass | 40,000 kg | Project target (physics input) |
| Engine brake | 261 kW | **Published** for this engine |
| Gearbox | 12+2, final drive 3.08, 2,300 Nm flat 1,000-1,300 rpm | **Published** |
| Tractor-alone frontal area | - | **Declared tuning** - no source in our material |
| Tractor-alone drag coefficient | - | **Declared tuning** - no source in our material |
| Air tank pressure and its warning thresholds | - | **Declared tuning** - no source in our material |
| Hand positions, eye height | fit constants | **Declared tuning** - measured against his photo |

---

## 5. Mandatory rules

- **R1.** No mass, drag coefficient or gauge layout may be hard-coded inside a single script. All three are
  **config- or state-driven**, so a second vehicle profile or a second cluster can exist without a rewrite.
- **R2.** Any transition between `FREE_ROAM_BOBTAIL` and `COUPLED_HAUL` updates **physics, HUD and audio in
  the same tick**. No frame may show the new mass with the old gauges, or the old sound with the new mass.

---

## 6. Collisions with the code as it stands

Recorded here, **not fixed**: the build he is testing on his phone must not move underneath him.

1. **`orbit` vs `EXTERIOR_INSPECT`.** The third camera view is called `orbit` in `src/main.js`. His name for
   the same view is `EXTERIOR_INSPECT`. One name must win before the state is built; until then, code and
   document disagree on purpose.
2. **Gauge layout is hard-coded.** The cluster face and its dial centres live as constants inside
   `src/interior.js` (centres 270.5 / 1008.5, y 265.5, r 204 in a 1280x512 sheet). This is exactly what R1
   forbids. It is recorded, not touched.
3. **`window.__FREEZE` is not `PAUSED`.** It stops the camera, not the simulation. Anyone reading the flag
   as a pause will be wrong.
4. **The trailer has no existence of its own.** It is a child of the truck; there is no pose to remember and
   nothing to draw on the map until §2.1 exists.
5. **The audio ledger is incomplete.** `LICENSES.md` records `engine.ogg`; `idle.ogg`, `tyre.ogg` and
   `air.ogg` are in the tree without a ledger entry.
6. **`__MANUAL` / `__step` exist in the build.** They are a capture-harness hook: with `__MANUAL` unset the
   loop steps the simulation on the real clock exactly as before, and `__step(n)` is never called. They are
   inert and are documented in `src/main.js` next to the branch.

---

## Appendix A: the specification as sent

Verbatim, 2026-12-30, in the owner's own words.

> مراجعة الاستشاري — تثبيت الخطة المعمارية وحالات اللعبة (Architecture & State Machine Spec)
> ​عشان نكمل بناء Scania R440 ومراحل اللعبة اللي جاية من غير إعادة هيكلة أو hardcoding، مطلوب تثبيت الخطة المعمارية التالية كمرجع موحد في المشروع (مع إبقاء اللايف الحالي كما هو لحد ما نخلص المراجعة):
> ​1. حالات اللعبة الرئيسية (Core Game States)
> ​BOOT / ASSET_GATE: التحقق من تحميل الموديلات والمراجع، وقفل أي لقطة/بيلد بدون timestamp مطابق.
> ​FREE_ROAM_BOBTAIL: قيادة الشاحنة (الرأس) لوحدها بدون تريلا (كتلة أقل، مقاومة هواء أقل، تسارع مختلف تماماً).
> ​JOB_SELECT_DISPATCH: اختيار المهمة/الحمولة وتحديد نقطة استلام التريلا ونقطة التسليم.
> ​COUPLING_APPROACH_DOCK: الاقتراب والرجوع بالضهر لمحاذاة التريلا عند نقطة الـ fifth wheel مع إظهار حالة الجاهزية للربط.
> ​COUPLED_HAUL: حالة الربط الكامل (شاحنة + تريلا)، وتفعيل الكتلة الإجمالية (mass) وحسابات السحب/الفرملة/الاستهلاك.
> ​UNCOUPLING_PARK: فك التريلا في نقطة التسليم أو الموقف، وترك التريلا في مكانها، والعودة لـ FREE_ROAM_BOBTAIL أو JOB_SELECT_DISPATCH.
> ​CAMERA_MODE_CONTROLLER: فصل واضح بين:
> ​COCKPIT_VIEW (إخفاء الـ HUD السفلي بالكامل، تثبيت الكابينة، الكلاستر الداخلي).
> ​CHASE_VIEW (عدادات المطاردة والـ HUD حسب قياس الموبايل).
> ​EXTERIOR_INSPECT (مراجعة البودي، العجلة الأمامية اليمين، والربط مع التريلا).
> ​PAUSED / BUILD_FREEZE: إيقاف المحاكاة والصوت والفيزياء مع الحفاظ على مرجعية البيلد المنشور.
> ​2. الحالات والأنظمة الناقصة من المرجع (لازم تدخل في الخطة المعمارية الآن)
> ​حتى لو تنفيذها مؤجل لمراحل لاحقة، لازم واجهاتها (Interfaces) ومصادر بياناتها تكون متسجلة في الخطة من دلوقتي:
> ​دورة حياة التريلا (Trailer Lifecycle & Hitch Joint): نقطة ارتكاز قابلة للربط والفصل (Attach / Detach)، حالة وجود تريلا من عدمه، وحفظ موقع التريلا المتروكة في الخريطة.
> ​الفيزياء الديناميكية للحمولة (Dynamic Mass & Aero Profile): تبديل لحظي بين bobtail وcoupled (الوزن الإجمالي، مركز الثقل، frontal area، drag، وحدود الفرامل) بدل أرقام ثابتة.
> ​حالات نظام الهواء والفرامل (Pneumatic & Brake States): ضغط الخزان، صوت التعشيق/التحرير، engine brake (261 kW)، وتنبيهات انخفاض الضغط.
> ​حالات ناقل الحركة والكلتش (Drivetrain State Machine): IDLE_COLD، LAUNCH_SLIP، SHIFT_DISENGAGE، SYNC_MATCH، LOCKED_DRIVE، مع فصل صريح بين مواصفات Scania المنشورة ومعاملات الضبط (tuning).
> ​حالات الكابينة والتفاعل البصري (Cockpit Interaction States): إشارات الاتجاه، الإضاءة، التحذيرات في شاشة المنتصف، ومواضع اليدين/ارتفاع العين.
> ​حالة الصوت (Audio Bus States): ربط الأصوات المترخّصة بأحداث حقيقية (الربط/الفصل، الفرامل الهوائية، النقلات، التحذيرات) بدل التشغيل العشوائي.
> ​3. قواعد الإلزام المعماري (عشان نتفادى أخطاء الماضي)
> ​ممنوع ربط mass أو drag أو gauge layout بأرقام ثابتة داخل سكريبت واحد؛ لازم يكونوا config/state-driven.
> ​أي انتقال بين FREE_ROAM_BOBTAIL وCOUPLED_HAUL لازم يحدّث الفيزياء والـ HUD والصوت في نفس الـ tick.
> ​البنود المفتوحة الحالية (توصيل أصوات الفرامل والهواء، اليدين على الطارة وارتفاع العين، وحسم عدادات المطاردة بلقطة موبايل واضحة) تفضل في طابور التنفيذ الحالي بدون تعطيل.
> ​حاجة إضافية أنصحك تزودها في خطتك (لو حابب)
> ​حالة DAMAGE_LIGHT / WEIGHT_STATION: حتى لو بسيطة في البداية (تأثير الوزن الزائد على مسافة التوقف، أو فحص الحمولة).
> ​حالة MINIMAP_ROUTE_GUIDANCE: ربط الخريطة المصغرة بنقطة التريلا عند الفصل عشان متضيعش التريلا لما تسيبها وتاخد مهمة تانية.
