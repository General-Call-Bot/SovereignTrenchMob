@echo off
REM =============================================================
REM Pump Trend Analyzer - System Status Check
REM =============================================================

echo.
echo ========================================
echo  System Status Check
echo ========================================
echo.

echo [1/4] PostgreSQL Status:
"%PROGRAMFILES%\PostgreSQL\18\bin\pg_isready.exe" -h localhost -p 5432 >nul 2>&1
if %ERRORLEVEL% equ 0 (
    echo   [RUNNING] PostgreSQL is accepting connections
) else (
    echo   [STOPPED] PostgreSQL is not running
)
echo.

echo [2/4] Node.js Processes:
tasklist /FI "IMAGENAME eq node.exe" 2>nul | find "node.exe" >nul
if %ERRORLEVEL% equ 0 (
    echo   [RUNNING] Node.js processes found:
    tasklist /FI "IMAGENAME eq node.exe" /FO TABLE
) else (
    echo   [STOPPED] No Node.js processes running
)
echo.

echo [3/4] Web Dashboard:
curl -s -o nul -w "%%{http_code}" http://localhost:3000 2>nul | find "200" >nul
if %ERRORLEVEL% equ 0 (
    echo   [RUNNING] Dashboard responding at http://localhost:3000
) else (
    echo   [STOPPED] Dashboard not responding
)
echo.

echo [4/4] Learning System Status:
cd /d "%~dp0"
node check-learning-status.js 2>nul
if %ERRORLEVEL% neq 0 (
    echo   [ERROR] Could not check learning status
)
echo.

echo ========================================
echo  Status check complete
echo ========================================
echo.
pause
