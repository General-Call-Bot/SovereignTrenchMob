# Pump Trend Analyzer - Launch Instructions

## Quick Start (Verified Working)

### Option 1: Using Batch Files (Recommended)

**Start the Companion:**
```bash
start-trencher.bat
```

This automatically checks dependencies, verifies configuration, and starts the backend companion.

**Start the Dashboard (in a separate terminal):**
```bash
cd dashboard
npm start
```

The dashboard will open automatically in your browser at http://localhost:3001

**Stop Everything:**
```bash
stop-trencher.bat
```

Then press Ctrl+C in the dashboard terminal.

### Option 2: Manual Start

**Terminal 1 - Backend Companion:**
```bash
npm start
```

**Terminal 2 - Dashboard:**
```bash
cd dashboard
npm start
```

## What You Should See

### Backend Terminal:
- Initialization phases 1-4 completing with green checkmarks
- "COMPANION FULLY OPERATIONAL" banner
- Connection to pump.fun confirmed
- Live token detections appearing in real-time
- Batch detection cycles every 3 minutes

### Dashboard Browser:
- Professional dark theme interface
- Live connection indicator showing "Live" status
- Real-time token feed showing latest detections
- Empty states with helpful messages when no patterns exist
- Sections for Meta Trends, Opportunities, Portfolio

## Verifying Everything Works

1. **Backend Connected**: Check backend terminal shows "Connected to pump.fun WebSocket"

2. **Frontend Connected**: Dashboard header shows green "Live" status indicator

3. **Real-Time Updates**: When tokens appear in backend terminal, they should appear in dashboard's live feed within 1-2 seconds

4. **API Working**: Browser developer console (F12) shows successful API requests to /api/dashboard/*

5. **WebSocket Working**: Browser console shows "Connected to companion WebSocket" message

## Troubleshooting

**Dashboard Shows React Logo:**
- The custom App.js and App.css weren't copied to dashboard/src/
- Navigate to dashboard/src/ and verify custom files are there

**Can't Connect to Backend:**
- Backend companion isn't running on port 3000
- Check backend terminal is running and showing "Server listening on port 3000"

**WebSocket Errors:**
- Backend WebSocket server didn't initialize
- Check backend shows "WebSocket server initialized for dashboard"

**No Tokens Appearing:**
- Pump.fun connection may have dropped
- Check backend shows "Connected to pump.fun WebSocket"
- Market may genuinely be slow with few launches

## For Your Launch Stream

1. Start backend using start-trencher.bat
2. Wait for "COMPANION FULLY OPERATIONAL" confirmation
3. Start dashboard with npm start in dashboard directory
4. Wait for dashboard to load and show "Live" connection
5. Capture browser window showing dashboard in streaming software
6. Dashboard will update in real-time as market activity occurs

When patterns emerge, they'll appear automatically without any manual action needed - perfect for demonstrating autonomous intelligence.
