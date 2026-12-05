@echo off
setlocal
cd /d "%~dp0"
echo Publishing and pushing to GitHub ...
echo.
git add -A
git commit -m "update site"
git push origin main
echo.
echo Done. Render will rebuild in 1-2 minutes.
pause
