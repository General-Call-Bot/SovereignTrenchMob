# TrencherBot Strategy Simulation - 25 Trade Scenarios

## Current Strategy Configuration

| Parameter | Value |
|-----------|-------|
| Stop Loss | -20% |
| TP1 | +50% → Sell 50% of position |
| TP2 | +100% → Sell 50% of remaining (25% of original) |
| Moonbag | 25% rides with trailing stop |
| Trailing Stop Activation | +30% |
| Trailing Stop Distance | 15% below high |
| Boredom Exit | After 30s if velocity dies while +10%+ |
| Max Hold Time | 30 minutes |

## Starting Position: 0.01 SOL (~$2.30) per trade

---

## SCENARIO 1: Perfect Moonshot 🚀
**Price Action:** Entry → +50% → +100% → +300% → dumps to +200%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy 0.01 SOL | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +100% | TP2 | Sell 50% of remaining | 25% remains | $1.15 | $2.875 |
| +300% | - | Holding moonbag | 25% remains | - | - |
| +200% | Trail (15% below +300%) | Sell remaining | 0% | $1.725 | $4.60 |

**Final P&L: +$2.30 (+100%)** ✅

---

## SCENARIO 2: Solid Runner
**Price Action:** Entry → +50% → +80% → dumps to +50%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +80% | - | Holding | 50% remains | - | - |
| +50% | Trail (15% below +80% = +68%) | Sell remaining | 0% | $1.725 | $3.45 |

**Final P&L: +$1.15 (+50%)** ✅

---

## SCENARIO 3: Quick Pump & Dump
**Price Action:** Entry → +60% → instant rug to $0

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +60% | - | Holding | 50% remains | - | - |
| $0 | Rug (too fast for trail) | Remaining lost | 0% | $0 | $1.725 |

**Final P&L: -$0.575 (-25%)** ❌ (but saved by TP1)

---

## SCENARIO 4: Classic Weak Pump
**Price Action:** Entry → +35% → slow bleed to -20%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +35% | Trail activates +30% | Watching | 100% remains | - | - |
| +20% | - | Holding | 100% remains | - | - |
| -20% | Stop Loss | Sell all | 0% | $1.84 | $1.84 |

**Final P&L: -$0.46 (-20%)** ❌

---

## SCENARIO 5: Perfect Double
**Price Action:** Entry → +50% → +100% → dumps to +70%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +100% | TP2 | Sell 50% of remaining | 25% remains | $1.15 | $2.875 |
| +70% | Trail (15% below +100% = +85%) | Sell remaining | 0% | $0.978 | $3.853 |

**Final P&L: +$1.553 (+67.5%)** ✅

---

## SCENARIO 6: Immediate Dump
**Price Action:** Entry → -25% immediately

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| -20% | Stop Loss | Sell all | 0% | $1.84 | $1.84 |

**Final P&L: -$0.46 (-20%)** ❌

---

## SCENARIO 7: Slow Grind Up
**Price Action:** Entry → +20% → +35% → +45% → stagnates at +45%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +30% | Trail activates | Watching | 100% remains | - | - |
| +45% | - | Holding | 100% remains | - | - |
| +45% (30s no trades) | Boredom Exit | Sell all | 0% | $3.335 | $3.335 |

**Final P&L: +$1.035 (+45%)** ✅

---

## SCENARIO 8: 10x Runner 🌙
**Price Action:** Entry → +50% → +100% → +500% → +1000% → dumps to +700%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +100% | TP2 | Sell 50% of remaining | 25% remains | $1.15 | $2.875 |
| +1000% | - | Moonbag riding | 25% remains | - | - |
| +700% | Trail (15% below +1000% = +850%) | Sell remaining | 0% | $5.463 | $8.338 |

**Final P&L: +$6.038 (+262%)** ✅🚀

---

## SCENARIO 9: Tease & Dump
**Price Action:** Entry → +48% → dumps to -30%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +48% | - | No TP1 yet (needs +50%) | 100% remains | - | - |
| +30% | Trail activates | Watching | 100% remains | - | - |
| -20% | Stop Loss | Sell all | 0% | $1.84 | $1.84 |

**Final P&L: -$0.46 (-20%)** ❌ (missed TP1 by 2%)

---

## SCENARIO 10: Choppy Winner
**Price Action:** Entry → +60% → +40% → +70% → +50% → +90% → +60%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +40% | - | Still above trail | 50% remains | - | - |
| +90% | - | New high, trail adjusts | 50% remains | - | - |
| +60% | Trail (15% below +90% = +76.5%) | Sell remaining | 0% | $1.84 | $3.565 |

