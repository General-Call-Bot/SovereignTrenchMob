@echo off
REM =============================================================
REM Pump Trend Analyzer - Graceful Shutdown
REM =============================================================

echo.
echo ========================================
echo  Stopping Pump Trend Analyzer...
echo ========================================
echo.

echo [1/3] Finding Node.js processes running the companion...
for /f "tokens=2" %%a in ('tasklist /FI "IMAGENAME eq node.exe" /FO LIST ^| find "PID:"') do (
    echo Found Node process: %%a
    REM Check if this process is running our index.js
    wmic process where ProcessId=%%a get CommandLine | find "src/index.js" >nul
    if not errorlevel 1 (
        echo Stopping companion process %%a...
        taskkill /PID %%a /T /F
    )
)
echo.

echo [2/3] Cleaning up WebSocket connections...
REM Give processes time to close gracefully
timeout /t 2 /nobreak >nul
echo.

echo [3/3] Checking for orphaned Node processes...
tasklist /FI "IMAGENAME eq node.exe" | find "node.exe" >nul
if not errorlevel 1 (
    echo WARNING: Some Node.js processes are still running
    echo These may be other applications. If you want to stop all Node processes:
    echo Run: taskkill /IM node.exe /F
    echo.
) else (
    echo All companion processes stopped successfully!
)
echo.

echo ========================================
echo  Companion Stopped
echo ========================================
echo.
pause
