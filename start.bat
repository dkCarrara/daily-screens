@echo off
rem Double-click to start Daily Screens (Windows). Keep this window open while you use the app.
rem NOTE: this launcher has not been tested on a real Windows computer yet.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Daily Screens needs Node.js, and it isn't installed on this computer.
  echo A download page is opening. Install the one marked LTS, then double-click start.bat again.
  start "" "https://nodejs.org"
  pause
  exit /b 1
)
for /f %%v in ('node -p "process.versions.node.split('.')[0]"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 20 (
  echo Your Node.js is version %NODE_MAJOR%. Daily Screens needs version 20 or newer.
  start "" "https://nodejs.org"
  pause
  exit /b 1
)
if not exist node_modules (
  echo First time here: installing what Daily Screens needs, about a minute...
  call npm install
  if errorlevel 1 (
    echo The install did not finish. Check your internet connection and double-click start.bat again.
    pause
    exit /b 1
  )
)
set PORT_NOW=4301
for /f %%p in ('node -e "try{console.log(JSON.parse(require('fs').readFileSync('data/config.local.json','utf8')).port||4301)}catch(e){console.log(4301)}"') do set PORT_NOW=%%p
start "" "http://localhost:%PORT_NOW%"
call npm start
echo.
echo Daily Screens stopped. If it said the address is already in use, it is probably already running: open http://localhost:%PORT_NOW% in your browser.
pause
