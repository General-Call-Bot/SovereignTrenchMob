# 🐛 CRITICAL BUGS TO FIX

**Date:** October 30, 2025  
**Priority:** HIGH  
**Status:** Documented, needs fixing

---

## **BUG #1: Viral Alert Notification Disappears** 🚨

### **Symptoms:**
- User gets notification: "Token X up +490%!"
- User clicks notification to view token
- Token is gone from feed (graduated or rugged)
- User misses opportunity to trade

### **Example:**
User screenshot shows they got alerted about a token that was up 490%, but by the time they clicked, it had graduated and was no longer in the feed. They missed the runner.

### **Root Cause:**
Notification system references token by name/symbol, but doesn't store:
- Token mint address (permanent ID)
- Direct link to view on blockchain explorer
- Cached token data snapshot

When token graduates or rugs, it disappears from live feed but notification still points to it.

### **Files Involved:**
- `src/analysis/notificationEngine.js` - Line ~75 (sendViralTokenAlert function)
- `src/web/webServer.js` - Line ~200+ (broadcastNotification function)
- `src/web/public/*.js` - Frontend notification click handler

### **Fix Required:**
```javascript
// In notificationEngine.js - sendViralTokenAlert()
function sendViralTokenAlert(tokenData) {
  const alert = {
    type: 'viral',
    timestamp: Date.now(),
    token: {
      name: tokenData.name,
      mint: tokenData.mint,  // ← ADD THIS (permanent ID)
      symbol: tokenData.symbol,
      marketHeat: tokenData.marketHeat,
      priceUSD: tokenData.priceUSD,
      priceChangePercent: tokenData.priceChangePercent,
      // Add direct links
      solscanUrl: `https://solscan.io/token/${tokenData.mint}`,
      pumpFunUrl: `https://pump.fun/${tokenData.mint}`,
      dexScreenerUrl: `https://dexscreener.com/solana/${tokenData.mint}`
    },
    message: `🚀 VIRAL: ${tokenData.name} - Heat: ${tokenData.marketHeat}, Price: +${tokenData.priceChangePercent.toFixed(1)}%`
  };
  
  broadcastNotification(alert);
}
```

### **Alternative Fix:**
Create "notification history" that stores last 100 notifications with full token data, so clicking old notification retrieves cached data instead of querying live feed.

---

## **BUG #2: AI Feedback Chat Broken** 🚨

### **Symptoms:**
- User clicks "Chat with AI" button on token card
- Types message asking AI for help classifying token
- AI starts to respond
- Suddenly: "❌ Error: fetch failed"
- Conversation ends abruptly

### **Example from Screenshot:**
```
User: "I need your help with 'Justice for Eric Tarp'! I classified this as 
**UNCATEGORIZED** but I'm only 0% confident. **I encountered an error and 
need help classifying this token.** Can you teach me what the correct theme 
should be and why?"

AI: "this would be categorized as a justice for type trend...when you see a 
coin named justice for followed by someone or something then its a JUSTICE FOR: theme"

