# Elite Discord Alerts Integration

## What Was Done

Your Discord webhook has been integrated with a **quality-first** approach. Alerts are ONLY sent when a trade passes ALL validation checks.

## Alert Flow

```
Token Detected
     ↓
Score Check (80+) ──→ FAIL → No Discord
     ↓ PASS
Momentum Validator ──→ FAIL → No Discord  
     ↓ PASS
Decision Engine ──→ SKIP → No Discord
     ↓ BUY
Execute Trade ──→ FAIL → No Discord
     ↓ SUCCESS
╔════════════════════════════════════╗
║   DISCORD ALERT SENT              ║
║   (Token passed ALL checks)       ║
╚════════════════════════════════════╝
```

## Quality Requirements (Default)

For a Discord alert to be sent, the token must have:

| Check | Requirement |
|-------|-------------|
| Composite Score | 80+ |
| Holders | 15+ |
| Rug Risk | LOW or MEDIUM only |
| Buyer Quality | Not "Suspicious" or "Bot-dominated" |
| Momentum | Validated (not dumping) |
| Confidence | 70%+ |

## What You'll See

Example Discord embed:
```
🔥 TokenName (SYMBOL)

Signals: whale launch, volume spike, momentum breakthrough
Volume: Organic Growth

📊 Score: 87/100          👥 Holders: 45
📈 Momentum: RISING       ⚠️ Risk: LOW  
💰 Position: 0.500 SOL    🎯 Confidence: 85%

🔗 Trade Links
Axiom | Photon | DexScreener

Quality Score: 95/100 | 10:19:48 PM
```

## Configuration

Your webhook is stored in `.env`:
```
ELITE_DISCORD_WEBHOOK=https://discord.com/api/webhooks/...
```

## Files Created/Modified

1. **NEW:** `/src/notifications/eliteDiscordNotifier.js` - Quality-filtered Discord alerts
2. **MODIFIED:** `/src/trading/autonomousTrader.js` - Integrated Discord alerts after successful buys
3. **MODIFIED:** `.env` - Added your webhook URL

## Adjusting Requirements

If you want to adjust what qualifies as a "solid call", you can modify the requirements in `eliteDiscordNotifier.js`:

```javascript
this.requirements = {
  minScore: 80,           // Raise to 85 for even stricter
  minHolders: 15,         // Raise to 25 for more established tokens
  maxRugRisk: 'MEDIUM',   // Change to 'LOW' for lowest risk only
  minConfidence: 70,      // Raise to 80 for higher confidence
};
```

## Key Points

- **NO SPAM** - Only validated trades trigger alerts
- **QUALITY OVER QUANTITY** - High bar for what gets sent
- **FULL CONTEXT** - Each alert includes score, momentum, risk, links
- **COOLDOWN** - Same token won't alert twice within 10 minutes

The bot will now only ping your Discord when it finds something worth looking at.
