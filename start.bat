@echo off
rem Double-click to start Daily Screens (Windows). Keep this window open while you use the app.
cd /d "%~dp0"
if not exist node_modules call npm install
set PORT_NOW=4301
for /f %%p in ('node -e "try{console.log(JSON.parse(require('fs').readFileSync('data/config.local.json','utf8')).port||4301)}catch(e){console.log(4301)}"') do set PORT_NOW=%%p
start "" "http://localhost:%PORT_NOW%"
npm start
