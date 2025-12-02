# Phase 1: Real-Time Price & Volume Alerts ✅

## Overview

**Status:** ✅ IMPLEMENTED
**Impact:** 🔥 HIGH - Catch pumps WHILE they're happening, not after
**Files Changed:** 3 files
**New Files:** 2 files

---

## What Was Built

### Core Component: `realTimePriceMonitor.js`

A sophisticated real-time monitoring system that continuously tracks actively monitored tokens for:

1. **🚀 Price Spike Detection** - Alerts on 10%+ price moves
2. **📊 Volume Spike Detection** - Alerts when SOL inflow is 2x average
3. **🎓 Graduation Proximity Alerts** - Alerts when <5 SOL needed to graduate
4. **👥 Holder Acceleration Alerts** - Alerts when 5+ new holders join quickly

---

## How It Works

### Architecture

```
Token Launch → Viability Check (30s) → Momentum Check (2min) → ACTIVE MONITORING
                                                                        ↓
                                                            Real-Time Price Monitor
                                                                        ↓
                                                            Detects 4 Signal Types
                                                                        ↓
                                                            Instant Desktop Alerts
```

### Monitoring Cycle

1. **Runs every 10 seconds** (synchronized with analysis loop)
2. **Fetches fresh data** for each actively monitored token:
   - Current bonding curve state (price, reserves, graduation %)
   - Current holder count
3. **Builds price history** (keeps last 100 snapshots = 16 minutes)
4. **Compares snapshots** to detect signals
5. **Sends alerts** with 1-minute cooldown to prevent spam

---

## Signal Detection Details

### 1. Price Spike Detection 🚀

**Threshold:** 10%+ price change in 10 seconds
**Severity:**
- **Critical:** 25%+ moves
- **High:** 10-25% moves

**Alert Example:**
```
🚀 PRICE UP: SantaCoin +23.5% in 10s
```

**How it works:**
- Compares current price to previous snapshot (10s ago)
- Calculates percentage change
- Alerts on significant moves (up OR down)

---

### 2. Volume Spike Detection 📊

**Threshold:** SOL inflow 2x average
**Severity:** High

**Alert Example:**
```
📊 VOLUME SPIKE: 4.5 SOL added to SantaCoin (2x average)
```

**How it works:**
- Tracks SOL added to bonding curve reserves
- Calculates average inflow from price history
- Alerts when current inflow exceeds 2x average

---

### 3. Graduation Proximity 🎓

**Threshold:** <5 SOL needed to graduate
**Severity:**
- **Critical:** <2 SOL needed
- **High:** 2-5 SOL needed

**Alert Example:**
```
🎓 NEAR GRADUATION: SantaCoin needs only 1.2 SOL (98.6% complete)
```

**How it works:**
- Checks `solNeededToGraduate` from bonding curve
- Alerts when approaching the 85 SOL graduation threshold
- More urgent as it gets closer

---

### 4. Holder Acceleration 👥

**Threshold:** 5+ new holders in 30 seconds
**Severity:**
- **Critical:** 10+ new holders
- **High:** 5-10 new holders

**Alert Example:**
```
👥 HOLDER SURGE: 8 new holders in 30s for SantaCoin
```

**How it works:**
- Compares current holder count to snapshot from 30s ago
- Calculates holder growth rate (holders per minute)
- Alerts on rapid holder accumulation

---

## Integration Points

### 1. Analysis Loop (`analysisLoop.js`)

**Added:**
```javascript
import realTimePriceMonitor from '../analysis/realTimePriceMonitor.js';

// On start
realTimePriceMonitor.start(tokenTracker);

// On stop
realTimePriceMonitor.stop();

// Cleanup
realTimePriceMonitor.cleanup(activeTokens);
```

**What it does:**
- Starts monitor when analysis loop starts
- Provides tokenTracker reference for accessing active tokens
- Cleans up history for tokens no longer active

---

### 2. Notification Manager (`notificationManager.js`)

**Uses existing:**
```javascript
notificationManager.sendInstantAlert({
  title: 'PRICE SPIKE',
  message: '🚀 PRICE UP: SantaCoin +23.5% in 10s',
  token: tokenData.token,
  severity: 'critical',
  alertData: { priceChange, oldPrice, newPrice },
  link: 'https://pump.fun/[mint]'
});
```

**Result:**
- Desktop notification with sound
- Clickable link to pump.fun
- Console logging with color coding

---

## Configuration

All thresholds are configurable in `realTimePriceMonitor.js`:

```javascript
this.config = {
  checkInterval: 10000,              // Check every 10 seconds
  priceSpikethreshold: 10,           // Alert on 10%+ price moves
  volumeSpikeMultiplier: 2,          // Alert when volume is 2x average
  graduationProximitySOL: 5,         // Alert when within 5 SOL of graduation
  holderAccelerationThreshold: 5,    // Alert when 5+ new holders
  holderAccelerationWindow: 30000    // 30 second window for holder acceleration
};
```

**To adjust:**
- Lower `priceSpikethreshold` to 5 for more sensitive alerts
- Increase `volumeSpikeMultiplier` to 3 for fewer volume alerts
- Adjust `graduationProximitySOL` based on your preference

---

## Alert Cooldown System

**Problem:** Without cooldown, you'd get spammed with alerts for the same token

**Solution:** 1-minute cooldown per alert type per token

