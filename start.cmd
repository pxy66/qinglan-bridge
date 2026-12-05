@echo off
setlocal
cd /d "%~dp0"
echo Starting Qinglan Bridge on http://localhost:4173 ...
set PORT=4173
node server.js
if errorlevel 1 (
  echo.
  echo [ERROR] Node.js not found or server crashed.
  echo Install Node 18+ and run: node server.js
  pause
)