[Then immediately:]
❌ Error: fetch failed
```

### **Root Cause (Suspected):**
1. Frontend trying to POST to API endpoint that doesn't exist
2. Or: Ollama API call timing out
3. Or: Missing CORS headers
4. Or: Express route not properly configured

### **Files Involved:**
- `src/web/webServer.js` - Check all `app.post()` routes for chat/feedback
- `src/web/public/*.js` - Check all `fetch()` calls to backend
- Browser console - Check Network tab for exact failing request

### **Fix Required:**

**Step 1: Verify endpoint exists**
```javascript
// In src/web/webServer.js
app.post('/api/chat', async (req, res) => {
  try {
    const { message, tokenData } = req.body;
    
    // Call Ollama for AI response
    const response = await fetch(`${config.ollama.url}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.ollama.model,
        prompt: `User needs help classifying token "${tokenData.name}". They said: "${message}". Provide helpful guidance.`,
        stream: false
      })
    });
    
    if (!response.ok) {
      throw new Error(`Ollama API error: ${response.status}`);
    }
    
    const data = await response.json();
    res.json({ reply: data.response });
    
  } catch (error) {
    console.error('Chat error:', error);
    res.status(500).json({ error: error.message });
  }
});
```

**Step 2: Check frontend fetch call**
```javascript
// In public/*.js - find the chat fetch
async function sendChatMessage(message, tokenData) {
  try {
    const response = await fetch('/api/chat', {  // ← Verify this path
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message, tokenData })
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    
    const data = await response.json();
    return data.reply;
    
  } catch (error) {
    console.error('Chat failed:', error);
    throw error;  // Let UI handle it
  }
}
```

### **Testing:**
```powershell
# Test the endpoint directly
curl -X POST http://localhost:3000/api/chat `
  -H "Content-Type: application/json" `
  -d '{"message":"test","tokenData":{"name":"TestToken"}}'

# Should return JSON with AI response
```

---

## **BUG #3: Classification Accuracy (Design Issue)**

### **Symptoms:**
Out of 385 tokens processed:
- 35% UNCATEGORIZED (AI gave up)
- 16% Wrong CLANKER tags (ignoring rules)
- 13% PARSE_ERROR (can't format JSON)
- Only 50-65% overall accuracy

### **Root Cause:**
phi3:mini model (3.8GB) is too small/weak to:
- Follow complex temporal reasoning instructions
- Respect CLANKER classification rules consistently
- Format JSON reliably (13% parse failures)
- Handle edge cases (35% uncategorized)

### **This is NOT a bug - it's a design limitation**

### **Fix:**
Don't fix the AI - bypass it with keyword rules!
Build hybrid system (see HANDOFF_TO_NEXT_AGENT.md section on "Hybrid Keyword + AI System")

---

## **BUG #4: GPU Overheating**

### **Symptoms:**
- GPU usage: 96% constantly
- Temperature: 67°C (getting warm)
- Processing: ~9 tokens/minute
- System: Feels sluggish after 30+ minutes

### **Root Cause:**
Every single token (100%) goes through:
1. Ollama phi3:mini for theme detection
2. Ollama llava:7b for vision analysis (if has image)

That's 2 AI models running on EVERY token, even obvious ones like "Pepe Cat" (clearly PEPE + CATS).

### **Fix:**
Implement keyword rules to handle 90% of tokens WITHOUT touching GPU.
Only send ambiguous tokens to AI.

Expected result:
- GPU usage: 96% → 10-15%
- Processing speed: 9/min → 50+/min
- Temperature: Normal operating range

---

## **PRIORITY ORDER:**

1. **Fix Bug #1** (viral alerts) - 15 minutes - User missing trades
2. **Fix Bug #2** (chat system) - 30 minutes - User can't train AI
3. **Build hybrid system** (Bug #3 & #4) - 2-3 hours - Core architecture improvement

---

## **TESTING CHECKLIST:**

### **Bug #1 Fix:**
- [ ] Notification includes mint address
- [ ] Clicking notification opens Solscan link
- [ ] Notification persists even after token graduates
- [ ] Direct links to Pump.fun and DexScreener work

### **Bug #2 Fix:**
- [ ] Chat button responds
- [ ] AI replies without "fetch failed"
- [ ] User can have multi-turn conversation
- [ ] Feedback saves to database

### **Bug #3 & #4 Fix:**
- [ ] GPU usage drops to <20%
- [ ] Classification accuracy >90%
- [ ] UNCATEGORIZED rate <5%
- [ ] PARSE_ERROR rate <1%
- [ ] Processing speed >50 tokens/min

---

**These bugs are WELL-DOCUMENTED and READY TO FIX.**  
**Handoff complete! Next agent: GO GET 'EM! 🚀**