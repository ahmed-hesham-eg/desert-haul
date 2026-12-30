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
