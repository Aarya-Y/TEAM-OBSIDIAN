#!/usr/bin/env bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Install Node.js 22 LTS or newer from https://nodejs.org and run this again."; exit 1
fi
[ -d node_modules ] || npm install --no-audit --no-fund
echo "Starting Workforce Allocator at http://localhost:3000 (Ctrl+C to stop)"
( sleep 2; (command -v open >/dev/null && open http://localhost:3000) || (command -v xdg-open >/dev/null && xdg-open http://localhost:3000) ) >/dev/null 2>&1 &
npm start
