@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo ============================================
echo   Новый год 2027 — локальный запуск квиза
echo ============================================
echo.
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /i "IPv4"') do (
  for /f "tokens=1" %%b in ("%%a") do echo   Откройте на ТВ-приставке: http://%%b:8080
)
echo   На ноутбуке:              http://localhost:8080
echo.
echo   Остановить сервер: Ctrl+C
echo.
python -m http.server 8080 --bind 0.0.0.0
