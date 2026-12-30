#!/bin/sh
set -e
cd "$(dirname "$0")"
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
