# War Mode Refactor Specification
## "The Valve Switch Architecture"

### Document Purpose
This spec defines a refactor to make War Mode the ONLY active system when in a position. Currently there are two parallel systems (scanning + war mode) that don't sync properly, causing stale dashboard data and split-brain issues.

---

## Current Problems

1. **Split Brain**: War Mode tracks position separately from paperExecutor. Dashboard reads paperExecutor, which has stale data.

2. **Price Staleness**: Token ran from $51K to $110K mcap but dashboard showed -1.2% because paperExecutor never got price updates.

3. **Multiple Position Confusion**: Config allows 3 positions but War Mode only tracks 1. Creates undefined behavior.

4. **Scanning Continues During Position**: Resources wasted scanning for new tokens when we should be laser-focused on active position.

---

## Target Architecture

```
SCANNING MODE (no position):
┌─────────────────────────────────────────────┐
│  PumpPortal WebSocket (new tokens)          │
│              ↓                              │
│  Token Tracker → Alert Aggregator           │
│              ↓                              │
│  Viability/Momentum Checks                  │
│              ↓                              │
│  Decision Engine → BUY DECISION             │
│              ↓                              │
│  [VALVE SWITCH] → Enter War Mode            │
└─────────────────────────────────────────────┘

WAR MODE (1 position active):
┌─────────────────────────────────────────────┐
│  ⛔ SCANNING: COMPLETELY PAUSED             │
│  ⛔ New token processing: STOPPED           │
│                                             │
│  Helius Price Feed (1s refresh) ────┐      │
│  Trade WebSocket (every trade) ─────┤      │
│  Exit Logic (stops, trails, TP) ────┤      │
│                                     ↓      │
│                              War Mode       │
│                                     ↓      │
│                            paperExecutor    │
│                                     ↓      │
│                              Dashboard      │
│                                             │
│  [EXIT TRIGGERED] → Return to Scanning      │
└─────────────────────────────────────────────┘
```

---

## Core Principles

1. **Single Source of Truth**: `paperExecutor` holds position state. War Mode WRITES to it. Dashboard READS from it.

2. **Max 1 Position**: Enforced everywhere. No multi-position complexity for now.

3. **Complete Valve Switch**: When in position, scanning is OFF. Not paused, not reduced - OFF.

4. **War Mode Owns Position Lifecycle**: Entry to exit, War Mode is responsible for all price updates and exit decisions.

---

## Files To Modify

### 1. `src/config.js`
**Change**: Set `maxPositions: 1` 

```javascript
// Around line 233
maxPositions: parseInt(process.env.AUTO_MAX_POSITIONS) || 1,  // CHANGED from 3
```

### 2. `src/trading/decisionEngine.js`
**Change**: Hard block if ANY position exists

```javascript
// In analyzeEntry() method, add at the start:
const currentPositions = paperExecutor.getPositions();
if (currentPositions.size > 0) {
  return {
    action: 'HOLD',
    confidence: 0,
    reasoning: 'Already in position - max 1 position allowed',
    params: {}
  };
}
```

### 3. `src/trading/autonomousTrader.js`
**Changes**:

a) In `start()` method - DON'T start position monitoring loop (War Mode handles it)
```javascript
// REMOVE or COMMENT OUT:
// this.positionCheckInterval = setInterval(...)
// this.priceUpdateInterval = setInterval(...)
```

b) After successful buy - activate War Mode and STOP everything else:
```javascript
// After executeBuy succeeds:
if (result.success) {
  // Pause ALL scanning
  scanningMode.pause();
  
  // Stop processing new tokens
  // (War Mode activation already happens, but ensure scanning is dead)
  
  // War Mode now owns this position entirely
}
```

c) Remove `monitorPositions()` and `updatePositionPrices()` methods - War Mode handles this now.

### 4. `src/modes/warMode.js`
**Changes**:

a) Ensure `paperExecutor` import exists (already added)

b) In `updatePriceFromHelius()` - sync to paperExecutor (already added, verify it works):
```javascript
// After calculating P&L, sync to paperExecutor:
if (pos.mintAddress && paperExecutor) {
  paperExecutor.updatePositionPrice(
    pos.mintAddress,
    pos.currentPrice,
    priceData.priceSOL,
    { velocity: pos.sellVelocity || 0, holders: pos.holdersCount || 0 }
  );
}
```

c) In `processTradeEvent()` - also sync after trade-based price updates:
```javascript
// After updating position from trade data, sync:
if (this.position && paperExecutor) {
  paperExecutor.updatePositionPrice(
    this.position.mintAddress,
    this.position.currentPrice,
    this.position.currentPriceSOL,
    { velocity: this.position.sellVelocity || 0 }
  );
}
```

d) In `deactivate()` - ensure clean handoff back to scanning:
```javascript
// At end of deactivate():
scanningMode.resume();
```

### 5. `src/modes/scanningMode.js`
**Changes**:

