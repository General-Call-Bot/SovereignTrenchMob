# Pump Trend Analyzer - AI Trenching Companion Development

## Project Vision

You are building a **fully agentic AI trenching companion** for Solana/Pump.fun token traders. Think of it as a Bloomberg Terminal meets your smartest degen friend who never sleeps. The AI doesn't just answer questions - it watches the market WITH you, learns your preferences, and proactively tells you what matters.

### End User Experience (The Dream)

A trader opens the dashboard and the AI says:
- "gm ser, PEPE tokens are heating up - 8 graduations in the last hour, might be a meta shift"
- Trader asks: "Why did $BONK just graduate so fast?"
- AI responds: "Let me check Solscan..." then analyzes on-chain data and says: "3 whale wallets bought early, combined $12K, no insiders detected, organic pump"
- AI proactively says: "You've been trenching for 6 hours, maybe touch grass? Historically your best trades happen after breaks"

The AI learns from every interaction, remembers corrections, and gets smarter over time. Eventually, users can connect their wallet and trade directly from the platform.

## Current State (What Exists)

### Working Features ✅
- Real-time token monitoring via PumpPortal WebSocket
- AI theme classification using Ollama (local LLM)
- Market validation after 60 seconds (unique buyers, transaction velocity)
- PostgreSQL database for token history
- Web dashboard with real-time updates
- Proactive notification system (hot themes, viral tokens)
- User corrections saved to database for AI learning

### Known Bugs 🐛
1. Missing price tracking, whale detection, liquidity monitoring files
2. Database schema missing columns (market_heat, unique_buyers, tx_velocity)
3. Viral notifications don't include links to Solscan/Pump.fun
4. Chat system needs better error handling
5. Frontend has no error boundaries (crashes on bad data)
6. CLANKER theme over-triggers (AI confused by creator address)

### Architecture
```
pump-trend-analyzer/
├── src/
│   ├── api/           # WebSocket connections
│   ├── analysis/      # AI detection, market signals
│   ├── database/      # PostgreSQL queries
│   ├── web/           # Express server + frontend
│   └── utils/         # Helpers, logging
```

## Phase 1: Fix Foundation (Week 1)

### Goal
Make the existing system rock-solid and complete the market validation features that are half-implemented.

### Tasks

**1. Complete Market Validation System**
Create three missing analysis modules:

`src/analysis/priceTracker.js` - Real-time price tracking
- Fetch price from Helius API every 30 seconds
- Calculate % change since launch
- Track ATH (all-time high) and when it occurred
- Return: `{ priceUSD, hasPrice, priceChangePercent, ath, athTime }`

`src/analysis/whaleDetector.js` - Large wallet tracking  
- Parse Helius transaction data for buys >$1000
- Track unique whale wallets
- Identify largest single purchase
- Return: `{ whaleCount, largestBuy, whaleWallets[], hasWhales }`

`src/analysis/liquidityChecker.js` - Liquidity safety analysis
- Check LP (liquidity pool) amount via Raydium/Jupiter API
- Detect if LP is burned (rug-proof) or locked
- Calculate rug risk score based on LP status
- Return: `{ liquidityUSD, lpBurned, lpLocked, rugRisk }`

**2. Fix Database Schema**
Add missing columns to `tokens` table:
```sql
ALTER TABLE tokens ADD COLUMN market_heat INTEGER DEFAULT 0;
ALTER TABLE tokens ADD COLUMN unique_buyers INTEGER DEFAULT 0;
ALTER TABLE tokens ADD COLUMN tx_velocity DECIMAL(10,2) DEFAULT 0;
ALTER TABLE tokens ADD COLUMN price_usd DECIMAL(20,10);
ALTER TABLE tokens ADD COLUMN price_change_percent DECIMAL(10,2);
ALTER TABLE tokens ADD COLUMN whale_count INTEGER DEFAULT 0;
ALTER TABLE tokens ADD COLUMN liquidity_usd DECIMAL(20,2);
ALTER TABLE tokens ADD COLUMN rug_risk VARCHAR(50);
ALTER TABLE tokens ADD COLUMN lp_burned BOOLEAN DEFAULT false;
```

**3. Enhance Notifications**
Modify `notificationEngine.js` viral alerts to include:
- Token mint address
- Direct links: Solscan, Pump.fun, DexScreener
- Snapshot of token data (so it persists even if token rugs)

**4. Add Frontend Error Handling**
Wrap all WebSocket message handlers in try-catch blocks so bad data doesn't crash the UI.

**5. Fix CLANKER Over-Classification**
Filter out creator address before sending to AI - the theme detector should never see who created the token, only what the token is about.

### Success Criteria
- All tokens show price, whales, and liquidity data
- Notifications are clickable and take you to Solscan
- Frontend never crashes from bad data
- CLANKER classifications drop from 16% to <2%

## Phase 2: Deep On-Chain Analysis (Week 2-3)

### Goal  
Add the "blockchain detective" features - let AI analyze Solscan data, wallet histories, and answer questions about token fundamentals.

### Tasks

**1. Solscan API Integration**
Create `src/analysis/solscanAnalyzer.js`:
- Fetch complete transaction history for any token
- Parse wallet addresses involved
- Identify insider wallets (early buyers who are connected)
- Detect patterns (pump & dump, organic growth, bot activity)

**2. Wallet Deep Dive**
Create `src/analysis/walletAnalyzer.js`:
- Given a wallet address, fetch its complete history
- Check if wallet is known insider/whale/bot
- Calculate wallet profitability (wins vs losses)
- Identify wallet relationships (who trades with whom)

**3. Conversational Q&A**
Enhance chat system to handle questions like:
- "Why did this token graduate so fast?"
- "Show me the wallet that bought $5K early"
- "Is this a rug pull?"
- "Who are the top holders?"