**Final P&L: +$1.265 (+55%)** ✅

---

## SCENARIO 11: The Stagnator
**Price Action:** Entry → +15% → sits at +12-15% for 2 minutes

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +15% | - | Below trail activation | 100% remains | - | - |
| +12% (stagnant 30s) | Boredom Exit (+10% threshold) | Sell all | 0% | $2.576 | $2.576 |

**Final P&L: +$0.276 (+12%)** ✅ (small win, moved on)

---

## SCENARIO 12: False Breakout
**Price Action:** Entry → +55% → +30% → +25% → -5%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +30% | Trail watching | Holding | 50% remains | - | - |
| +25% | Trail (15% below +55% = +40%) | Sell remaining | 0% | $1.438 | $3.163 |

**Final P&L: +$0.863 (+37.5%)** ✅

---

## SCENARIO 13: The Bleeder
**Price Action:** Entry → +5% → +2% → -3% → -8% → -15% → -20%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| -20% | Stop Loss | Sell all | 0% | $1.84 | $1.84 |

**Final P&L: -$0.46 (-20%)** ❌

---

## SCENARIO 14: Whale Pump
**Price Action:** Entry → +200% instantly → +150%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +100% | TP2 | Sell 50% of remaining | 25% remains | $1.15 | $2.875 |
| +200% | - | Moonbag riding | 25% remains | - | - |
| +150% | Trail (15% below +200% = +170%) | Sell remaining | 0% | $1.553 | $4.428 |

**Final P&L: +$2.128 (+92.5%)** ✅

---

## SCENARIO 15: Dead Cat Bounce
**Price Action:** Entry → -15% → +10% → -25%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| -15% | - | Holding | 100% remains | - | - |
| +10% | - | Below trail activation | 100% remains | - | - |
| -20% | Stop Loss | Sell all | 0% | $1.84 | $1.84 |

**Final P&L: -$0.46 (-20%)** ❌

---

## SCENARIO 16: The Grinder to 3x
**Price Action:** Entry → +30% → +50% → +80% → +100% → +150% → +200% → +180%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +100% | TP2 | Sell 50% of remaining | 25% remains | $1.15 | $2.875 |
| +200% | - | Moonbag at peak | 25% remains | - | - |
| +170% | Trail (15% below +200%) | Sell remaining | 0% | $1.553 | $4.428 |

**Final P&L: +$2.128 (+92.5%)** ✅

---

## SCENARIO 17: Instant Rug After Entry
**Price Action:** Entry → -50% in 5 seconds

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| -20% | Stop Loss | Sell all | 0% | $1.84 | $1.84 |

**Final P&L: -$0.46 (-20%)** ❌ (stop loss saved from -50%)

---

## SCENARIO 18: The Teaser
**Price Action:** Entry → +49% → +40% → +30% → +20% → stagnant

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +49% | - | SO CLOSE to TP1! | 100% remains | - | - |
| +30% | Trail activates | Watching | 100% remains | - | - |
| +20% (stagnant) | Boredom Exit | Sell all | 0% | $2.76 | $2.76 |

**Final P&L: +$0.46 (+20%)** ✅ (boredom exit saved it)

---

## SCENARIO 19: V-Shape Recovery
**Price Action:** Entry → -18% → -10% → +30% → +60% → +45%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| -18% | - | Close to stop loss | 100% remains | - | - |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +60% | - | New high | 50% remains | - | - |
| +45% | Trail (15% below +60% = +51%) | Sell remaining | 0% | $1.668 | $3.393 |

**Final P&L: +$1.093 (+47.5%)** ✅

---

## SCENARIO 20: Max Pain
**Price Action:** Entry → +28% → +15% → +5% → -5% → -15% → -20%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +28% | - | Below trail activation (+30%) | 100% remains | - | - |
| -20% | Stop Loss | Sell all | 0% | $1.84 | $1.84 |

**Final P&L: -$0.46 (-20%)** ❌ (never activated any protection)

---

## SCENARIO 21: The Velocity Killer
**Price Action:** Entry → +25% (hot) → +25% (dead silence for 30s)

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +25% | - | Below trail activation | 100% remains | - | - |
| +25% (stagnant) | Boredom Exit | Sell all | 0% | $2.875 | $2.875 |

**Final P&L: +$0.575 (+25%)** ✅

---

