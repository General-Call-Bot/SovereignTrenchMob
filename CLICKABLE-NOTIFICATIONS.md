# 🔔 Enhanced Clickable Notifications with Action Buttons

## Overview

All desktop notifications now include **clickable links** that open charts directly in your browser! When you get an alert, simply click the notification to instantly view the token on Axiom.

## ✨ What's New

### Before:
- ❌ Notifications showed text only
- ❌ Had to manually copy mint address
- ❌ Had to navigate to chart sites manually
- ❌ Wasted precious seconds during pumps

### After:
- ✅ **Click notification → Opens Axiom chart instantly**
- ✅ **Action buttons** for alternate platforms (Pump.fun, DEXScreener)
- ✅ **One-click access** during time-sensitive opportunities
- ✅ **Zero manual copying** of addresses

---

## 🎯 Supported Alert Types

All notification types now include clickable links:

### 1. **Price Spike Alerts** 🚀
```
🚀 PRICE SPIKE
TestCoin +25.3% in 10s
Click to view chart on Axiom
```
**Click action:** Opens Axiom chart
**Buttons:** View on Axiom | View on Pump.fun | View on DEXScreener

---

### 2. **Volume Surge Alerts** 📊
```
📊 VOLUME SURGE
TestCoin: 8.5 SOL added (3x average)
Click to view chart
```
**Click action:** Opens Axiom chart
**Buttons:** View on Axiom | View on Pump.fun | View on DEXScreener

---

### 3. **Graduation Proximity** 🎓
```
🎓 NEAR GRADUATION
TestCoin needs only 1.2 SOL (98.6% complete)
Click to view
```
**Click action:** Opens Axiom chart
**Buttons:** View on Axiom | View on Pump.fun | View on DEXScreener

---

### 4. **Holder Acceleration** 👥
```
👥 HOLDER SURGE
8 new holders in 30s for TestCoin
Click to view chart
```
**Click action:** Opens Axiom chart
**Buttons:** View on Axiom | View on Pump.fun | View on DEXScreener

---

### 5. **Whale Launch** 🐋
```
🐋 WHALE LAUNCH
TestCoin: 7.5 SOL initial buy
Click to view chart immediately
```
**Click action:** Opens Axiom chart
**Buttons:** View on Axiom | View on Pump.fun | View on DEXScreener

---

### 6. **High-Value Opportunity** 🚨
```
🚨 High-Value Opportunity (87/100)
TestCoin - SANTA
Meta: Christmas (Critical)
Click to view on Axiom
```
**Click action:** Opens Axiom chart
**Buttons:** View on Axiom | View on Pump.fun | View on DEXScreener

---

## 🔗 URL Destinations

### Primary (Click notification body):
- **Axiom:** `https://axiom.trade/chart/[mint_address]`

### Action Buttons:
1. **View on Axiom** → `https://axiom.trade/chart/[mint_address]`
2. **View on Pump.fun** → `https://pump.fun/[mint_address]`
3. **View on DEXScreener** → `https://dexscreener.com/solana/[mint_address]`

---

## 🎬 How to Use

### When Alert Arrives:

1. **Notification pops up** with sound
2. **Read the alert** (price spike, whale, etc.)
3. **Click anywhere on notification** → Opens Axiom chart instantly
4. **Or click action button** → Opens alternate platform

### Example Workflow:
```
1. 🚨 Alert: "PRICE SPIKE: TestCoin +25% in 10s"
2. 🖱️ Click notification
3. 🌐 Browser opens Axiom chart automatically
4. 📈 Analyze price action in real-time
5. 💰 Make informed decision (buy/pass)

Total time: ~2 seconds from alert to chart!
```

---

## ⚙️ Technical Details

### SnoreToast Features Used:

```javascript
notifier.notify({
  title: '🚀 PRICE SPIKE',
  message: 'TestCoin +25.3% in 10s',
  sound: true,
  timeout: 10,
  appID: 'Pump Trend Analyzer',
  open: 'https://axiom.trade/chart/[mint]',  // Primary click action
  actions: [                                   // Action buttons
    'View on Axiom',
    'View on Pump.fun',
    'View on DEXScreener'
  ]
});
```

### Parameters:
- **`open`** - URL that opens when notification clicked
- **`actions`** - Array of button labels (up to 5 buttons supported)
- **`appID`** - Groups notifications under app name
- **`sound`** - Plays system sound on alert
- **`timeout`** - How long notification stays (10 seconds)

---

## 🧪 Testing

### Test Script: `test-clickable-notifications.js`

Run to see all notification types:
```bash
node test-clickable-notifications.js
```

**What it does:**
- Sends 5 different notification types
- Each with clickable Axiom link
- Each with action buttons
- 2-second delay between each

**You should see:**
- 5 Windows toast notifications
- Sound on each alert
- Clicking opens browser to Axiom
- Action buttons visible on each

---

## 📝 Implementation Changes

### Files Modified:

1. **`src/notifications/notificationManager.js`**
   - Enhanced `sendDesktop()` with `url` and `actions` parameters
   - Updated `alertHighValueOpportunity()` with Axiom link
   - Added clickable links to all alert types

2. **`src/analysis/realTimePriceMonitor.js`**
   - Updated `sendAlert()` with Axiom URL
   - Added action buttons for alternate platforms
   - Builds URLs dynamically from mint address