The AI should:
- Use Solscan API to get data
- Parse and analyze the data
- Respond in natural language
- Show proof (links to Solscan transactions)

**4. Token Comparison**  
Add ability to compare two tokens:
- "Compare $PEPE vs $DOGE - which had better early metrics?"
- AI analyzes and explains differences

### Success Criteria
- User can ask "why did [token] graduate?" and get detailed analysis
- AI can identify insider wallets and explain patterns
- Wallet analysis works (shows history, profitability, connections)

## Phase 3: Learning & Personalization (Week 4)

### Goal
Make the AI truly learn from the user and adapt to their preferences.

### Tasks

**1. User Preference System**
Create `src/user/preferences.js`:
- Track which themes user cares about
- Remember which tokens user watches
- Learn when user typically takes breaks
- Store user's risk tolerance (conservative vs degen)

**2. Smart Notifications**
Enhance notification engine to:
- Only alert on themes user cares about
- Learn optimal timing (don't spam)
- Recognize when user is AFK and queue messages
- Send digest summaries instead of constant pings

**3. AI Memory System**
Create `src/ai/memory.js`:
- Remember past conversations
- Store key learnings ("user always takes profit at 3x")
- Build user profile over time
- Use memory in all AI responses

**4. Performance Tracking**
Track user's trading patterns:
- Which tokens they acted on
- Which alerts they clicked
- Success rate of tokens they traded
- Use this to improve future recommendations

### Success Criteria
- AI remembers conversations across sessions
- Notifications feel personalized, not spammy
- AI learns when to suggest "touch grass"
- User feels like AI knows their style

## Phase 4: Wallet Integration (Week 5)

### Goal
Connect crypto wallets for verification and eventually trading.

### Tasks

**1. Wallet Connection**
Integrate Phantom/Solflare wallet:
- "Connect Wallet" button in UI
- Verify wallet ownership via signature
- Check if wallet holds platform token (for access control)
- Store wallet address securely

**2. Subscription System**
Create `src/payments/subscriptions.js`:
- Check if user holds platform token
- Alternative: Integrate payment processor (Stripe, crypto payment)
- Track subscription status
- Gate premium features behind subscription

**3. Watchlist with Wallet**
Let users:
- Add tokens to watchlist
- Set price alerts (notify when 2x, 5x, etc)
- Track their actual holdings
- Show P&L for tokens they bought

### Success Criteria
- Users can connect Phantom wallet
- Platform verifies token holding
- Watchlist works with price alerts
- UI shows which tokens user actually owns

## Phase 5: Direct Trading (Week 6+)

### Goal
Allow users to trade directly from the platform (buy/sell tokens).

### Tasks

**1. Jupiter Integration**
Connect to Jupiter aggregator:
- Show real-time swap quotes
- Execute trades through Jupiter
- Handle slippage and transaction signing

**2. Trading UI**
Build trading interface:
- "Buy" button on token cards
- Enter amount, see quote, confirm
- Transaction status updates
- Transaction history

**3. Safety Features**
Add protections:
- Max slippage settings
- Rug check before allowing buy
- Warning for unverified tokens
- Transaction simulation (show result before executing)

**4. Portfolio Tracking**
Create portfolio dashboard:
- Show all holdings
- Current value vs cost basis
- Unrealized P&L
- Historical performance

### Success Criteria
- User can buy tokens directly from platform
- Transactions execute reliably
- Portfolio tracking works
- Safety warnings prevent rug pulls

## Technical Requirements

### APIs You'll Need
- Helius API (Solana RPC + enhanced data) - Already have key
- Solscan API (on-chain analysis)
- Jupiter API (trading)
- Dexscreener API (price data)

### AI Stack
- Ollama (local LLM) - Already working
- Consider upgrading to llama3.1:8b or qwen2.5:14b for better reasoning
- Vision model for image analysis (llava:7b) - Already have

### Security Considerations  
- Never store private keys
- Use wallet signatures for authentication
- Validate all user inputs
- Rate limit API calls
- Use parameterized SQL queries (prevent injection)

## Development Priorities

### Fix First (Blockers)
1. Complete market validation files (price, whale, liquidity)
2. Fix database schema
3. Add error handling

### Build Next (Core Features)
4. Solscan integration
5. Conversational Q&A  
6. User memory system

### Build Later (Advanced)
7. Wallet connection
8. Trading integration
9. Portfolio tracking

## Code Style Guidelines

**For the "Vibe Coder" User:**
- Add detailed comments explaining WHY, not just what
- Break complex concepts into simple analogies
- Use descriptive variable names (not `x`, `y`, `data`)
- Explain any technical jargon in comments
- Keep functions small and single-purpose

**Error Handling:**
- Wrap all external API calls in try-catch
- Log errors with context (what were you trying to do?)
- Provide fallbacks when services fail
- Never crash the app - degrade gracefully

**Testing:**
- Test with real data before considering it done
- Handle edge cases (what if API returns null?)
- Verify database changes work
- Test error scenarios

## Questions to Ask When Stuck

1. "Does this handle the case where the API fails?"
2. "Will this make sense to a non-technical user?"
3. "Is this the simplest way to solve this problem?"
4. "Have I commented enough for the Vibe Coder to understand?"

## Success Metrics

By end of development:
- User can ask any question about a token and get detailed analysis
- AI proactively catches opportunities (graduations, rugs, meta shifts)
- User feels like they have a smart trading partner
- Platform is reliable (doesn't crash, handles errors)
- Eventually: User can trade directly from platform

## Current Priority: START WITH PHASE 1

Focus on fixing the foundation first. Don't jump ahead to wallet integration or trading until the basic market analysis is rock-solid and bug-free.