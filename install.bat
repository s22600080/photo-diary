@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist package.json goto unzip
where node >nul 2>nul
if errorlevel 1 goto nonode
node -e "process.exit(+process.versions.node.split('.')[0]>=22?0:1)"
if errorlevel 1 goto nonode
type messages\start.txt
call npm install --no-fund --no-audit
if errorlevel 1 goto end
node setup.mjs
goto end
:unzip
echo Please extract the zip file first, then run install.bat again.
goto end
:nonode
start "" https://nodejs.org/ko/download
type messages\node.txt
:end
pause
