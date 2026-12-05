@echo off
rem Chi dung chu khong dau trong file nay: Windows doc sai file .bat co chu tieng Viet.
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
  echo Chua cai Node.js. Tai ban LTS tai https://nodejs.org roi chay lai.
  pause
  exit /b 1
)
if not exist node_modules call npm install
node src/start.js
pause
