@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Chạy bot bằng Docker kèm Caddy (HTTPS) để vào web bằng https://bdtd.xyz.
rem Tên miền phải trỏ về IP nhà, và modem đã mở cổng 80, 443 về máy này.
if not exist .env copy .env.example .env >nul
docker info >nul 2>&1
if errorlevel 1 (
  echo ❌ Docker Desktop chưa chạy. Mở Docker Desktop, đợi hiện "Engine running" rồi chạy lại file này.
  pause
  exit /b 1
)
rem Cửa sổ chay-bot.bat đang mở thì dừng, tránh hai bot cùng lúc.
powershell -NoProfile -Command "exit [int][bool](Get-CimInstance Win32_Process -Filter 'name=''node.exe''' | Where-Object { $_.CommandLine -like '*src*index.js*' })"
if errorlevel 1 (
  echo ⚠️ Bot đang chạy bằng chay-bot.bat. Đóng cửa sổ đó trước rồi chạy lại file này.
  pause
  exit /b 1
)
docker compose --profile https up -d --build
if errorlevel 1 (
  echo ❌ Không chạy được. Xem thông báo lỗi ở trên.
  pause
  exit /b 1
)
echo.
echo ✅ Bot đang chạy nền bằng Docker. Trang web: https://bdtd.xyz
echo    Đóng cửa sổ này KHÔNG tắt bot. Muốn tắt: nhấp đúp tat-bot.bat
echo    Đừng mở chay-bot.bat cùng lúc, nếu không bot sẽ trả lời hai lần.
echo.
docker compose logs -f --tail 40 bot
