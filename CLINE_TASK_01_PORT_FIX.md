🤖 FOR CLINE: Task 1 - Resolve Port 3000 Conflict and Verify System Startup

THE SITUATION:
The Pump Trend Analyzer won't start because port 3000 is occupied by a lingering process. When you try to start the system with `npm start`, it crashes with this error:

"Error: listen EADDRINUSE: address already in use :::3000"

This is blocking everything else. We need a clean system startup before we can proceed with any other improvements.

THE VISION OF EXCELLENCE:
The analyzer should start cleanly every time without port conflicts. All components should initialize successfully:
- Database connection establishes
- WebSocket connects to pump.fun stream  
- Web dashboard launches on port 3000 (or alternative port)
- AI classification working (Ollama responding)
- Market signal analysis queueing tokens properly
- Decision engine generating trading signals

WHY THIS MATTERS:
We can't develop, test, or deploy if the system won't start. This is foundational - everything else depends on having a running, stable system. On a live stream, we need 100% reliability on startup. No fumbling with port conflicts while viewers are watching.

YOUR SPECIFIC TASK:

**Step 1: Find and Kill the Process Using Port 3000**

Run this command to find what's using the port:
```powershell
Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess
```

If it returns a process ID, kill it:
```powershell
Stop-Process -Id [PID] -Force
```

**Step 2: Alternative Solution - Add Port Conflict Handling**

If the process can't be found or killed, modify the web server to handle port conflicts gracefully.

File: `src/web/webServer.js`

Find the line where the server starts listening (around line 347):
```javascript
server.listen(port, () => {
```

Replace with a function that tries alternative ports:
```javascript
function startWithFallback(port, maxRetries = 5) {
  let attempts = 0;
  
  const tryPort = (currentPort) => {
    server.listen(currentPort, () => {
      console.log(`✅ Web dashboard running at http://localhost:${currentPort}`);
    }).on('error', (err) => {
      if (err.code === 'EADDRINUSE' && attempts < maxRetries) {
        attempts++;
        console.log(`Port ${currentPort} busy, trying ${currentPort + 1}...`);
        tryPort(currentPort + 1);
      } else {
        console.error('Failed to start web server:', err);
        process.exit(1);
      }
    });
  };
  
  tryPort(port);
}

startWithFallback(3000);
```

This way, if port 3000 is busy, it automatically tries 3001, 3002, etc.

**Step 3: Verify Clean Startup**

Start the analyzer:
```bash
cd C:\Users\zenit\projects\pump-trend-analyzer
npm start
```

You should see:
```
✅ Database ready ✅
✅ WebSocket connected ✅
✅ Web dashboard started ✅
✅ Meta trend detector started ✅
✅ System is RUNNING - Monitoring token launches and graduations
```

NO errors about port conflicts or EADDRINUSE.

**Step 4: Let It Run for 5 Minutes**

Once started successfully, let the system run for at least 5 minutes and capture the output showing:

1. **Tokens being classified with themes and confidence:**
   - Example: "7:45 PM | NEW: TokenName | Theme: AI_BOTS (92% confidence)"
   - NOT: "Theme: UNCATEGORIZED (0% confidence)" on every token

2. **Market signals being generated:**
   - Example: "📊 Market signals for 'TokenName': 15 buyers, 12.3 tx/min, heat: 82"
   - These should appear 60 seconds after token launches

3. **Decision engine making calls:**
   - Example: "🎯 SIGNAL: BUY - Score: 78 - Reason: High market heat with AI_BOTS theme..."
   - This is NEW functionality from what Cline just built

4. **No crashes or critical errors:**
   - System stays running for the full 5 minutes
   - No unhandled exceptions
   - No "WebSocket disconnected" messages

**Step 5: Document What You See**

Create a summary showing:
- What port the web dashboard ended up on
- How many tokens were analyzed in the 5-minute test
- How many had successful AI classifications vs UNCATEGORIZED
- How many trading signals were generated
- Any errors or warnings that appeared

ACCEPTANCE CRITERIA:
- [ ] System starts without port conflicts
- [ ] All components initialize successfully  
- [ ] Web dashboard accessible in browser
- [ ] Tokens streaming and being analyzed in real-time
- [ ] AI classifications working (not all UNCATEGORIZED)
- [ ] Market signals generating after 60 seconds
- [ ] Decision engine producing trading signals
- [ ] No crashes during 5-minute test run

TESTING INSTRUCTIONS:
After getting it running for 5 minutes, open a browser to http://localhost:3000 (or whatever port it's using) and verify:
- You can see the dashboard
- Token data is displaying
- The page updates in real-time as new tokens come in

ERROR HANDLING REQUIREMENTS:
The port conflict fix should be permanent - once solved, it should never happen again. Either the lingering process is killed, or the auto-fallback code prevents it from ever being an issue.

WHAT SUCCESS LOOKS LIKE:
You run `npm start`, the system boots up cleanly with all green checkmarks, tokens start streaming in with themes and confidence scores, market analysis happens at 60 seconds, trading signals appear with opportunity scores and reasoning. You can open the web dashboard and watch everything happening live.

NOW GET TO WORK:
This is foundational infrastructure. Do it right, test thoroughly, document what you find. The next Director thread will use your findings to guide the next steps.
