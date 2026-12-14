#!/bin/bash
# Double-click to start Daily Screens (Mac). Keep this window open while you use the app.
cd "$(dirname "$0")" || exit 1
pause() { echo; read -r -p "Press Return to close this window. " _ || true; }
opener() { [ -n "$DS_NO_OPEN" ] || open "$1"; }

if ! command -v node >/dev/null 2>&1; then
  echo "Daily Screens needs Node.js, and it isn't installed on this Mac."
  echo "A download page is opening. Install the one marked LTS, then double-click start.command again."
  opener "https://nodejs.org"; pause; exit 1
fi
MAJOR=$(node -p "process.versions.node.split('.')[0]")
if [ "$MAJOR" -lt 20 ]; then
  echo "Your Node.js is version $MAJOR. Daily Screens needs version 20 or newer."
  echo "A download page is opening. Install the one marked LTS, then double-click start.command again."
  opener "https://nodejs.org"; pause; exit 1
fi
if [ ! -d node_modules ]; then
  echo "First time here: installing what Daily Screens needs (about a minute)..."
  npm install || { echo; echo "The install didn't finish. Check your internet connection and double-click start.command again."; pause; exit 1; }
fi
PORT_NOW=$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('data/config.local.json','utf8')).port||4301)}catch(e){console.log(4301)}")
if [ -z "$DS_NO_OPEN" ]; then ( sleep 2; open "http://localhost:${PORT_NOW}" ) & fi
npm start
STATUS=$?
echo
echo "Daily Screens stopped."
[ "$STATUS" -ne 0 ] && echo "If it said the address is already in use, Daily Screens is probably already running: open http://localhost:${PORT_NOW} in your browser."
pause
