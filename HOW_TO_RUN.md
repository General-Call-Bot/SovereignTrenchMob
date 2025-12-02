# 🚀 HOW TO RUN YOUR PUMP TREND ANALYZER

## ⚡ SUPER SIMPLE - JUST DOUBLE-CLICK!

---

## 🎯 TO START THE ANALYZER:

1. **Double-click:** `START_ANALYZER.bat`
2. **A terminal window will open** showing real-time token data
3. **Leave it running!** Don't close the window

**That's it!** The analyzer is now collecting data. 🎉

---

## 🛑 TO STOP THE ANALYZER:

**Option 1:** Just close the terminal window (press the X)

**Option 2:** Double-click `STOP_ANALYZER.bat` (cleaner shutdown)

**Option 3:** In the terminal window, press `Ctrl+C`

---

## 📺 WHAT YOU'LL SEE:

When running, the terminal will show:

### **Real-time Token Launches:**
```
11:07 PM | NEW: Robot Companion | Theme: AI | Creator: BXbJ... | Mint: 6KWv...
11:07 PM | NEW: Best Coin | Theme: OTHER | Creator: CRj5... | Mint: BqSh...
```

### **Graduations (rare!):**
```
11:07 PM | 🎓 GRADUATED: PepeMoon | Theme: PEPE | Time to Grad: 8 min
```

### **Dashboard (every 5 minutes):**
```
═══════════════════════════════════════════════════════════════
CURRENT META ANALYSIS - Last 60 Minutes (Updated: 11:07 PM)
Total Tokens Launched: 127

┌─────────┬──────────┬────────────┬───────────┬─────────────┐
│ Theme   │ Launches │ % of Total │ Graduated │ Grad Rate   │
├─────────┼──────────┼────────────┼───────────┼─────────────┤
│ PEPE    │ 45       │ 35.4%      │ 3         │ 6.7%        │
│ ELON    │ 32       │ 25.2%      │ 1         │ 3.1%        │
│ OTHER   │ 50       │ 39.4%      │ 2         │ 4.0%        │
└─────────┴──────────┴────────────┴───────────┴─────────────┘

🎯 BEST OPPORTUNITY: PEPE (Higher grad rate)
═══════════════════════════════════════════════════════════════
```

---

## ⚙️ SETTINGS

Your settings are in the `.env` file:
- **DISPLAY_ONLY_MODE=false** - Currently SAVING data to database ✅
- **NON_GRADUATED_RETENTION=30** - Keep failed tokens for 30 minutes
- **GRADUATED_RETENTION=2880** - Keep successful tokens for 48 hours

To change settings:
1. Right-click `.env` → Open with Notepad
2. Change values
3. Save
4. Restart the analyzer (stop and start again)

---

## 💡 TIPS

**Keep it running:**
- Minimize the terminal window (don't close it!)
- Let it run for hours/days to build trend data
- Database stays lean (auto-cleanup every 30 minutes)

**Run 24/7:**
- Just keep the terminal window open
- Restart your computer? Double-click START_ANALYZER.bat again
- Want it to start automatically on boot? Let me know!

**Check the data:**
- Dashboard shows up every 5 minutes automatically
- More data = better trend analysis
- Let it run overnight for best results!

---

## 🚨 TROUBLESHOOTING

**"npm is not recognized":**
- Node.js not installed or not in PATH
- Solution: Restart computer or reinstall Node.js

**"Cannot connect to database":**
- PostgreSQL not running
- Solution: Start PostgreSQL service first

**Window closes immediately:**
- Check if port 5432 is available (PostgreSQL)
- Check if .env file exists with correct credentials

**No tokens appearing:**
- Wait 30 seconds (data streams in real-time)
- Check internet connection
- PumpPortal WebSocket might be temporarily down

---

## 📊 WHAT'S HAPPENING BEHIND THE SCENES:

When you run START_ANALYZER.bat:
1. ✅ Connects to PostgreSQL database
2. ✅ Opens WebSocket to PumpPortal
3. ✅ Starts receiving token launches
4. ✅ Saves everything to database
5. ✅ Generates snapshots every 5 minutes
6. ✅ Auto-cleanup old tokens every 30 minutes
7. ✅ Shows dashboard every 5 minutes

**All automatic! Just double-click and watch!** 🎯

---

## 🔥 NEXT STEPS:

After running for a few hours:
- Come back and say: **"Show me what themes are performing best"**
- Ready for Phase 2? Say: **"Let's build the GoodDev Detector"**

---

**Built for Sovereign Prime - The Vibe Coder who doesn't stop! 🚀**
