@echo off
title ForeignTrade - Stop

echo Stopping ForeignTrade services (backend 8000 + frontend 5173)...

REM 1. Kill full process trees by window title (stops uvicorn reloader + worker and npm + vite)
taskkill /f /t /fi "WINDOWTITLE eq ForeignTrade-Backend*" >nul 2>&1
taskkill /f /t /fi "WINDOWTITLE eq ForeignTrade-Frontend*" >nul 2>&1

REM 2. Kill any remaining ForeignTrade process trees listening on 8000/5173 or running from this workspace
powershell -NoProfile -Command ^
  "$root = [regex]::Escape((Resolve-Path '%~dp0').Path.TrimEnd('\')); " ^
  "$pids = New-Object System.Collections.Generic.HashSet[int]; " ^
  "Get-NetTCPConnection -LocalPort 8000,5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { [void]$pids.Add($_.OwningProcess) }; " ^
  "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and ($_.CommandLine -match $root) -and ($_.Name -in @('python.exe','node.exe','uvicorn.exe')) } | ForEach-Object { [void]$pids.Add([int]$_.ProcessId) }; " ^
  "foreach ($id in $pids) { if ($id -gt 0) { taskkill /f /t /pid $id | Out-Null } }"

echo Done. All ForeignTrade services stopped.
pause
