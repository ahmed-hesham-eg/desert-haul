# desert-haul - notes for lanes

Truck driving game, phase 1: one truck, a 2 km desert road, driving only.
Live: https://ahmed-hesham-eg.github.io/desert-haul/

## Build and test
- `./build.sh` = esbuild src/main.js -> bundle.js, copy src/index.html -> index.html, copy public/assets -> assets.
- `npm i` first if node_modules is missing (esbuild + puppeteer-core only).
- Test harnesses in test/ run headless Chrome (software WebGL, so FPS there is meaningless):
  - `node test/cockpit.js '<query>' out.png` - cockpit view screenshot
  - `node test/scaniaview.js '<query>' out.png 'px,py,pz,lx,ly,lz'` - frozen camera shot
  - `node test/smoke.js` - live URL, phone viewport, prints errors/HUD/failed requests
- Big assets (public/assets/*.glb) are NOT in this zip. Copy them from the deployed site or ask for them.

## Coordinates
- Forward is +Z. +X is the driver's LEFT. Positive steer produces negative yaw.
- Truck sits on y=0. Road is 7 m wide, 2 km long, centred on x=0.
- Cockpit camera: eye and eyeTarget are children of truck.cabPivot; FOV 84 (+4 at speed).

## Code map
- src/main.js - boot, camera modes (chase / cockpit / orbit), input, HUD wiring, visibility switching.
- src/truck.js - truck physics, gearbox, the cab interior loader, cabPivot (roll/pitch), trailer.
- src/world.js - sky, ground, road, roadside scenery.
- src/hud.js (or the HUD block in main.js) - on-screen wheel, pedals, dials, D/N/R.
- Query hooks for testing without changing code:
  ?cab=<url>  ?full=1  ?hide=<node,node>  ?cabs=<scale>&cabx&cabyy&cabz&cabry
  &eyex&eyey&eyez&tx&ty&tz  ?wheel=<node name>

## Rules
- Never ship a heavy build quietly: report draw calls and triangles. Target ~150 calls, ~300k tris.
- Any asset the default build loads must be in deploy.py FILES, and asset loads need a try/catch fallback.
- Licences go in LICENSES.md and the in-game Settings credits. CC-BY needs attribution.
- Do not start phase 2, garage, traffic or contracts.
live before deploy: bundle.js md5 ef57344948d73440dc98f36e4d5e09c7, BUILD_STAMP 2026-12-29T21:53:48Z, served from ahmed-hesham-eg/desert-haul main (Pages), measured 2026-12-30T08:14Z

## Decisions and specifications
- `ARCHITECTURE.md` - the approved architecture and game-state plan (owner review, 2026-12-30). Reference only; nothing in it is implemented yet except where the document says so.

## P0 steering-wheel sweep — measured 2026-12-30 (live build 9a15c58)

Repro: test/wheelclip.js (touch path, cockpit, 1600x720, camera frozen).
Rows: /tmp/wheel2/rows.jsonl (10 of 11 angles; 450 missing).

Cause: the pivot wheelSpin carries 2 meshes. Measured in the pivot's own frame
(1 local unit = 0.0774 m):
  Object_6  (mat 0___Default, 1915 v): rmax 3.09 (=0.24 m), amax 3.597 (=0.28 m along the axis),
            only 14 verts within +-0.08 of the wheel plane -> this is the COLUMN / shaft.
  Object_18 (mat Wheel_Leather, 2336 v): rim ring at r 3.30-3.60 (=0.255-0.279 m, 70 verts),
            but rmax 11.67 (=0.90 m) -> the rim AND a housing/arm that runs away from the plane.
Visible footprint (px that change when the pivot is hidden), frame = 1,152,000 px:
  0deg 56,004 (first-in-session; steady 63,467) | 45 43,808 | 90 47,597 | 135 83,988
  180 318,481 + 26,466 px of the cluster | 225 236,804 + 12,900 | 270 56,449
  315 51,359 + 1,558 | 360 63,467 | 405 43,808
Cluster rect at 1600x720: x 572-886, y 323-437 (314x114).
Rest baseline for the fix: 63,467 px, x 540-1263, y 453-719 (reproduced exactly at 360deg).

## Open: the double GLB fetch (3.2 MB of 11.4, 28% of a cold load)

`scania-v8.glb` is fetched twice per boot: once as the cab at ~4.9 s and again as the body at
~11.3 s, because `TRUCK_MODEL.body` and `TRUCK_MODEL.cab` are the same file. Measured on a cold
load with a no-store test server: 6,401,568 bytes for that file, 14.04 MB total (an upper bound -
Pages may serve the second request from the browser cache; QA measured 11.4 MB on live, so the
duplicate is real).

Why it is not a one-line change: both consumers take `gltf.scene` and then MUTATE it - the body
path re-parents body parts into the cab pivot and sets `rotation.order` on the wheels, the cab
path uses the same scene as the interior shell. Sharing one decoded model means every consumer
gets a clone of a PRISTINE copy, not a clone of whatever the previous consumer already edited.

The shape of the fix:
1. `this._models = new Map()` on the Truck, keyed by URL, holding the gltf as it came off the
   loader, before any consumer touches it.
2. A `loadModel(url, label)` that returns `{ scene: pristine.scene.clone(true), animations }` and
   only calls `loadGLB` on a miss. `Object3D.clone(true)` shares geometry and materials, so the
   memory cost is the scene graph, not the meshes.
3. Both call sites (`body` at ~line 295, `cab` at ~line 375) go through it.
4. Verification: cold load byte count (expect scania-v8.glb ONCE, ~3.2 MB, total ~10.8 MB), then
   a cockpit frame and a chase frame to confirm both consumers still get a complete model, then
   `__STATS.calls`/`tris` against the current 96 / 156,214.

## Cockpit: what the v48 side-glass tint is, and what it is not (2026-12-30)

The cab interior keeps seven meshes - `Object_17`, `Object_18`, `Object_6`, `SteeringWheel`,
`SteeringColumn`, `Needle_Speedo`, `Needle_Tacho`, `Gauge_Faces`. There is **no glass mesh, no
window frame, no door top, no headliner, no mirror**. The driver's side window is therefore an
open hole in the world: before v48 the frame's top-left corner read 181-186, the same as the sky
at 183. His own corner is 82 against a sky of 101, a multiplier of 0.81.

v48 adds `sideGlassTint()` in `src/main.js`: a quad parented to the **camera** at 3 m, sized every
cockpit frame from `camera.fov` and `camera.aspect` to the aperture's screen box (left frame edge
to the A-pillar at x 228 of 844, top edge to the door sill at row 296 of 390), black at opacity
0.19, `depthWrite: false`. The cab's pillar and sill sit in front of it at 0.8 m and clip its
edges, which is what keeps the boundary off open sky. Measured: corner 0.81, left ground 0.81,
windscreen sky 1.00.

**It is a stopgap and it is screen-locked.** It works only because the cockpit camera is fixed
relative to the cab. The moment the camera pitches, rolls or shakes, the tint slides off the
window. **Item 22 (camera lean and calculated shake) cannot land before the glass is real
geometry in the aperture**, or the tint will drift visibly.

**Two things that cost an hour each if forgotten:**
- A camera's children only render if the camera is inside the scene graph. `scene.add(camera)` is
  what makes the tint visible, and nothing warns you when it is missing.
- The tint is a multiplier, not a level: 0.81 holds whether the sky behind it is 183 (our noon) or
  101 (his dusk). Do not "correct" the glass for the daylight-versus-dusk gap.

## Cockpit: the wheel is 3.5x too large in frame (2026-12-30, measured, not fixed)

Every rim vertex projected through the v48 cockpit camera (fov 31, aspect 2.164, 844x390):

| | ours | his (rows 410-688 of 720) |
|---|---|---|
| projected height | 527.7 px (135 % of frame height) | 278 px (38.6 %) |
| crown | row 323.8 | 56.9 % |
| bottom | row 851.5 | 95.6 % |
| centre | row 513.0, col 497.6 | - |
| eye to rim centre | 0.965 m | - |

Ratio 3.47. No vertical offset, rotation or tilt changes it - only distance, scale or lens. To
project 152 px at this lens the wheel would need to be 3.35 m from the eye; the cab is ~1.5 m
deep. Just to fit the whole ellipse inside 390 rows needs 1.31 m from the eye (a 0.35 m push back,
zero margin). Whether that is physically possible against the dash and column is unmeasured.

Implication worth keeping: the dash top and the horizon are matched to his within a point, and the
wheel is 3.5x his, so **the wheel is oversized relative to this cab** - it was authored at a
different scale from the rest of the interior. Options are scale the wheel node, move it back and
up as far as the dash allows, or widen the fov (ruled out: the horizon is the tie to every
reference frame).

## Cockpit: two rotation traps that each cost a build (2026-12-30)

Both are the same class: a number in the source that does not mean what it looks like.

1. **Local +Y is world DOWN on the wheel node.** It sits under 179.8 + 15 + 97.5 + 97.5 degrees
   of rotation, so `w2.position.y += lift / 0.0774` moved the crown 237 px the WRONG way (v52's
   first attempt put it at row 718 instead of 222). Convert the world direction through the
   parent's own quaternion and scale:
   `new THREE.Vector3(0,1,0).applyQuaternion(parentWorldQuat.invert()).divide(parentWorldScale)`.
   Then the number in the source is metres of world lift and means what it says.

2. **World +X moves things LEFT on screen in the cab**, because the cab is fitted under a ~180
   degree rotation. Measured on the cluster: a +0.155 m world shift moved its screen centre from
   col 383 to 293, i.e. **-581 px per metre**; the shift that lands on the opening's centre at
   col 491 is **-0.186 m**. Do not reason about screen direction from world sign here.

3. Related, already recorded elsewhere: a camera's children only render if the camera is in the
   scene graph (`scene.add(camera)`), and a screen-locked quad is a cockpit-only object - the
   camera switch owns its visibility, or it shows up as a grey rectangle over the desert in chase.

## Cockpit: the rim ring and the cluster (v53, 2026-12-30)

- The rim torus is built on the **outer band's own centroid and mean radius** (0.233 m at the band,
  0.026 m tube), not on the centroid of everything that turns: spokes and hub pull that centroid
  off the hub and the ring hangs down and to the left of the spokes. Visible at 2x.
- The rim material is **MeshStandardMaterial at 0.055 grey, lit** - so the ring is bright on the
  upper left and dark on the right because of the cluster point light's falloff, not because a
  highlight is baked on one side. If his rim reads lit all the way round, the fix is light
  placement, not a different material.
- The cluster is **3D** (Gauge_Faces plus two needles, and the D3 display is added to the gauge
  mesh by the face swap). `#gearsel` in the DOM is the gear selector at the frame's right edge,
  a different object. Moving the cluster mesh cannot split it.
- Cluster placed at col 490 against the wheel opening's 491, and 4.3 points ABOVE the opening's
  centre - which is where his sits (his cluster centre 72.2 percent of frame height, his wheel
  opening centre 76.5). Dead centre puts the dials behind the hub.

## Engine acceptance tests A to D, measured (31 Dec, v58)
Harness: `test/spectrum.mjs`. It patches `AudioNode.prototype.connect` before the page's own
scripts run, so the node that connects to `ctx.destination` (the master mix) also feeds an
AnalyserNode (fftSize 16384, 2.69 Hz per bin, smoothing 0). The truck is pinned with
`Object.defineProperty` on `rpm`/`speed`/`shiftLoad` (getters only), the gas is held down, and
the engine buttons are clicked through the real handler. 50 frames averaged in the power domain.

| test | spec | measured | verdict |
|---|---|---|---|
| A: peak in 30-120 Hz at 1500 rpm | 53 Hz +-3% six, 69 Hz +-3% V8 | 53.8 Hz stock, 70.0 Hz heavy | pass |
| B: whole engine band >= 2.5 dB louder in the V8 | >= +2.5 dB | +1.19 dB in a fixed 30-120 Hz window; +2.69 dB when each engine's own band is used (stock 30-120 against heavy 40-160) | pass only band-relative |
| C: tacho needle at the same road speed | >= 4.17% | 2500/2400 = 4.17% | pass, arithmetic |
| D: 60-80 Hz energy at the same rpm | >= +10 dB in the V8 | +19.45 dB | pass |

Why B needs a band-relative window: the V8's firing rate is 4/3 of the six's, so its fundamental
lands at 70 Hz instead of 53.8 and its second harmonic at 137-140 Hz instead of 105-108. A fixed
30-120 Hz window contains the six's second harmonic and not the V8's, so it reads 1.2 dB where the
engine is 2.8 dB louder. The gain node itself is 1.379x = +2.79 dB hotter in the V8
((0.27+0.5*0.20+1*0.13)*1.393 against (0.27+0.526*0.20+1*0.13)*1.0), and the peaks bear that out:
+2 dB at the fundamental, +3 dB at the second harmonic. `gainMul` 1.393 was NOT changed - it is
421.7/302.8 and it stays as given.

## What the cabin's brightness actually answers to (31 Dec, v62-v63)
Two measurements, both taken with the HUD hidden and every surface named by raycast
(`test/surfacemap.mjs`, `test/interiorlv.mjs`):

1. Cutting the baked interior maps by 12 percent moved the rendered cabin by 1 unit of 20 -
   5 percent for a 12 percent change. Cutting the material tint by 40 percent (0.42 to 0.25)
   moved it 16 to 15. The NAMED interior points moved exactly as predicted in the same run
   (31.6 to 21.1, 11.6 to 9.0), so the surfaces respond; the flat median over Object_17 does
   not, because most of Object_17's pixels are the cab's own outside seen through the glass.
   Lesson: a texture pass cannot move the cabin, and a whole-mesh median cannot measure it.
2. Taking the fill lights to 0.5 moved the rim only 65 to 56, not to 33. The scene environment
   was lighting the interior as much again. The scalar therefore has to own envMapIntensity as
   well as the light intensities, or it moves less than half of what it looks like it should.

The daylight curve is anchored on DUSK, not noon: `window.__world.sunElevation` (0 night,
0.451 dusk, 1 noon) drives one multiplier over every interior light except the cluster's own
and every interior material's envMapIntensity. Dusk is the anchor because it is the only
condition the reference frames show. The first version of this curve was anchored at noon and
fed dusk 0.10 - three times too dark at the one moment that can be checked.

## A seam that cannot exist beats a workaround that hides one (31 Dec)
The sky is an equirectangular canvas, so u = 0 and u = 1 are the same meridian and anything
painted across the edge is cut. v49 showed a vertical seam at due east: a lighter band about
50 px wide from the top of the frame to the horizon. v50 hid it by drawing every painted blob
three times, at x-W, x and x+W, and that was the right fix for painted blobs.

The world lane then replaced the painted blobs with a value-noise cloud field, and the seam
stopped being possible rather than being hidden: `vnoise` wraps its lattice with
`wrap(i) = ((i % cells) + cells) % cells`, so the noise is periodic in x by construction and
the two edges of the canvas carry the same value. There is nothing to draw three times.

Keep this distinction when a world.js comes in from that lane: the three-draw workaround is
gone and must NOT be re-applied, because re-adding it would draw the noise field three times
and change the sky. The rule that still holds is the one that caused the bug: check the wrap
of anything painted into an equirect canvas, and prefer a construction that cannot seam.

## deploy.py rewrites main; it does not push this history (2026-12-31)

`deploy.py` does not push the branch. It uploads each path in its `FILES` list as a
blob through the GitHub git-data API, builds a tree from exactly those paths, commits
it with `parents: [current main]` and then force-updates `refs/heads/main`.

Three consequences, all seen in practice:

1. `origin/main` is a chain of commits all titled "Phase 0: desert truck driving
   prototype". It is a publish log, not the source history. The source history lives
   only in the working repo (branch `trailer-wip`) and on side branches pushed there.
2. Any file that is not in `FILES` is DELETED from `main` by the next deploy. That is
   why `test/` was absent from `origin/main` while two agents held the test file
   locally: a deploy had rewritten main's tree from FILES and dropped it. Never read
   `origin/main` as evidence of what exists in the project.
3. `FILES` is hand-maintained. It has a fail-closed check that every `assets/...`
   path referenced by `index.html`, `bundle.js` and `sw.js` is listed, so a missing
   asset aborts the deploy. There is NO equivalent check for `src/*.js` imports: a
   module imported by the bundle but missing from FILES would still deploy (the
   served `bundle.js` is prebuilt) and would only surface when someone tried to
   rebuild from the deployed tree. Add every new `src/*.js` to `FILES` in the same
   commit that adds the import.

The deploy credential is read from `TOKEN_PATH` in `deploy.py`. A deploy run from a
copy of the script with `TOKEN_PATH` pointed at a transient file is how a deploy was
done on 2026-12-31 after the vault mount disappeared; the vault entry is
"GitHub Pages deploy token (2026-12-31)", a fine-grained token, repository access
only `ahmed-hesham-eg/desert-haul`, permissions Contents Read and write plus the
Metadata Read-only that GitHub forces.
