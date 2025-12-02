# ⚡ QUICK START - 5 MINUTE SETUP

## 🎯 YOU ARE HERE: Project is fully built, just needs configuration

---

## 📋 COPY-PASTE CHECKLIST

### 1️⃣ Install Packages (30 seconds)
```bash
cd C:\Users\zenit\projects\pump-trend-analyzer
npm install
```

### 2️⃣ Create Database (10 seconds)
Open PostgreSQL and run:
```sql
CREATE DATABASE pump_trends;
```

### 3️⃣ Create Config File (1 minute)
```bash
copy .env.example .env
notepad .env
```

Replace these lines with YOUR info:
```
DATABASE_URL=postgresql://YOUR_USERNAME:YOUR_PASSWORD@localhost:5432/pump_trends
```

Save and close.

### 4️⃣ Setup Tables (10 seconds)
```bash
npm run setup-db
```

### 5️⃣ TEST IT (Verify data accuracy first!)
```bash
# Edit .env first: Set DISPLAY_ONLY_MODE=true
npm start
```

Watch terminal for 2-3 minutes. Verify data matches pump.fun website.
Press Ctrl+C to stop.

### 6️⃣ GO LIVE
```bash
# Edit .env: Set DISPLAY_ONLY_MODE=false
npm start
```

**DONE! 🎉**

---

## 🚨 IF SOMETHING BREAKS

**Database won't connect:**
- Check PostgreSQL is running
- Verify username/password in .env
- Make sure database "pump_trends" exists

**No tokens showing:**
- Wait 30 seconds (API polls every 15 sec)
- Check pump.fun website to confirm tokens are launching
- Restart with: Ctrl+C then `npm start`

---

## 📊 WHAT SUCCESS LOOKS LIKE

You'll see this in your terminal:
```
3:47 PM | NEW: PepeMoon | Theme: PEPE | Creator: 9Hk...
3:48 PM | NEW: ElonDoge | Theme: ELON | Creator: 7Qw...
3:50 PM | 🎓 GRADUATED: PepeMoon | Time: 3 min
```

Every 5 minutes you'll see the dashboard with theme analysis.

---

## 🔥 ONCE IT'S RUNNING

Let it collect data for a few hours, then come back and say:

**"Show me what themes are performing best right now"**

or

**"Let's build Phase 2 - the GoodDev Detector"**

---

**Total setup time: ~5 minutes**
**Then just let it run and collect data! 📈**
