@echo off
REM Pump.fun Trend Analyzer - Easy Launcher
REM Double-click this file to start the analyzer!

echo ====================================================
echo Starting Pump.fun Trend Analyzer...
echo ====================================================
echo.

cd /d "%~dp0"

REM Start the application
npm start

REM Keep window open if there's an error
pause
