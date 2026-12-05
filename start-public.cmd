@echo off
chcp 65001 >nul
cd /d %~dp0
echo ============================================
echo   青蓝桥 · 一键上线（本地服务 + 公网隧道）
echo ============================================
echo.

echo [1/2] 启动本地服务（端口 4173）...
start "qinglan-bridge-server" cmd /c "node server.js"
timeout /t 3 >nul

echo [2/2] 建立公网隧道...
echo.
echo 稍等几秒，下面出现的 https://xxxx.app.lhr.life 就是可以发给别人的网址。
echo 关闭这个窗口 = 网站下线。电脑关机 = 网站下线。
echo.
ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=NUL -o ServerAliveInterval=30 -R 80:127.0.0.1:4173 nokey@localhost.run

echo.
echo 隧道已断开。按任意键关闭。
pause >nul
