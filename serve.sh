#!/bin/sh
# serve.sh - the local test path, so a frame and a live drive cost one command and no deploy.
#
# The rule this exists for: a build may go live only on a frame an agent has looked at. When
# looking is cheaper than not looking, nobody ships a black wall into the driver's seat again.
#   sh build.sh && sh serve.sh          then drive it headless against http://localhost:8123/
set -e
PORT="${1:-8123}"
cd "$(dirname "$0")"
echo "serving $(pwd) on http://localhost:$PORT/index.html"
exec python3 -m http.server "$PORT" --directory "$(pwd)"
