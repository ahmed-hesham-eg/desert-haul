#!/bin/sh
# STATIC CHECKS on a lane handoff: everything assertable without running the page.
# Written 2026-12-31 after the no-undef linter's first copy was left in a scratch path and
# disappeared; it now lives at /workspace/lint and this script refuses to pass a file without it.
# usage: sh test/checks.sh [file]   (default src/cabkit.js)
set -e
F=${1:-src/cabkit.js}
[ -f "$F" ] || { echo "CHECKS FAIL: $F does not exist"; exit 1; }
echo "checks: $F md5 $(md5sum "$F" | cut -d' ' -f1) bytes $(stat -c%s "$F")"
node --check "$F" || { echo "CHECKS FAIL: node --check rejected $F"; exit 1; }
echo "checks: node --check OK"
if [ ! -x /workspace/lint/node_modules/.bin/eslint ]; then
  echo "CHECKS FAIL: the no-undef linter is missing from /workspace/lint - refusing to pass a file on the other checks alone"
  exit 1
fi
# eslint ignores any file outside its base path and then exits 0 - a silent pass, which is the
# exact fault class this gate exists to catch. So lint a copy INSIDE the repo and fail on warnings.
T=".lint-target.js"; cp "$F" "$T"
set +e
OUT=$(/workspace/lint/node_modules/.bin/eslint --config /workspace/lint/eslint.config.mjs --max-warnings 0 "$T" 2>&1); RC=$?
set -e
rm -f "$T"
if [ $RC -ne 0 ]; then echo "$OUT"; echo "CHECKS FAIL: no-undef ($RC)"; exit 1; fi
case "$OUT" in *"outside of base path"*|*"File ignored"*) echo "CHECKS FAIL: the linter ignored the file and would have passed it"; exit 1;; esac
echo "checks: no-undef clean"
R=$(grep -c 'ROOFCUT' "$F" || true); [ "$R" = "0" ] || { echo "CHECKS FAIL: ROOFCUT count $R"; exit 1; }
grep -q '0x474c55' "$F" || { echo "CHECKS FAIL: the pod material 0x474c55 is missing"; exit 1; }
grep -q 'WHEEL raked' "$F" || { echo "CHECKS FAIL: the rake line is missing"; exit 1; }
grep -q 'const OD = 0.577;' "$F" || { echo "CHECKS FAIL: OD is not 0.577"; exit 1; }
grep -q 'WHEEL lowered' "$F" || { echo "CHECKS FAIL: the wheel drop line is missing"; exit 1; }
echo "checks: ROOFCUT 0 | 0x474c55 present | WHEEL raked present | OD 0.577 | drop present"
echo "CHECKS PASS: $F"
