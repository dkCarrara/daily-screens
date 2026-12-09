#!/bin/bash
# Double-click to start Daily Screens (Mac). Keep this window open while you use the app.
cd "$(dirname "$0")" || exit 1
[ -d node_modules ] || npm install
PORT_NOW=$(node -e "try{console.log(JSON.parse(require('fs').readFileSync('data/config.local.json','utf8')).port||4301)}catch(e){console.log(4301)}")
( sleep 2; open "http://localhost:${PORT_NOW}" ) &
npm start
