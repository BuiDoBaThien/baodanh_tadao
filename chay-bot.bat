@echo off
chcp 65001 >nul
cd /d "%~dp0"
if not exist node_modules call npm install
if not exist .env copy .env.example .env >nul
rem Bot đang chạy bằng Docker thì không chạy thêm bản này, tránh trả lời hai lần.
docker compose ps --status running -q bot 2>nul | findstr . >nul
if not errorlevel 1 (
  echo ⚠️ Bot đang chạy bằng Docker ^(chay-bot-tenmien.bat^). Tắt bằng tat-bot.bat trước khi chạy file này.
  pause
  exit /b 1
)
node src/index.js
pause
