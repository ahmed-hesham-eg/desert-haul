# Geometry facts, recorded so they are not re-litigated

Every line here was measured on the drawn model, most of it more than once by more than
one lane, and several of them were raised as defects and then withdrawn. Read this before
running a vertex or ray test against the rig.

## The front arch wraps the wheel, and that is correct

A vertex-in-cylinder test against the front-left tyre at full lock finds 185-219 vertices
inside it. They belong to the arch lip (`Object_31` region). An arch legitimately covers
the top of a wheel; it is not the tyre passing through a panel.

The outboard ray test is the one that answers this, and it answered no: 216 rays from 1.0 m
outboard of the tyre, first visible hit classified - 158 tyre first, 58 body first, no ray
passing through nothing. Body covers the tyre from 0 to 60 degrees (the arch lip); the tyre
is the first surface from 120 through 330 (front, underside, rear of the wheel). **No angle
where the tyre comes through a panel that should cover it.**

Do not cut `Object_31`. It was reported as a side skirt clipping the tyre and that report
was withdrawn by the lane that made it.

## The drawn wheels are the physics wheels

At full lock the drawn Scania wheels read 44.6 / 32.8 degrees against a true Ackermann
43.7 / 33.5, within 1.0 degree, on v35 and v36. The 0.62 visual factor is gone and must not
be reintroduced. The hidden `semi-truck/wheel_FL` and `wheel_FR` nodes carry the same pair
and are `visible: false`; a traversal that picks them up will report a rear wheel inside a
front tyre, which is impossible and is the test's fault.

## Wheel nodes

- Axle axis is the wheel node's **local X** (spin on `rotation.x`, steer on `rotation.y`,
  `rotation.order = 'YXZ'`). A cylinder on X is correctly oriented.
- Tyre radius 0.535 m, so the diameter is 1.07 m. A 1.01 m reading is a diameter, not a
  width. The extent along X is the tyre width, about 0.30 m.
- The node origin is on the wheel's geometric centre; no pivot work is needed to spin it.

## Leaf meshes, not groups

- Nose: `Object_14`, world z max 11.333. **The mirrors are `Object_7` (left, z to 11.455)
  and `Object_2` (right, z to 11.442) and are 3.11 m wide across.** A box taken off the
  group, or off a mirror, gives a 4 m cab and a 3.11 m tractor width. Both are wrong.
- Cab rear wall: `Object_15` at z 8.604. Cab shell: `Object_13`, roof at y 4.242.
- Chassis: `Object_16`, `Object_17`.
- The cab-to-trailer gap is measured from `Object_15`, not from the group box. The group
  box reaches back to the chassis and produced a phantom 3.36 m overlap once.

## Landing legs

Two pairs, and they are not in the trailer body's subtree. Visible pair `landing_leg_L` /
`landing_leg_R` at z 5.868-6.121, feet y 1.185 (retracted, about 0.30 m above the trailer
floor line). Hidden pair at z 7.223-7.477, y 0.303-0.850. They are 1.355 m apart in z, so on
uncoupling the legs would appear 1.355 m behind the retracted pair. Nothing to do while the
trailer is coupled; see the note at `setCoupled` in `src/truck.js`.

## Collision footprint

`collideBarriers` tests one flat list of eight points - four tractor, four trailer - against
the barrier list only. There is no tractor-against-trailer test, so the rig cannot jam
against itself. The tractor and trailer boxes overlap by design.

## The pattern behind six of tonight's defects

Every one of these was a number that described a distance between two things, and was true
until one of those things moved:

- `HITCH_BACK` (coupling to drive axle) - stale by 2.644 m after the trailer move
- `TRAILER_LEN` (hitch to trailer axle group) - 7.4 against a drawn 8.960
- `TRAILER_LEN_B` (hitch to tail, used by the collision set) - 7.35 against a drawn 5.69,
  which put 1.66 m of trailer that does not exist into the barrier test
- `WHEELBASE` (3.70 against the drawn 3.857)
- `TURN_R_REAR` (a radius held while the lock angle was derived from it, so a longer
  wheelbase turned *tighter*; the physical stop is the input, the radius is the result)
- the `2.20` hitch offset hardcoded in `hitchLabel()` in `main.js`

**Rule: any constant that describes a distance between two parts is re-derived whenever
either part moves, and it lives in exactly one place.** `truck.hitchBack` exists so a
distance test cannot carry its own copy.

## Displays disagree with the model

Four separate defects were a display showing something other than the state: the gear strip
built from the requested direction rather than the engaged one, the coupling button lagging
its own action by a HUD tick, the quality row overwritten by the adaptive scaler, and an FPS
counter that read as a verdict on the game.

**Harness rule: when a state transition is what is being tested, read the model; read the
display only after it has had a tick, and say which one was read.** Two findings were
withdrawn because a display was read in the same breath as the change that should have
moved it.
