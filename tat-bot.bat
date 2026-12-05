@echo off
chcp 65001 >nul
cd /d "%~dp0"
rem Tắt bot đang chạy bằng Docker (cả Caddy). Dữ liệu vẫn được giữ.
docker compose --profile https down
echo ✅ Đã tắt bot chạy bằng Docker. Dữ liệu vẫn còn, lần sau chạy lại là có.
pause