a) Add a hard `isActive` check that War Mode can set:
```javascript
// Add property:
this.blockedByWarMode = false;

// Add method:
blockForWarMode() {
  this.blockedByWarMode = true;
  this.pause();
  // Also stop the analysis loop
}

unblockFromWarMode() {
  this.blockedByWarMode = false;
  this.resume();
}
```

b) In any token processing, early return if blocked:
```javascript
if (this.blockedByWarMode) return;
```

### 6. `src/jobs/analysisLoop.js`
**Change**: Check if War Mode is active, skip ALL analysis if so:

```javascript
// At the very start of runAnalysisCycle():
if (warMode.isActive()) {
  // War Mode owns everything - do nothing
  return;
}
```

### 7. `src/api/pumpportalWs.js` (or wherever new tokens come in)
**Change**: Don't process new tokens if War Mode active:

```javascript
// When receiving new token:
if (warMode.isActive()) {
  // Silently ignore - we're focused on our position
  return;
}
```

### 8. `src/trading/paperExecutor.js`
**Change**: Ensure `updatePositionPrice` broadcasts to dashboard:

```javascript
// At end of updatePositionPrice():
dashboardWebSocket.broadcast('position_update', {
  mintAddress,
  position: this.virtualPortfolio.positions.get(mintAddress)
});
```

### 9. `src/api/dashboardAPI.js`
**Change**: Already updated `/positions/exit` to work with paper mode. Verify it:
- Calls `paperExecutor.executeSell()`
- Deactivates War Mode
- Resumes scanning

---

## Data Flow After Refactor

### On Buy:
```
1. DecisionEngine says BUY
2. autonomousTrader.executeBuy()
3. paperExecutor.executeBuy() → creates position
4. warMode.activate() → subscribes to Helius + trade stream
5. scanningMode.blockForWarMode() → scanning STOPS
6. analysisLoop sees warMode.isActive() → does nothing
7. pumpportalWs sees warMode.isActive() → ignores new tokens
```

### While In Position:
```
1. Helius sends price update (every 1s)
2. warMode.updatePriceFromHelius()
3. warMode syncs to paperExecutor.updatePositionPrice()
4. paperExecutor broadcasts to dashboard
5. Dashboard shows real-time P&L

ALSO:
1. Trade WebSocket sends buy/sell events
2. warMode.processTradeEvent()
3. warMode checks exit conditions
4. warMode syncs to paperExecutor
```

### On Exit:
```
1. Exit condition hit (stop loss, take profit, manual, trailing stop)
2. warMode.triggerEmergencyExit() or triggerTakeProfit()
3. autonomousTrader receives event
4. paperExecutor.executeSell()
5. warMode.deactivate()
6. scanningMode.unblockFromWarMode() → scanning RESUMES
7. Back to looking for next opportunity
```

---

## Edge Cases To Handle

### 1. Bot Restart With Active Position
- On startup, check if paperExecutor has positions
- If yes, activate War Mode for that position
- Don't start scanning until position is closed

### 2. Manual Exit Button
- `/positions/exit` endpoint should work
- Must deactivate War Mode
- Must resume scanning

### 3. WebSocket Disconnection
- Helius price feed drops
- War Mode should have fallback (already has backup polling)
- Log warnings but don't crash

### 4. Token Graduates Mid-Position
- Price feed might change
- Helius should still work for graduated tokens
- Test this scenario

---

## Testing Checklist

After implementation, verify:

- [ ] Buy a token → scanning completely stops (check logs)
- [ ] Dashboard shows real-time P&L updates (not stale)
- [ ] P&L matches what Helius/DexScreener shows
- [ ] Manual exit button works
- [ ] After exit, scanning resumes
- [ ] Can't buy second token while in position
- [ ] Restart bot with position → War Mode activates automatically
- [ ] Stop loss triggers correctly
- [ ] Take profit triggers correctly
- [ ] Trailing stop works

---

## Files Summary

| File | Change Type | Priority |
|------|-------------|----------|
| config.js | Tiny (1 line) | 1 |
| decisionEngine.js | Small (add block) | 2 |
| analysisLoop.js | Small (add check) | 3 |
| pumpportalWs.js | Small (add check) | 4 |
| scanningMode.js | Medium (add methods) | 5 |
| autonomousTrader.js | Medium (remove loops) | 6 |
| warMode.js | Medium (ensure syncs) | 7 |
| paperExecutor.js | Small (add broadcast) | 8 |
| dashboardAPI.js | Already done | - |

---

## Success Criteria

1. **Zero stale data**: Dashboard P&L matches actual token price within 2 seconds
2. **Clean valve switch**: Logs show scanning STOP on buy, RESUME on exit
3. **No split brain**: Only paperExecutor holds position state
4. **Manual control**: Exit button works instantly
5. **Reliable exits**: Stop loss at -10% actually exits at -10%, not -43%
