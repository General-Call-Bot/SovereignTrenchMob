# Pump Trend Analyzer - Operational Guide

## Quick Start

### First Time Setup:

1. **Install Dependencies:**
```bash
   npm install
```

2. **Configure Environment:**
   - Copy `.env.example` to `.env`
   - Fill in your API keys (Helius, Solscan, etc.)
   - Configure notification services if desired

3. **Setup Database:**
```bash
   npm run migrate
```

4. **Start Ollama (for AI classification):**
   - Ensure Ollama is running locally
   - Model `phi3:mini` should be available

### Daily Operation:

**Starting the Companion:**
- Double-click `start-trencher.bat`
- Or run: `npm start`
- Dashboard opens at: `http://localhost:3000`

**Stopping the Companion:**
- Double-click `stop-trencher.bat`
- Or press `Ctrl+C` in the terminal

**Restarting:**
- Double-click `restart-trencher.bat`

## What the Companion Does Automatically

Once running, the companion operates autonomously:

### Pattern Detection (Every 3 Minutes):
- Analyzes recent token launches
- Identifies semantic clusters
- Creates/updates meta trends
- Broadcasts updates to dashboard

### Token Filtering (Continuous):
- Viability check at 30 seconds after launch
- Momentum assessment at 2 minutes
- Active monitoring for high-potential tokens
- Automatic progression through stages

### Opportunity Scoring (Real-Time):
- Combines momentum, meta status, position timing, buyer quality
- Scores from 0-100 with letter grades
- Detects capital rotations
- Identifies smart money accumulation

### Trade Recommendations (Automatic):
- Generates recommendations for 85+ scores
- Includes confidence level, position sizing, stops, targets
- Provides detailed reasoning and risk assessment
- Sends multi-channel notifications

### Position Monitoring (Active Positions):
- Updates every 10 seconds
- Tracks real-time P&L
- Monitors momentum changes
- Alerts on stops, targets, momentum fades

### Adaptive Learning (Continuous):
- Records all trade outcomes
- Analyzes signal performance
- Adjusts thresholds based on results
- Reports insights every 30 minutes

## Interactive Commands

While the companion runs, you can interact via terminal:

- `status` - System overview
- `hot` - Active meta trends
- `opportunities` - Best current tokens
- `meta [name]` - Details about a meta
- `performance` - Trading statistics
- `position` - Active positions
- `learning` - What the system learned
- `help` - All available commands

## Monitoring the Companion

### Dashboard (Browser):
- Real-time updates via WebSocket
- Meta trends with status indicators
- Opportunities sorted by score
- Active positions with P&L
- Recommendations with confidence

### Terminal Output:
- Pattern detection cycles
- Token filtering progress
- Opportunity alerts
- Position updates
- System status messages

### Notifications:
- Desktop alerts for critical events
- Telegram messages (if configured)
- Discord webhooks (if configured)

## Troubleshooting

### Companion Won't Start:
- Check Node.js is installed: `node --version`
- Verify .env file exists and is configured
- Check Ollama is running: `curl http://localhost:11434`
- Review error messages in terminal

### No Token Data:
- Verify internet connection
- Check pump.fun WebSocket status
- Ensure Helius API key is valid
- Check API rate limits

### AI Classification Failing:
- Ensure Ollama is running
- Verify model is downloaded: `ollama list`
- Check Ollama logs for errors
- Try restarting Ollama service

### Dashboard Not Loading:
- Check server is running on correct port
- Verify no other service using port 3000
- Check browser console for errors
- Try different browser

## Performance Tips

### Optimize for Speed:
- Use `phi3:mini` model for faster classification
- Reduce `POSITION_UPDATE_FREQUENCY` if CPU usage high
- Limit `MAX_POSITIONS` to reduce monitoring load

### Optimize for Accuracy:
- Use `llama2` model for better classification
- Lower `META_DETECTION_THRESHOLD` for more patterns
- Increase `OPPORTUNITY_THRESHOLD` for higher quality

### Optimize for Notifications:
- Adjust `OPPORTUNITY_THRESHOLD` to control alert frequency
- Configure only needed notification channels
- Use notification rate limiting settings

## System Requirements

- **OS:** Windows 10/11
- **Node.js:** v18 or higher
- **RAM:** 4GB minimum, 8GB recommended
- **Storage:** 2GB for dependencies and logs
- **Network:** Stable internet for WebSocket
- **Ollama:** Running locally for AI classification

## Support and Documentation

- Main Documentation: `DIRECTOR_MANUAL.md`
- Configuration Reference: `.env.example`
- Shortcuts Setup: `SETUP_SHORTCUTS.md`
- API Documentation: `API_REFERENCE.md`

## Safety Reminders

⚠️ **This companion makes recommendations, not trades**
- You always make final trading decisions
- Verify recommendations before acting
- Start with small position sizes
- Use stop losses consistently
- Never risk more than you can afford to lose

✅ **The companion is a tool to assist, not a guarantee of profit**
- Past performance doesn't predict future results
- Meme coins are highly speculative and volatile
- Do your own research before trading
- The system learns and improves over time
