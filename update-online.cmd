@echo off
setlocal
cd /d "%~dp0"

set MSG=update site
if not "%~1"=="" set MSG=%~1

echo === Step 1/3: commit and push to GitHub ===
git add -A
git commit -m "%MSG%"
git push origin main
if errorlevel 1 goto pushfail
echo Push OK.
echo.

echo === Step 2/3: trigger Render deploy ===
if not exist deploy-hook.txt goto nohook
set /p HOOK=<deploy-hook.txt
if "%HOOK%"=="" goto nohook
curl -s -X POST "%HOOK%" >nul
if errorlevel 1 goto hookfail
echo Deploy hook called. Render is rebuilding now.
goto step3

:nohook
echo No deploy-hook.txt found, so nothing was triggered automatically.
echo Open https://dashboard.render.com , select the qinglan-bridge service,
echo then click "Manual Deploy" and choose "Deploy latest commit".
echo To automate this next time: Render -^> Settings -^> Deploy Hook, copy the URL
echo and paste it into deploy-hook.txt in this folder.
goto step3

:hookfail
echo Deploy hook failed. Please deploy manually from the Render dashboard.

:step3
echo.
echo === Step 3/3: verify ===
echo After the build turns "Live", open the site and refresh with Ctrl+F5.
echo Local preview: http://localhost:4173
echo.
pause
goto :eof

:pushfail
echo.
echo Push failed. Usually a network or GitHub login issue.
echo  - Check the proxy / internet connection
echo  - If a GitHub login window appeared, sign in and authorize, then run this again
pause
goto :eof
