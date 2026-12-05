#!/usr/bin/env bash
# Start the planner. Reads ANTHROPIC_API_KEY from the environment or ./.env;
# without one it runs in offline mode and says so on boot.
set -euo pipefail
cd "$(dirname "$0")"
[ -d node_modules ] || npm install
exec node server/index.js
