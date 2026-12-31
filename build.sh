#!/bin/sh
set -e
cd "$(dirname "$0")"
# ---- POST-INSTALL GATE: assert on the artefact, never on the intention --------------------
# A whole-file handoff from the lane reinstates whatever its own tree still has, and a patch that
# applies cleanly can still be missing its content. These four checks run on every build.
ROOFCUTS=$(grep -c 'ROOFCUT' src/cabkit.js || true)
[ "$ROOFCUTS" = "0" ] || { echo "BUILD FAIL: src/cabkit.js still carries the deleted roof cut ($ROOFCUTS hits)"; exit 1; }
grep -q 'const OD = 0.577;' src/cabkit.js || { echo "BUILD FAIL: OD is not 0.577"; exit 1; }
grep -q 'WHEEL lowered' src/cabkit.js || { echo "BUILD FAIL: the wheel drop line is missing"; exit 1; }
echo "gate: roofcut 0, OD 0.577, drop present"
# STATIC CHECKS: node --check plus the no-undef linter that caught the ReferenceError four greps
# and a syntax check both passed. The linter lives at /workspace/lint so it cannot go missing again.
sh test/checks.sh || { echo "BUILD FAIL: static checks failed on src/cabkit.js"; exit 1; }
# Gates: a lane file cumulative on an older base has silently reverted the pathPlace contract
# three times. Fail the build rather than ship a map with no path behind it.
grep -q 'pathPlace,          //' src/world.js || { echo "BUILD FAIL: src/world.js has lost the pathPlace api line"; exit 1; }
grep -q 'window.__path = ' src/main.js || { echo "BUILD FAIL: src/main.js has lost the window.__path contract"; exit 1; }
grep -q 'const OD = 0.577;' src/cabkit.js || { echo "BUILD FAIL: cabkit OD is not 0.577 (a string replace that missed looks exactly like a success)"; exit 1; }
grep -q 'const EY = 2.461, EZ = 5.735, TILT = 1.97' src/truck.js || { echo "BUILD FAIL: the cockpit eye constants have moved (EY/EZ/TILT)"; exit 1; }
STAMP=$(date -u +%Y-%m-%dT%H:%M:%SZ)
printf "export const BUILD_STAMP = '%s';\n" "$STAMP" > src/version.js
./node_modules/.bin/esbuild src/main.js --bundle --minify --format=iife --target=es2020 --outfile=bundle.js --log-level=error
cp src/index.html index.html
# CACHE BUSTING: GitHub Pages will not set Cache-Control, so a new URL per build is the only
# thing that works. The query string is the same stamp the BUILD console line prints.
sed -i "s|src=\"./bundle.js\"|src=\"./bundle.js?v=$STAMP\"|" index.html
grep -q "bundle.js?v=$STAMP" index.html || { echo "BUILD FAIL: index.html does not carry the cache-busting stamp"; exit 1; }
# ---- DOES THE CHANGE ACTUALLY SHIP? ------------------------------------------------------
# The night's worst failure class was a change that worked in the page and was not in the bundle
# that reached the site. These are the log strings this build is supposed to carry; if one is
# missing from the built bundle the build fails here rather than being discovered by QA.
for S in "TRAFFIC contact" "TONE mapping" "CABFILL driver fill" "PITCH world dir" "KIT cluster hidden" "CABFACE on" "__minimapInstalled" "dhMapCanvas" ; do
  grep -q "$S" bundle.js || { echo "BUILD FAIL: the built bundle does not contain the string [$S] - the change did not ship"; exit 1; }
done
echo "gate: shipped strings present (TRAFFIC contact, TONE mapping, CABFILL, PITCH, KIT cluster hidden, CABFACE on)"
cp public/manifest.webmanifest manifest.webmanifest
cp public/sw.js sw.js
rm -rf assets
cp -r public/assets assets
# ---- SMOKE GATE: load the built page headless and fail if the kit did not dress --------------
if [ -z "$SKIP_SMOKE" ]; then
  node test/smoke.mjs || { echo "BUILD FAIL: the smoke gate failed - the cab does not dress"; exit 1; }
else
  echo "###############################################################"
  echo "## SMOKE GATE SKIPPED - SKIP_SMOKE IS SET. NOTHING LOADED THE PAGE."
  echo "## THIS BUILD HAS NOT BEEN PROVEN TO DRESS. DO NOT DEPLOY IT UNSEEN."
  echo "###############################################################"
fi
CACHE=$(sed -n "s/^const CACHE = '\([^']*\)'.*/\1/p" public/sw.js)
printf "\n;console.log('BUILD %s %s 00000000');\n" "$STAMP" "$CACHE" >> bundle.js
SZ=$(stat -c%s bundle.js)
PAD=$(printf '%08d' "$SZ")
sed -i "s/00000000/$PAD/" bundle.js
echo "build stamp $STAMP cache $CACHE bytes $(stat -c%s bundle.js)"
echo "built ok"
du -sh bundle.js assets

echo "local test path: sh serve.sh  -> http://localhost:8123/index.html (drive it headless and look at the frame BEFORE any deploy)"
