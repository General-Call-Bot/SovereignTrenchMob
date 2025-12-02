@echo off
REM Stop Pump.fun Trend Analyzer
REM Use this to cleanly shut down the analyzer

echo ====================================================
echo Stopping Pump.fun Trend Analyzer...
echo ====================================================
echo.

REM Find and kill Node.js processes running the analyzer
taskkill /F /FI "WINDOWTITLE eq pump-trend-analyzer*" /T 2>nul
taskkill /F /FI "IMAGENAME eq node.exe" /FI "MEMUSAGE gt 30000" 2>nul

echo.
echo Analyzer stopped!
echo.
pause
