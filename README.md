# Pump.fun Trend Analyzer

Real-time trend analysis system for Pump.fun token launches. Monitors new tokens, tracks graduations, categorizes themes, and identifies trading opportunities.

## What This Does (In Simple Terms)

This tool watches Pump.fun for new token launches and tracks which ones "graduate" (complete their bonding curve and move to bigger exchanges). It organizes tokens by theme (like PEPE, ELON, TRUMP, etc.) and shows you:

- **Which themes are trending** (lots of launches)
- **Which themes are succeeding** (high graduation rates)  
- **Which themes move fast** (quick time to graduation)
- **Best opportunities** (high success + low saturation)

Think of it as a "meta analyzer" that tells you what's working in the market right now.

## Features

✅ **Real-time monitoring** via REST API + WebSocket  
✅ **Theme categorization** using pattern matching  
✅ **Graduation tracking** with time-to-graduate metrics  
✅ **Automated cleanup** to keep database lean  
✅ **Periodic snapshots** for historical trend analysis  
✅ **Dashboard display** showing current opportunities  
✅ **Display-only mode** for data verification before saving

## Prerequisites

You need these installed on your computer:

- **Node.js** (version 18 or higher) - [Download here](https://nodejs.org/)
- **PostgreSQL** (you mentioned you already have this)

## Quick Start

### 1. Install Dependencies

Open a terminal in the project folder and run:

```bash
npm install
```

This downloads all the required packages (axios, ws, pg, etc.)

### 2. Set Up Your Database

Create a new PostgreSQL database called `pump_trends`:

```sql
CREATE DATABASE pump_trends;
```

### 3. Configure Environment Variables

Copy the example environment file and edit it:

```bash
# Copy the template
cp .env.example .env

# Edit .env with your database credentials
# Example:
# DATABASE_URL=postgresql://your_username:your_password@localhost:5432/pump_trends
```

### 4. Set Up Database Tables

Run the setup script:

```bash
npm run setup-db
```

This creates all the necessary tables and indexes.

### 5. Test in Display-Only Mode (Recommended First Step)

Before saving data to the database, verify accuracy:

```bash
# Edit .env and set:
DISPLAY_ONLY_MODE=true

# Then run:
npm start
```

**What happens:**
- Displays token launches in real-time
- Shows graduation events
- Does NOT save to database
- Allows you to manually verify against pump.fun website

**Stop the app:** Press `Ctrl+C`

### 6. Run in Full Mode

Once you've verified the data looks good:

```bash
# Edit .env and set:
DISPLAY_ONLY_MODE=false

# Then run:
npm start
```

**Now it will:**
- Display real-time events in terminal
- Save tokens to database
- Track graduations
- Generate snapshots every 5 minutes
- Display dashboard every 5 minutes
- Auto-cleanup old data every 30 minutes

## Understanding the Terminal Output

### New Token Launch
```
3:47:23 PM | NEW: ElonMuskAI | Theme: ELON | Creator: 9Hk...pump | Mint: 8X...pump
```

**What this means:**
- Time: When the token launched
- NEW: It's a new token (not a graduation)
- ElonMuskAI: Token name
- Theme: ELON - Automatically categorized based on name
- Creator: First 8 chars of wallet address
- Mint: First 8 chars of token address

### Graduation Event
```
3:47:26 PM | 🎓 GRADUATED: x402Moon | Theme: X402 | Time to Grad: 8 min | Mint: 2Q...pump
```

**What this means:**
- 🎓 GRADUATED: Token completed bonding curve
- Time to Grad: 8 min - How long from launch to graduation
- This is a HIGH VALUE event (only 1-2% of tokens graduate)

## Dashboard Explained

Every 5 minutes, you'll see a table like this:

```
CURRENT META ANALYSIS - Last 60 Minutes (Updated: 3:47 PM)
Total Tokens Launched: 1,000

┌─────────────┬──────────┬────────────┬─────────────┬──────────────┬──────────────┐
│ Theme       │ Launches │ % of Total │ Graduated   │ Grad Rate    │ Avg Time     │
├─────────────┼──────────┼────────────┼─────────────┼──────────────┼──────────────┤
│ x402        │ 156      │ 15.6% ⬇️   │ 24          │ 15.4% 🔥     │ 9 min        │
│ Elon        │ 287      │ 28.7% ⬆️   │ 12          │ 4.2%         │ 18 min       │
└─────────────┴──────────┴────────────┴─────────────┴──────────────┴──────────────┘

⬆️⬇️ = Trend change from previous snapshot
🔥 = High graduation rate (>10%)

🎯 BEST OPPORTUNITY: x402 (High grad rate: 15.4%, Fast: 9min)
⚠️ AVOID: Other (Low performance)
```

**Reading the Dashboard:**

- **Launches:** How many tokens of this theme launched in last 60 min
- **% of Total:** What percentage of all launches (⬆️⬇️ shows if increasing/decreasing)
- **Graduated:** How many successfully completed bonding curve
- **Grad Rate:** What % graduated (🔥 if above 10% - very good!)
- **Avg Time:** Average minutes from launch to graduation

**Best Opportunity:**
- Looks for: High graduation rate + Fast time + Lower saturation
- This is what you want to trade or launch

## Project Structure

```
pump-trend-analyzer/
├── src/
│   ├── index.js              # Main entry point - starts everything
│   ├── config.js             # Configuration from .env
│   ├── api/
│   │   ├── pumpfunPoller.js  # Polls REST API for new tokens
│   │   └── pumpportalWs.js   # WebSocket for graduations
│   ├── database/
│   │   ├── connection.js     # Database connection pool
│   │   ├── schema.js         # Creates tables
│   │   └── queries.js        # All database operations
│   ├── analysis/
│   │   ├── themeDetector.js  # Pattern matching for themes
│   │   ├── snapshotGenerator.js # Periodic snapshots
│   │   └── dashboardDisplay.js  # Terminal dashboard
│   ├── jobs/
│   │   ├── cleanup.js        # Auto-cleanup old data
│   │   └── scheduler.js      # Cron job management
│   └── utils/
│       ├── logger.js         # Terminal output formatting
│       └── formatters.js     # Data formatting helpers
├── package.json
├── .env                      # Your configuration (not in git)
└── README.md
```

## Configuration Options

Edit `.env` to customize behavior:

```bash
# How often to check API for new tokens (milliseconds)
API_POLL_INTERVAL=15000        # 15 seconds (default)

# How often to create snapshots (milliseconds)
SNAPSHOT_INTERVAL=300000       # 5 minutes (default)

# How often to run cleanup (milliseconds)
CLEANUP_INTERVAL=1800000       # 30 minutes (default)

# How long to keep non-graduated tokens (minutes)
NON_GRADUATED_RETENTION=30     # 30 minutes (default)

# How long to keep graduated tokens (minutes)
GRADUATED_RETENTION=2880       # 48 hours (default)

# Display only mode (true/false)
DISPLAY_ONLY_MODE=false        # Set to true for testing
```

## Theme Categories

The system automatically categorizes tokens into these themes:

- **PEPE** - pepe, pepecoin, peep
- **ELON** - elon, musk, tesla, spacex
- **TRUMP** - trump, maga, donald
- **X402** - x402, 402
- **HALLOWEEN** - halloween, spooky, ghost, pumpkin
- **SOLANA** - solana, sol
- **AI** - ai, artificial, gpt, bot
- **DOG** - dog, doge, shib, inu
- **CAT** - cat, kitty, meow
- **FROG** - frog, toad
- **MOON** - moon, rocket
- **OTHER** - Anything that doesn't match above

## Troubleshooting

### "Cannot connect to database"
- Check PostgreSQL is running
- Verify DATABASE_URL in .env has correct username/password
- Make sure database `pump_trends` exists

### "API request timed out"
- This is normal occasionally - the app will retry automatically
- Check your internet connection

### "WebSocket disconnected"
- The app will automatically reconnect (up to 5 attempts)
- If it keeps failing, check the PumpPortal status

### No tokens appearing
- Wait 15-30 seconds (API polling interval)
- Check pump.fun website to see if tokens are launching
- Verify API endpoint is working: https://api.pumpfunapi.org/pumpfun/new/tokens

### Dashboard shows "No data available"
- Wait at least 5 minutes for data to accumulate
- Make sure tokens are being saved (check DISPLAY_ONLY_MODE=false)

## Database Maintenance

The system automatically:
- Deletes non-graduated tokens after 30 minutes
- Deletes graduated tokens after 48 hours
- Keeps theme snapshots forever (tiny records)

**Target disk usage:** 10-20 MB even after weeks of running

**To manually check database size:**
```sql
SELECT pg_size_pretty(pg_database_size('pump_trends'));
```

## Commands Reference

```bash
npm start              # Run the application
npm run test-display   # Run in display-only mode
npm run setup-db       # Create database tables
npm run dashboard      # Show dashboard once (without starting full app)
```

## How Data Flows

1. **API Poller** checks for new tokens every 15 seconds
2. **Theme Detector** categorizes each token
3. **Logger** displays in terminal
4. **Database** saves the token (unless display-only mode)
5. **WebSocket** listens for graduation events
6. **Database** updates token when it graduates
7. **Snapshot Generator** creates theme analysis every 5 minutes
8. **Dashboard** displays current meta every 5 minutes
9. **Cleanup Job** removes old tokens every 30 minutes

## What's Next (Phase 2)

After Phase 1 is working:
- Import your 48k historical graduated tokens CSV
- Add post-graduation tracking (price, volume, liquidity)
- Build trading automation (buy from top-performing creators)
- Add AI-powered theme detection (Claude API)
- Set up Discord/Telegram alerts

## For the "Vibe Coder"

Each file is heavily commented to explain what's happening. Key concepts:

- **REST API** = Like checking your mailbox repeatedly
- **WebSocket** = Like a phone call that stays open
- **Database Pool** = A waiting room of connections ready to be used
- **Cron Jobs** = Tasks that run on a schedule
- **Async/Await** = Wait for something to finish before continuing
- **Query Parameters ($1, $2)** = Safe way to put values in SQL queries

## Support

Built by AI for Sovereign Prime - the Vibe Coder 🚀

For issues or questions, check the code comments or adjust configuration in `.env`

---

**Ready to run?**

1. `npm install`
2. Set up PostgreSQL database
3. Copy `.env.example` to `.env` and configure
4. `npm run setup-db`
5. `npm start` (or `npm run test-display` to test first)

Happy trading! 📈
