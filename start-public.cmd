@echo off
setlocal
cd /d "%~dp0"
echo Starting local server on 4173 ...
start "qinglan-bridge" cmd /c "node server.js"
timeout /t 3 >nul
echo Creating public tunnel (SSH, no account needed) ...
echo Watch this window for the https URL, then share it.
echo Close this window to take the site offline.
echo.
ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -R 80:127.0.0.1:4173 nokey@localhost.run
pause
