@echo off
REM =============================================================
REM Pump Trend Analyzer - Agentic Trenching Companion Startup
REM =============================================================
REM This script automatically starts PostgreSQL if needed

echo.
echo ========================================
echo  Pump Trend Analyzer Starting...
echo ========================================
echo.

REM Change to the project directory (adjust if batch file is elsewhere)
cd /d "%~dp0"

echo [0/7] Killing any existing node processes...
taskkill /F /IM node.exe >nul 2>&1
if %ERRORLEVEL% equ 0 (
    echo Previous node processes terminated
    timeout /t 2 /nobreak >nul
) else (
    echo No existing node processes found
)
echo.

echo [1/7] Checking PostgreSQL status...
REM Try to connect to PostgreSQL - if it fails, start it
"%PROGRAMFILES%\PostgreSQL\18\bin\pg_isready.exe" -h localhost -p 5432 >nul 2>&1
if %ERRORLEVEL% neq 0 (
    echo PostgreSQL is not running. Starting it now...
    
    REM Check if PostgreSQL is installed
    if not exist "%PROGRAMFILES%\PostgreSQL\18\bin\pg_ctl.exe" (
        echo ERROR: PostgreSQL 18 not found at expected location
        echo Expected: %PROGRAMFILES%\PostgreSQL\18
        echo Please install PostgreSQL or update the path in this script
        pause
        exit /b 1
    )
    
    REM Start PostgreSQL
    echo Starting PostgreSQL server...
    "%PROGRAMFILES%\PostgreSQL\18\bin\pg_ctl.exe" start -D "%PROGRAMFILES%\PostgreSQL\18\data" -l "%PROGRAMFILES%\PostgreSQL\18\data\pg.log" -w
    
    if %ERRORLEVEL% neq 0 (
        echo ERROR: Failed to start PostgreSQL
        echo Check the log at: %PROGRAMFILES%\PostgreSQL\18\data\pg.log
        pause
        exit /b 1
    )
    
    REM Wait a moment for PostgreSQL to fully initialize
    echo Waiting for PostgreSQL to initialize...
    timeout /t 3 /nobreak >nul
    
    REM Verify it's now running
    "%PROGRAMFILES%\PostgreSQL\18\bin\pg_isready.exe" -h localhost -p 5432 >nul 2>&1
    if %ERRORLEVEL% neq 0 (
        echo ERROR: PostgreSQL started but not accepting connections
        pause
        exit /b 1
    )
    
    echo PostgreSQL started successfully!
) else (
    echo PostgreSQL is already running!
)
echo.

echo [2/7] Checking Node.js installation...
where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
    echo ERROR: Node.js is not installed or not in PATH
    echo Please install Node.js from https://nodejs.org/
    pause
    exit /b 1
)
node --version
echo Node.js found!
echo.

echo [3/7] Checking project dependencies...
if not exist "node_modules\" (
    echo Dependencies not found. Installing...
    call npm install
    if %ERRORLEVEL% neq 0 (
        echo ERROR: Failed to install dependencies
        pause
        exit /b 1
    )
) else (
    echo Dependencies found!
)
echo.

echo [4/7] Checking environment configuration...
if not exist ".env" (
    echo WARNING: .env file not found
    echo Creating from .env.example if available...
    if exist ".env.example" (
        copy ".env.example" ".env"
        echo Please configure your .env file with API keys
        echo Edit .env and run this script again
        pause
        exit /b 1
    ) else (
        echo ERROR: No .env.example found
        echo Please create .env with your configuration
        pause
        exit /b 1
    )
) else (
    echo Configuration found!
)
echo.

echo [5/7] Verifying database connection...
node -e "import('./src/database/connection.js').then(m => m.default.query('SELECT 1')).then(() => { console.log('Database connection OK'); process.exit(0); }).catch(e => { console.error('Database error:', e.message); process.exit(1); })"
if %ERRORLEVEL% neq 0 (
    echo ERROR: Cannot connect to database
    echo Check your DATABASE_URL in .env
    pause
    exit /b 1
)
echo.

echo [6/7] Ensuring database schema is up to date...
node -e "import('./src/database/schema.js').then(m => m.setupDatabase()).then(() => process.exit(0)).catch(e => { console.error(e); process.exit(1); })"
if %ERRORLEVEL% neq 0 (
    echo WARNING: Schema update may have failed, continuing anyway...
)
echo.

echo [7/7] Starting Pump Trend Analyzer server...
echo.
echo ============================================
echo  COMPANION IS NOW ACTIVE
echo ============================================
echo.
echo  Dashboard: http://localhost:3000
echo  API: http://localhost:3000/api/dashboard/status
echo  WebSocket: ws://localhost:3000
echo.
echo  The companion is now:
echo  - Monitoring pump.fun for new token launches
echo  - Detecting meta trends automatically
echo  - Filtering tokens through progressive stages
echo  - Scoring opportunities comprehensively
echo  - Making proactive trade recommendations
echo  - Ready to monitor your positions
echo  - Learning from outcomes (requires PostgreSQL)
echo.
echo  Press Ctrl+C to stop the companion
echo ============================================
echo.

REM Create logs directory if it doesn't exist
if not exist "logs\" mkdir logs

REM Start the server with output logging
REM Note: wtee may not be installed. If logging fails, run without it.
where wtee >nul 2>&1
if %ERRORLEVEL% equ 0 (
    node src/index.js 2>&1 | wtee logs/trencher-%date:~-4,4%%date:~-10,2%%date:~-7,2%.log
) else (
    REM Run without logging if wtee is not available
    node src/index.js
)

REM If server stops, pause so user can see any error messages
echo.
echo ============================================
echo  Companion stopped
echo ============================================
echo.
pause