**How it works:**
```javascript
const alertKey = `${mintAddress}_${alert.type}`;
const lastAlert = this.lastAlerts.get(alertKey) || 0;

// Skip if too soon (except critical alerts)
if (alert.severity !== 'critical' && now - lastAlert < 60000) {
  return; // Skip this alert
}
```

**Result:**
- You won't get "PRICE UP +11%" every 10 seconds
- But you WILL get another alert if price goes +25% (critical)
- Different alert types are independent (price spike + holder surge = both fire)

---

## Testing

### Test Script: `test-price-monitor.js`

**Run it:**
```bash
node test-price-monitor.js
```

**What it shows:**
- Current tracking state (how many tokens in each stage)
- Active tokens being monitored
- Price monitor statistics
- Recent price history for first token
- Recent changes (price %, holders, graduation %)

**Example output:**
```
=== 🧪 Testing Real-Time Price Monitor ===

📊 Current tracking state:
   Viability Queue: 2
   Light Monitoring: 1
   Active Monitoring: 3
   Filtered: 15

✅ Found 3 actively monitored token(s)

📋 Active Tokens:
   • SantaCoin (SANTA)
     Mint: 4k9H7QdX3P...
     Monitoring since: 10:45:23 AM
     Metrics snapshots: 12

📈 Price Monitor Stats:
   Running: true
   Tokens monitored: 3
   Total snapshots: 36
   Alerts sent: 2

📊 Price History for SantaCoin:
   Recent changes:
   Price: +18.5%
   Holders: +7
   Graduation: 45.2% → 62.8%
```

---

## Performance Impact

### API Calls Per Token Per 10s Cycle:

1. `fetchBondingCurveData()` - 1 call (Helius RPC)
2. `getTokenAccounts()` - 1 call (Helius RPC, cached 1min)

**Total:** ~2 calls per token per 10s

**With 3 active tokens:**
- 6 calls per 10s = 36 calls/min = 2,160 calls/hour

**Helius free tier:** 100,000 requests/day = 4,166/hour
**Conclusion:** ✅ Well within limits

### Caching Strategy:

- Holder count cached for 1 minute (already in `apiClients.js`)
- Price history stored in memory (no DB writes)
- Old history auto-cleaned when tokens leave active monitoring

---

## What This Unlocks

### Before Phase 1:
- ⏱️ Alert when token passes viability check (30s after launch)
- ⏱️ Alert when token passes momentum check (2min after launch)
- ❌ No alerts DURING the pump

### After Phase 1:
- ✅ Alert when price spikes +10% in 10 seconds
- ✅ Alert when volume surges (2x average)
- ✅ Alert when graduation imminent (<5 SOL needed)
- ✅ Alert when holders accelerate (5+ in 30s)
- ✅ Track price movement in real-time
- ✅ Desktop notifications with clickable links

---

## Next Steps

### Quick Win: Dashboard Live Updates (20 min)

Add real-time price changes to the web dashboard:

**What to add:**
- Price change indicators: 🟢 +10% or 🔴 -5%
- Live graduation progress bars
- Time since last update
- Current holder count

**Where:**
- `dashboard/src/App.js` - Add price change display
- `src/api/dashboardWebSocket.js` - Stream price updates
- Connect to `realTimePriceMonitor.getPriceHistory()`

---

### Phase 2: Smart Buyer Intelligence (2-3 hours)

Now that we have real-time monitoring, next is knowing WHO is buying:

**Implement:**
- Wallet PnL tracking across tokens
- Smart money wallet database (80%+ win rate)
- Insider cluster detection
- Real hold time calculation

---

## Files Changed

### New Files:
1. `src/analysis/realTimePriceMonitor.js` - Core monitoring system
2. `test-price-monitor.js` - Test script

### Modified Files:
1. `src/jobs/analysisLoop.js` - Integration with analysis loop
2. `ELITE-BOT-ROADMAP.md` - Updated with Phase 1 completion
3. `PHASE-1-PRICE-ALERTS.md` - This documentation

---

## Troubleshooting

### "No actively monitored tokens found"

**Cause:** Tokens haven't passed viability + momentum checks yet

**Solution:**
- Wait for new tokens to launch
- Check if tokens are passing filters with `node check-status.js`
- Lower momentum thresholds in `filterStages.js` if needed

---

### "Price monitor not sending alerts"

**Possible causes:**
1. Price changes < 10% threshold
2. Alert cooldown active (1 min between similar alerts)
3. No significant volume/holder changes

**Debug:**
```bash
node test-price-monitor.js
```

Check recent price history to see if changes are being detected.

---

### "Too many alerts"

**Solution:** Adjust thresholds in `realTimePriceMonitor.js`:

```javascript
priceSpikethreshold: 15,           // Increase from 10 to 15
volumeSpikeMultiplier: 3,          // Increase from 2 to 3
holderAccelerationThreshold: 10,   // Increase from 5 to 10
```

---

## Summary

✅ **Phase 1 Complete**

**You now have:**
- Real-time price spike detection
- Volume surge alerts
- Graduation proximity warnings
- Holder acceleration tracking
- Desktop notifications for all signals
- 1-minute alert cooldown to prevent spam
- Automatic cleanup of old data

**Your bot is now 75% Elite** 🚀

The gap between "token launched" and "token pumping" is closed. You'll get alerted DURING pumps, not after they're over.

**Next:** Add dashboard live updates, then move to Phase 2 (Smart Buyer Intelligence).
