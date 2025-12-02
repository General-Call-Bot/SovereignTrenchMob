@echo off
REM =============================================================
REM Pump Trend Analyzer - Restart
REM =============================================================

echo.
echo ========================================
echo  Restarting Pump Trend Analyzer...
echo ========================================
echo.

REM Stop existing processes
call stop-trencher.bat

REM Wait a moment for cleanup
echo Waiting for cleanup...
timeout /t 3 /nobreak >nul
echo.

REM Start fresh
call start-trencher.bat
