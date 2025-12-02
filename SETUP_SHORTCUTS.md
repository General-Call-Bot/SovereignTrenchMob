# Desktop Shortcuts Setup

## Creating Shortcuts for Easy Access

### Windows Desktop Shortcuts:

1. **Start Trencher Shortcut:**
   - Right-click on desktop > New > Shortcut
   - Location: `C:\Users\YourUsername\projects\pump-trend-analyzer\start-trencher.bat`
   - Name it: "Start Pump Trencher"
   - Optional: Change icon to something recognizable
   - Right-click shortcut > Properties > Run: Minimized (if you don't want to see the console)

2. **Stop Trencher Shortcut:**
   - Right-click on desktop > New > Shortcut
   - Location: `C:\Users\YourUsername\projects\pump-trend-analyzer\stop-trencher.bat`
   - Name it: "Stop Pump Trencher"

3. **Restart Trencher Shortcut:**
   - Right-click on desktop > New > Shortcut
   - Location: `C:\Users\YourUsername\projects\pump-trend-analyzer\restart-trencher.bat`
   - Name it: "Restart Pump Trencher"

### Quick Access to Dashboard:

Create a browser bookmark:
- URL: `http://localhost:3000`
- Name: "Pump Trencher Dashboard"

### Startup on Windows Boot (Optional):

To automatically start the companion when Windows starts:

1. Press `Win + R`
2. Type: `shell:startup`
3. Create shortcut to `start-trencher.bat` in this folder

The companion will now start automatically when you log in to Windows.
