#!/bin/sh
set -e
cd "$(dirname "$0")"
# Gates: a lane file cumulative on an older base has silently reverted the pathPlace contract
# three times. Fail the build rather than ship a map with no path behind it.
grep -q 'pathPlace,          //' src/world.js || { echo "BUILD FAIL: src/world.js has lost the pathPlace api line"; exit 1; }
grep -q 'window.__path = ' src/main.js || { echo "BUILD FAIL: src/main.js has lost the window.__path contract"; exit 1; }
grep -q 'const OD = 0.377;' src/cabkit.js || { echo "BUILD FAIL: cabkit OD is not 0.377 (a string replace that missed looks exactly like a success)"; exit 1; }
grep -q 'const EY = 2.461, EZ = 5.735, TILT = -0.40' src/truck.js || { echo "BUILD FAIL: the cockpit eye constants have moved (EY/EZ/TILT)"; exit 1; }
STAMP=$(date -u +%Y-%m-%dT%H:%M:%SZ)
printf "export const BUILD_STAMP = '%s';\n" "$STAMP" > src/version.js
./node_modules/.bin/esbuild src/main.js --bundle --minify --format=iife --target=es2020 --outfile=bundle.js --log-level=error
cp src/index.html index.html
cp public/manifest.webmanifest manifest.webmanifest
cp public/sw.js sw.js
rm -rf assets
cp -r public/assets assets
echo "built ok"
du -sh bundle.js assets
