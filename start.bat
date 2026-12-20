@echo off
setlocal
cd /d "%~dp0"
title Zhixing Jiangpan - Digital Twin

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Install Node.js 18 or newer.
  pause
  exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0])<18){console.error('[ERROR] Node.js '+process.versions.node+' is too old, need >=18');process.exit(1)}else{console.log('[OK] Node.js '+process.versions.node)}"
if errorlevel 1 (
  pause
  exit /b 1
)
echo ------------------------------------------------------------
echo   Digital twin  http://127.0.0.1:7100/
echo   Health check  http://127.0.0.1:7100/health
echo   Default port: 7100. Set PORT to change it.
echo   Press Ctrl+C to stop.
echo ------------------------------------------------------------
node server.js
pause
