@echo off
title ForeignTrade - Stop

echo Stopping ForeignTrade services on ports 8000 and 5173...
taskkill /f /fi "WINDOWTITLE eq ForeignTrade-Backend*" >nul 2>&1
taskkill /f /fi "WINDOWTITLE eq ForeignTrade-Frontend*" >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":8000 " ^| findstr "LISTENING"') do taskkill /f /pid %%a >nul 2>&1
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":5173 " ^| findstr "LISTENING"') do taskkill /f /pid %%a >nul 2>&1
echo Done.
pause
