#!/bin/sh
# serve the built repo, assert the start button starts the game, stop the server
set -e
cd "$(dirname "$0")/.."
PORT=${PORT:-8139}
python3 -m http.server "$PORT" --directory "$(pwd)" >/tmp/smoke-serve.log 2>&1 &
SRV=$!
sleep 1
node test/smoke-start.mjs "http://localhost:$PORT/index.html" || { kill $SRV 2>/dev/null || true; exit 1; }
kill $SRV 2>/dev/null || true
