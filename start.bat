@echo off
title ForeignTrade

echo ============================================
echo   ForeignTrade - Start
echo ============================================
echo.

echo [1/4] Stopping existing ForeignTrade services (8000 / 5173)...
taskkill /f /t /fi "WINDOWTITLE eq ForeignTrade-Backend*" >nul 2>&1
taskkill /f /t /fi "WINDOWTITLE eq ForeignTrade-Frontend*" >nul 2>&1
powershell -NoProfile -Command ^
  "$root = [regex]::Escape((Resolve-Path '%~dp0').Path.TrimEnd('\')); " ^
  "$pids = New-Object System.Collections.Generic.HashSet[int]; " ^
  "Get-NetTCPConnection -LocalPort 8000,5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { [void]$pids.Add($_.OwningProcess) }; " ^
  "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and ($_.CommandLine -match $root) -and ($_.Name -in @('python.exe','node.exe','uvicorn.exe')) } | ForEach-Object { [void]$pids.Add([int]$_.ProcessId) }; " ^
  "foreach ($id in $pids) { if ($id -gt 0) { taskkill /f /t /pid $id | Out-Null } }"
ping -n 2 127.0.0.1 >nul

echo [2/4] Starting backend (port 8000)...
cd /d "%~dp0backend"
start "ForeignTrade-Backend" /min cmd /c "venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000"
ping -n 4 127.0.0.1 >nul

echo [3/4] Starting frontend (port 5173)...
cd /d "%~dp0frontend"
start "ForeignTrade-Frontend" /min cmd /c "npm run dev"
ping -n 6 127.0.0.1 >nul

echo [4/4] Checking...
curl -s http://localhost:8000/api/health >nul 2>&1
if %errorlevel%==0 (
    echo   [OK] Backend:  http://localhost:8000
) else (
    echo   [FAIL] Backend not ready
)
curl -s http://localhost:5173 >nul 2>&1
if %errorlevel%==0 (
    echo   [OK] Frontend: http://localhost:5173
) else (
    echo   [FAIL] Frontend not ready
)

echo.
echo ============================================
echo   Open browser: http://localhost:5173
echo   Stop: run stop.bat
echo ============================================
echo.
pause