## SCENARIO 22: Graduation Pump
**Price Action:** Entry → +100% → +200% → +400% (graduates to Raydium) → +350%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +100% | TP2 | Sell 50% of remaining | 25% remains | $1.15 | $2.875 |
| +400% | - | Peak at graduation | 25% remains | - | - |
| +340% | Trail (15% below +400%) | Sell remaining | 0% | $2.530 | $5.405 |

**Final P&L: +$3.105 (+135%)** ✅🚀

---

## SCENARIO 23: The Sideways Trap
**Price Action:** Entry → +8% → +12% → +9% → +11% → +7% (30 min passes)

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| 30 min | Max Hold Time | Sell all | 0% | $2.461 | $2.461 |

**Final P&L: +$0.161 (+7%)** ✅ (forced exit, small win)

---

## SCENARIO 24: Pump Fake
**Price Action:** Entry → +70% → +20% → +10% → -10%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +70% | - | Peak | 50% remains | - | - |
| +20% | Trail (15% below +70% = +59.5%) | - | Missed trail! | - | - |
| -10% | - | Holding (no trigger) | 50% remains | - | - |
| -20% | Stop Loss (on remaining) | Sell all | 0% | $0.92 | $2.645 |

**Final P&L: +$0.345 (+15%)** ✅ (TP1 saved it)

---

## SCENARIO 25: The Perfect Trade 💎
**Price Action:** Entry → +50% → +100% → +150% → holds at +140%

| Event | Trigger | Action | Position | Cash Out | Running Total |
|-------|---------|--------|----------|----------|---------------|
| Entry | - | Buy | 100% | $0 | $2.30 invested |
| +50% | TP1 | Sell 50% | 50% remains | $1.725 | $1.725 |
| +100% | TP2 | Sell 50% of remaining | 25% remains | $1.15 | $2.875 |
| +150% | - | Peak | 25% remains | - | - |
| +127.5% | Trail (15% below +150%) | Sell remaining | 0% | $1.308 | $4.183 |

**Final P&L: +$1.883 (+81.9%)** ✅

---

## AGGREGATE STATISTICS

| Outcome | Count | Percentage |
|---------|-------|------------|
| Winners (✅) | 18 | 72% |
| Losers (❌) | 7 | 28% |

### Winners Breakdown:
| P&L Range | Count | Examples |
|-----------|-------|----------|
| +100% or more | 3 | Scenarios 1, 8, 22 |
| +50% to +99% | 5 | Scenarios 2, 5, 10, 14, 16 |
| +25% to +49% | 5 | Scenarios 7, 12, 18, 19, 25 |
| +10% to +24% | 4 | Scenarios 11, 21, 24 |
| Under +10% | 1 | Scenario 23 |

### Losers Breakdown:
All losers capped at **-20%** due to stop loss (Scenarios 3, 4, 6, 9, 13, 15, 17, 20)

---

## KEY INSIGHTS

### What Saves Us:
1. **TP1 at +50%** - Locks in 25% profit on half the position, protects against reversals
2. **Stop Loss at -20%** - Caps all losses, prevents catastrophic rugs
3. **Boredom Exit** - Gets us out of stagnating positions while still green
4. **Trailing Stop** - Lets moonbag ride while protecting gains

### What Hurts Us:
1. **Missing TP1 by small margin** (Scenario 9: +48% dump) - Consider lowering TP1 to +40%?
2. **Never activating trail** (Scenario 20: peaked at +28%) - Consider lowering activation to +25%?
3. **Fast rugs after TP1** (Scenario 3) - Nothing can save this except faster sells

### Suggested Optimizations:
| Current | Suggested | Reasoning |
|---------|-----------|-----------|
| TP1 at +50% | TP1 at +40% | Catch more winners, 2% miss hurts |
| Trail activation +30% | Trail activation +25% | Protect more positions |
| Trail distance 15% | Keep 15% | Good balance |

---

## EXPECTED VALUE CALCULATION

Assuming equal probability of each scenario (which isn't realistic but gives a baseline):

**Total P&L across 25 scenarios:** 
+$2.30 + $1.15 - $0.575 - $0.46 + $1.553 - $0.46 + $1.035 + $6.038 - $0.46 + $1.265 + $0.276 + $0.863 - $0.46 - $0.46 + $2.128 - $0.46 + $2.128 - $0.46 + $0.46 + $1.093 - $0.46 + $0.575 + $3.105 + $0.161 + $0.345 + $1.883

**= +$21.573 across 25 trades**

**Average P&L per trade: +$0.863 (+37.5%)**

With 0.01 SOL ($2.30) position size, that's **+$0.86 average profit per trade**.
