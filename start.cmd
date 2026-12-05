@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动青蓝桥...
node server.js
pause
