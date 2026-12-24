@echo off
cd /d "%~dp0"
node -e "process.exit(parseInt(process.versions.node) >= 24 ? 0 : 1)" 2>nul
if errorlevel 1 (
  echo This needs Node 24 or newer. Install it from https://nodejs.org, then try again.
) else (
  node src/cli.ts start
)
pause