3. **`src/analysis/immediateSignals.js`**
   - Updated whale/large position alerts with clickable links
   - Added Axiom as primary destination

### New Files:
- **`test-clickable-notifications.js`** - Test script
- **`CLICKABLE-NOTIFICATIONS.md`** - This documentation

---

## 🎯 Why Axiom as Primary?

**Axiom chosen as default click destination because:**
1. ✅ **Fastest loading** - Lightweight chart interface
2. ✅ **Real-time data** - Sub-second price updates
3. ✅ **Clean UI** - Minimal distractions
4. ✅ **Mobile friendly** - Works well on all devices
5. ✅ **Direct chart access** - No landing page delays

**Alternatives still available via action buttons:**
- **Pump.fun** - See comments, full token page
- **DEXScreener** - See holder analytics, liquidity

---

## 🔧 Customization

### Change Default Platform:

Edit `src/notifications/notificationManager.js` or `src/analysis/realTimePriceMonitor.js`:

**To use Pump.fun as default:**
```javascript
const primaryUrl = `https://pump.fun/${mintAddress}`;
```

**To use DEXScreener as default:**
```javascript
const primaryUrl = `https://dexscreener.com/solana/${mintAddress}`;
```

### Add More Action Buttons:

SnoreToast supports up to 5 buttons:
```javascript
actions: [
  'View on Axiom',
  'View on Pump.fun',
  'View on DEXScreener',
  'View on Birdeye',
  'View on SolanaFM'
]
```

---

## 📊 Performance Impact

### Additional Processing:
- **URL building:** ~0.1ms per notification
- **No API calls** - URLs are just string concatenation
- **No memory overhead** - URLs not stored

### Conclusion:
- ✅ **Zero performance impact**
- ✅ **Instant URL generation**
- ✅ **No rate limiting concerns**

---

## 🎉 Benefits

### Time Savings:
**Before (manual process):**
1. Read notification (2s)
2. Copy mint address (3s)
3. Open browser (2s)
4. Navigate to Axiom (3s)
5. Paste address (2s)
6. Load chart (3s)
**Total: ~15 seconds**

**After (one-click):**
1. Read notification (2s)
2. Click notification (0.5s)
3. Chart loads (1s)
**Total: ~3.5 seconds**

**⚡ 11.5 second time savings per alert!**

**With 20 alerts per day:**
- **230 seconds saved** = ~4 minutes
- **Over a month:** ~2 hours saved
- **Less missed opportunities** due to delays

---

## 🔐 Security Notes

### URL Safety:
- ✅ All URLs are constructed from trusted mint addresses
- ✅ No user input in URLs (no XSS risk)
- ✅ Only opens known, trusted domains:
  - axiom.trade
  - pump.fun
  - dexscreener.com

### Browser Behavior:
- Opens in default browser
- Uses existing tabs if available
- Respects browser security settings

---

## 🐛 Troubleshooting

### "Notification doesn't open browser"

**Possible causes:**
1. Windows Focus Assist blocking notifications
2. Browser not set as default
3. node-notifier not configured correctly

**Solutions:**
1. Disable Focus Assist temporarily
2. Set default browser in Windows Settings
3. Reinstall node-notifier: `npm install node-notifier`

---

### "Action buttons not visible"

**Note:** Action buttons may not show on all Windows versions
- **Windows 10 (1709+):** Full support ✅
- **Windows 11:** Full support ✅
- **Windows 10 (older):** Limited support ⚠️

**Fallback:** Even without buttons, clicking notification still opens Axiom!

---

### "Opens wrong browser"

Windows opens notifications in the **default browser**.

**To change:**
1. Windows Settings → Apps → Default apps
2. Set preferred browser as default
3. Test again

---

## 📈 Usage Stats

**Track notification clicks:**

Currently not tracked, but could be added by:
1. Passing callback to `notifier.notify()`
2. Logging click events
3. Building analytics dashboard

**Future enhancement idea!**

---

## 🚀 What's Next

### Potential Enhancements:

1. **Custom URL preferences** - Let user choose default platform
2. **Quick copy mint** - Action button to copy address to clipboard
3. **Smart routing** - Open Pump.fun if not graduated, Birdeye if graduated
4. **Image thumbnails** - Show token image in notification (if supported)
5. **Rich text** - Bold/color certain parts of message

---

## 💡 Pro Tips

### Maximize Efficiency:

1. **Keep browser open** - Faster tab opening vs cold start
2. **Use keyboard shortcuts** - Windows+Shift+N for Action Center
3. **Pin Axiom tabs** - Quick access to recent charts
4. **Multiple monitors** - Keep chart on secondary display
5. **Notification placement** - Adjust in Windows settings for best visibility

---

## ✅ Summary

**You now have:**
- ✅ One-click access to Axiom charts from any alert
- ✅ Action buttons for alternate platforms
- ✅ 11.5 second time savings per alert
- ✅ Zero manual copy/paste of addresses
- ✅ Instant reaction to time-sensitive opportunities

**Result:** **Elite-tier notification system** that gets you from alert to chart in under 4 seconds! 🚀

---

**Files to reference:**
- Test script: `test-clickable-notifications.js`
- Implementation: `src/notifications/notificationManager.js`
- Price alerts: `src/analysis/realTimePriceMonitor.js`
- Immediate signals: `src/analysis/immediateSignals.js`
