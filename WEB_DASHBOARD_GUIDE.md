# 🌐 WEB DASHBOARD - Live AI Training Interface

## **What We Just Built:**

A **real-time web dashboard** where you can:
- 👀 **Watch tokens launch live** (like a feed)
- 🤖 **See AI's theme predictions** with confidence scores
- 👍👎 **Give instant feedback** (correct/incorrect)
- ✏️ **Manually correct themes** with text input
- 📊 **Track AI accuracy** and theme distribution
- 🎓 **See graduations** in real-time

---

## **How to Start:**

### **1. Install Express (if not already installed)**
```bash
npm install express
```

### **2. Update Database Schema**
The system needs a new table for storing training feedback:
```bash
npm run setup-db
```

This adds the `training_feedback` table automatically.

### **3. Start the System**
```bash
npm start
```

This starts:
- ✅ Token monitoring (WebSocket)
- ✅ AI theme detection
- ✅ Terminal dashboard (every 5 min)
- ✅ **WEB DASHBOARD (http://localhost:3000)** ← NEW!

### **4. Open the Dashboard**
Open your browser and go to:
```
http://localhost:3000
```

---

## **How to Use the Dashboard:**

### **The Interface:**

**Top Bar:**
- 🟢 Connection status (live WebSocket)
- Total tokens processed
- AI accuracy percentage

**Left Sidebar:**
- Theme distribution (top themes being discovered)
- Recent corrections you've made

**Main Feed:**
- Live stream of tokens launching
- Each token shows:
  - Name, symbol, description
  - AI's predicted theme
  - Confidence score (color-coded)
  - Creator address, launch time

---

## **Training the AI:**

### **Option 1: Thumbs Up (Correct)**
Click 👍 when AI got it right
- Stores positive feedback
- Improves accuracy tracking
- No other action needed

### **Option 2: Thumbs Down (Wrong)**
Click 👎 when AI got it wrong
- Opens text input automatically
- Type the correct theme
- Click "Submit Correction"

### **Option 3: Manual Edit**
Click ✏️ "Edit Theme" anytime
- Opens text input
- Type correct theme name
- Click "Submit Correction"

---

## **What Happens When You Correct:**

1. **Saves to database** - Your correction is stored
2. **Updates display** - Theme badge changes to corrected version
3. **Appears in sidebar** - Shows in "Recent Corrections"
4. **Tracks accuracy** - Updates AI accuracy percentage
5. **Future learning** (Phase 3) - Will feed back into AI prompts

---

## **The Tech Behind It:**

### **Backend (Node.js/Express):**
- `/api/stats` - Get theme distribution & accuracy
- `/api/feedback` - Submit training feedback
- WebSocket server - Broadcasts tokens in real-time

### **Frontend (Vanilla JS):**
- WebSocket client - Receives live token data
- Dynamic UI updates - No page refresh needed
- Training interface - Thumbs up/down + text input

### **Database:**
New `training_feedback` table stores:
- Token mint address
- Token name
- AI's theme prediction
- Whether it was correct
- Your corrected theme (if wrong)
- Timestamp

---

## **Files Created:**

```
src/
  web/
    webServer.js              ← Express server + WebSocket
    public/
      index.html              ← Dashboard HTML
      styles.css              ← Dark cyber theme CSS
      app.js                  ← Frontend JavaScript
  
  database/
    trainingQueries.js        ← Training feedback queries
    schema.js                 ← Updated with feedback table
```

---

## **Next Steps (Phase 3 - Coming Soon):**

### **Intelligent Learning Loop:**
- AI reads your corrections from database
- Adds them to its context/prompt
- Creates "learned patterns" system
- Improves categorization over time

### **Advanced Features:**
- Pattern analysis (what AI struggles with)
- Bulk corrections (fix multiple at once)
- Export training data
- Import/export learned rules
- A/B testing different prompts

---

## **Troubleshooting:**

### **Port 3000 Already in Use:**
Edit `src/web/webServer.js` line 98:
```javascript
export function startWebServer(port = 3000) {
```
Change `3000` to another port like `3001`

### **Can't Connect to WebSocket:**
- Check browser console (F12)
- Make sure main system is running
- Check firewall isn't blocking

### **No Tokens Appearing:**
- Check terminal - are tokens showing there?
- Refresh the page
- Check browser console for errors

### **Feedback Not Saving:**
- Check database is running
- Run `npm run setup-db` again
- Check browser console

---

## **Current Status:**

✅ **Phase 1 Complete:** Intelligent AI theme detection
✅ **Phase 2 Complete:** Web dashboard with training interface
⏳ **Phase 3 Next:** AI learning from your corrections

---

## **Try It Now:**

1. `npm install express`
2. `npm run setup-db`
3. `npm start`
4. Open http://localhost:3000
5. Watch tokens launch
6. Start training the AI! 🚀

---

**The AI will get smarter as you train it!** Every correction you make helps it learn patterns and improve accuracy over time.
