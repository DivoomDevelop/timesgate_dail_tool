@echo off
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  echo Run npm ci to install the desktop build dependencies, or use the Windows installer.
  pause
  exit /b 1
)
"node_modules\electron\dist\electron.exe" .

