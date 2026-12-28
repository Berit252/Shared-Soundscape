@echo off
setlocal
title Area Sound Collector
cd /d "%~dp0" || exit /b 1
where.exe npm.cmd >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.12 or newer is required.
  pause
  exit /b 1
)
if not exist "node_modules\qrcode-generator\package.json" (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd run build
if errorlevel 1 goto failed
echo Keep this window open. Press Ctrl+C to stop the room server.
call npm.cmd run preview -- --open
if not errorlevel 1 exit /b 0
:failed
echo The room server could not start.
pause
exit /b 1
