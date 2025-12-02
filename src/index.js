import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from 'dotenv';

// Load environment configuration first
config();

// Import all intelligence systems
import { initializeDatabase } from './database/connection.js';
import { pumpWebSocket } from './websocket/pumpWebSocket.js';
import metaTrendTracker from './analysis/metaTrendTracker.js';
import { batchDetector } from './analysis/batchDetector.js';
import tokenTracker from './analysis/tokenTracker.js';
import alertAggregator from './analysis/alertAggregator.js';
import { positionMonitor } from './execution/positionMonitor.js';
import { tradeRecommender } from './companion/tradeRecommender.js';
import { portfolioManager } from './execution/portfolioManager.js';
import { commandInterface } from './companion/commandInterface.js';
import dashboardAPI from './api/dashboardAPI.js';
import authAPI from './api/authAPI.js';
import { dashboardWebSocket } from './api/dashboardWebSocket.js';
import { requireAuth, optionalAuth } from './auth/authMiddleware.js';
import { startAnalysisLoop, stopAnalysisLoop } from './jobs/analysisLoop.js';
import { initLearningReporter } from './learning/learningReporter.js';
import { creatorTracker } from './learning/creatorTracker.js';
import { logInfo, logSuccess, logWarning, logError } from './utils/logger.js';

// Mode system imports
import { modeManager } from './modes/modeManager.js';
import { scanningMode } from './modes/scanningMode.js';
import { warMode } from './modes/warMode.js';

// Trade stream for real-time position monitoring
import tradeStreamSocket from './websocket/tradeStreamSocket.js';

// Runtime configuration (Phase 6)
import { runtimeConfig } from './config/runtimeConfig.js';

// Trending scanner for catching already-running tokens
import { trendingScanner } from './analysis/trendingScanner.js';

// Runner detector for catching tokens that pump after initial scan
import { runnerDetector } from './analysis/runnerDetector.js';

// Autonomous paper trading system
import { autonomousTrader } from './trading/autonomousTrader.js';
import { paperExecutor } from './trading/paperExecutor.js';
import { trailingStopManager } from './trading/trailingStopManager.js';
import appConfig from './config.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Global reference for cleanup
let learningSystem = null;
let healthCheckInterval = null;

/**
 * PUMP TREND ANALYZER - AGENTIC TRADING COMPANION
 * 
 * This system continuously monitors pump.fun for token launches,
 * detects meta trends automatically, filters opportunities intelligently,
 * makes proactive trade recommendations, monitors active positions,
 * and learns from outcomes to improve over time.
 * 
 * Initialization sequence is critical - systems must start in dependency order
 */

async function startCompanion() {
  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║                                                            ║');
  console.log('║       🎯 PUMP TREND ANALYZER - AGENTIC COMPANION 🎯       ║');
  console.log('║                                                            ║');
  console.log('╚════════════════════════════════════════════════════════════╝\n');
  
  // PHASE 1: Infrastructure
  logInfo('═══ PHASE 1: Infrastructure Initialization ═══\n');
  
  try {
    // Initialize database connection
    logInfo('[1/3] Connecting to database...');
    await initializeDatabase();
    logSuccess('✓ Database connected\n');

    // Load runtime configuration from database
    logInfo('[1.5/3] Loading runtime configuration...');
    await runtimeConfig.load();
    await alertAggregator.loadDismissedTokens();
    logSuccess('✓ Runtime configuration loaded\n');

    // Create Express app and HTTP server
    logInfo('[2/3] Creating HTTP server...');
    const app = express();
    const server = http.createServer(app);
    
    app.use(cors({
      origin: true,
      credentials: true
    }));
    app.use(express.json());
    app.use(cookieParser());

    // Auth routes (public)
    app.use('/api/auth', authAPI);

    // API routes (protected)
    app.use('/api/dashboard', requireAuth, dashboardAPI);

    // Serve login page (public - no auth required)
    const webPath = path.join(__dirname, 'web/public');
    app.get('/login.html', (req, res) => {
      res.sendFile(path.join(webPath, 'login.html'));
    });

    // Auth check for protected pages (HTML files except login)
    app.use((req, res, next) => {
      // Skip for non-HTML requests (JS, CSS, images, etc.)
      if (!req.path.endsWith('.html') && req.path !== '/') {
        return next();
      }
      // Skip if already on login page
      if (req.path === '/login.html') {
        return next();
      }
      // Check authentication for HTML pages
      const token = req.cookies?.session_token ||
                    req.headers.authorization?.replace('Bearer ', '');
      if (!token) {
        return res.redirect('/login.html');
      }
      // Validate session
      import('./auth/authMiddleware.js').then(auth => {
        auth.validateSession(token).then(result => {
          if (!result.valid) {
            return res.redirect('/login.html');
          }
          req.user = result.user;
          next();
        }).catch(() => res.redirect('/login.html'));
      }).catch(() => res.redirect('/login.html'));
    });

    // Serve static web files (alerts feed, training dashboard, etc)
    app.use(express.static(webPath));

    // Serve static dashboard if built
    const dashboardPath = path.join(__dirname, '../dashboard/build');
    app.use(express.static(dashboardPath));
    
    logSuccess('✓ HTTP server created\n');
    
    // Initialize WebSocket server for dashboard
    logInfo('[3/3] Initializing dashboard WebSocket...');
    dashboardWebSocket.initialize(server);
    logSuccess('✓ Dashboard WebSocket ready\n');
    
    // Start server
    const PORT = process.env.PORT || 3000;
    server.listen(PORT, () => {
      logSuccess(`✓ Server listening on port ${PORT}\n`);
    });
    
  } catch (error) {
    logError('✗ Infrastructure initialization failed:', error);
    process.exit(1);
  }
  
  // PHASE 2: Intelligence Systems
  logInfo('═══ PHASE 2: Intelligence Systems Initialization ═══\n');
  
  try {
    // Initialize meta trend tracker
    logInfo('[1/7] Initializing meta trend tracker...');
    metaTrendTracker.start();
    logSuccess('✓ Meta trend tracker operational (with cleanup)\n');

    // Initialize batch detector
    logInfo('[2/7] Initializing pattern detection...');
    batchDetector.startBatchDetection();
    logSuccess('✓ Pattern detection running (3-minute cycles)\n');

    // Initialize token tracker and analysis loop
    logInfo('[3/7] Initializing on-chain analysis...');
    // Token tracker is ready on import
    startAnalysisLoop();
    logSuccess('✓ On-chain analysis running (10-second cycles)\n');

    // Initialize alert aggregator
    logInfo('[4/7] Initializing smart alert aggregator...');
    alertAggregator.start();
    // Phase 5: Register alert aggregator with WebSocket for sending existing alerts to new clients
    dashboardWebSocket.setAlertAggregator(alertAggregator);
    logSuccess('✓ Smart alert system ready (web-based feed with composite scoring)\n');

    // Initialize runner detector (catches tokens that pump after initial scan)
    logInfo('[4.5/7] Initializing runner detector...');
    runnerDetector.start();
    logSuccess('✓ Runner detector active (catching late-stage momentum)\n');

    // Initialize trade recommender
    logInfo('[5/7] Initializing trade recommender...');
    // Trade recommender is ready on import
    logSuccess('✓ Trade recommender ready\n');

    // Initialize position monitor
    logInfo('[6/7] Initializing position monitor...');
    // Position monitor is ready on import
    logSuccess('✓ Position monitoring ready\n');

    // Initialize portfolio manager
    logInfo('[7/7] Initializing portfolio manager...');
    // Portfolio manager is ready on import
    logSuccess('✓ Portfolio management operational\n');

    // Initialize learning system (outcome tracking & weight optimization)
    logInfo('[8/10] Initializing learning system...');
    learningSystem = initLearningReporter();
    logSuccess('✓ Learning system operational (tracking outcomes, optimizing weights)\n');

    // Start creator reputation tracking
    logInfo('[8.5/10] Starting creator reputation tracker...');
    await creatorTracker.start();
    logSuccess('✓ Creator tracker operational (tracking dev wallets)\n');

    // Initialize paper executor (load trade history)
    logInfo('[8.6/10] Initializing paper executor...');
    await paperExecutor.init();
    logSuccess('✓ Paper executor ready (trade history loaded)\n');

    // Initialize mode system (Scanning Mode vs War Mode)
    logInfo('[9/11] Initializing mode system...');
    // Mode system modules are ready on import as singletons
    // - modeManager: Central mode controller (starts in SCANNING mode)
    // - scanningMode: Aggressive token filtering (max 15 tokens, 60s life check, 5min expire)
    // - warMode: Position focus mode (100% focus on active trade)
    logSuccess('✓ Mode system operational (SCANNING mode active)\n');

    // Connect trade stream for War Mode real-time monitoring
    logInfo('[10/11] Connecting trade stream for War Mode...');
    tradeStreamSocket.connect();
    logSuccess('✓ Trade stream connected (real-time position monitoring ready)\n');

    // Start health monitoring (every 5 minutes)
    logInfo('[11/11] Starting health monitor...');
    healthCheckInterval = setInterval(() => {
      const modeStats = modeManager.getStats();
      const scanStats = scanningMode.getStats();
      const tradeStreamStatus = tradeStreamSocket.getStatus();

      const stats = {
        mode: modeStats.currentMode,
        scanTracking: scanStats.currentlyTracking,
        tradeStream: tradeStreamStatus.isConnected ? 'connected' : 'DISCONNECTED',
        tradeStreamSubs: tradeStreamStatus.subscribedTokens,
        activeAlerts: alertAggregator.activeAlerts.size,
        notifiedAlerts: alertAggregator.notifiedAlerts.size,
        alertHistory: alertAggregator.alertHistory.length,
        activeTrends: metaTrendTracker.activeTrends.size,
        trendHistory: metaTrendTracker.trendHistory.length,
        viabilityQueue: tokenTracker.viabilityQueue?.size || 0,
        lightMonitoring: tokenTracker.lightMonitoring?.size || 0,
        activeMonitoring: tokenTracker.activeMonitoring?.size || 0,
        memoryMB: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        uptimeMin: Math.round(process.uptime() / 60)
      };

      logInfo(`📊 HEALTH: mode=${stats.mode}, tradeStream=${stats.tradeStream}(${stats.tradeStreamSubs} subs), scan=${stats.scanTracking}/${scanStats.maxTokens}, alerts=${stats.activeAlerts}, trends=${stats.activeTrends}, mem=${stats.memoryMB}MB, uptime=${stats.uptimeMin}min`);

      // Warn if any collection is getting too large
      if (stats.notifiedAlerts > 500) {
        logWarning(`⚠️ notifiedAlerts growing large (${stats.notifiedAlerts}) - check cleanup`);
      }
      if (stats.trendHistory > 100) {
        logWarning(`⚠️ trendHistory growing large (${stats.trendHistory}) - check cleanup`);
      }
      if (stats.memoryMB > 500) {
        logWarning(`⚠️ High memory usage (${stats.memoryMB}MB) - consider restart`);
      }

      // AUTO-CLEANUP: Prune stale data every health check to prevent bloat
      try {
        // Clear old notified alerts (keep last 200)
        if (alertAggregator.notifiedAlerts && alertAggregator.notifiedAlerts.size > 200) {
          const entries = Array.from(alertAggregator.notifiedAlerts.entries());
          const toDelete = entries.slice(0, entries.length - 200);
          toDelete.forEach(([key]) => alertAggregator.notifiedAlerts.delete(key));
          logInfo(`🧹 Pruned ${toDelete.length} old notified alerts`);
        }

        // Clear old alert history (keep last 100)
        if (alertAggregator.alertHistory && alertAggregator.alertHistory.length > 100) {
          const removed = alertAggregator.alertHistory.length - 100;
          alertAggregator.alertHistory = alertAggregator.alertHistory.slice(-100);
          logInfo(`🧹 Pruned ${removed} old alert history entries`);
        }

        // Clear old trend history (keep last 50)
        if (metaTrendTracker.trendHistory && metaTrendTracker.trendHistory.length > 50) {
          const removed = metaTrendTracker.trendHistory.length - 50;
          metaTrendTracker.trendHistory = metaTrendTracker.trendHistory.slice(-50);
          logInfo(`🧹 Pruned ${removed} old trend history entries`);
        }
      } catch (cleanupError) {
        logWarning(`Cleanup error: ${cleanupError.message}`);
      }
    }, 5 * 60 * 1000); // Every 5 minutes
    logSuccess('✓ Health monitor started (5-minute intervals)\n');

  } catch (error) {
    logError('✗ Intelligence initialization failed:', error);
    process.exit(1);
  }
  
  // PHASE 3: Market Connection
  logInfo('═══ PHASE 3: Market Connection ═══\n');
  
  try {
    logInfo('[1/2] Connecting to pump.fun WebSocket...');
    await pumpWebSocket.connect();
    logSuccess('✓ Connected to pump.fun - receiving live token launches');

    logInfo('[2/2] Starting trending token scanner...');
    trendingScanner.start();
    logSuccess('✓ Trending scanner active - catching already-running tokens\n');

  } catch (error) {
    logError('✗ Market connection failed:', error);
    logWarning('⚠ Companion will continue but will not receive live data\n');
  }

  // PHASE 3.5: Autonomous Paper Trading
  logInfo('═══ PHASE 3.5: Autonomous Paper Trading ═══\n');

  try {
    // Auto-start if enabled (defaults to enabled)
    if (appConfig.autonomous?.enabled !== false) {
      logInfo('[1/2] Starting autonomous paper trader...');
      await autonomousTrader.start();
      logSuccess(`✓ Autonomous paper trader RUNNING (mode: ${appConfig.autonomous?.mode || 'paper'})\n`);

      logInfo('[2/2] Starting trailing stop manager...');
      trailingStopManager.start();
      logSuccess('✓ Trailing stop manager operational\n');
    } else {
      logWarning('⚠ Autonomous trading disabled via AUTONOMOUS_ENABLED=false\n');
    }
  } catch (error) {
    logError('✗ Autonomous trader failed to start:', error);
    logWarning('⚠ Autonomous trading unavailable\n');
  }

  // PHASE 4: Interactive Interface
  logInfo('═══ PHASE 4: Interactive Interface ═══\n');
  
  try {
    logInfo('[1/1] Starting command interface...');
    
    // Start interactive interface after brief delay to let systems stabilize
    setTimeout(() => {
      commandInterface.start();
      logSuccess('✓ Interactive commands ready\n');
    }, 2000);
    
  } catch (error) {
    logError('✗ Interface initialization failed:', error);
    logWarning('⚠ Command interface unavailable but companion is operational\n');
  }
  
  // Startup complete
  console.log('\n╔════════════════════════════════════════════════════════════╗');
  console.log('║                                                            ║');
  console.log('║              ✅ COMPANION FULLY OPERATIONAL ✅              ║');
  console.log('║                                                            ║');
  console.log('╚════════════════════════════════════════════════════════════╝\n');
  
  logSuccess('The agentic companion is now:');
  logInfo(`  • SCANNING MODE: Max ${scanningMode.MAX_TOKENS} tokens, ${scanningMode.LIFE_CHECK_MS/1000}s life check, ${scanningMode.MAX_TRACK_MS/60000}min expire`);
  logInfo('  • Monitoring pump.fun for new token launches');
  logInfo('  • Detecting meta trends every 3 minutes');
  logInfo('  • Filtering tokens through progressive stages');
  logInfo('  • Scoring opportunities across multiple signals');
  logInfo('  • Making proactive trade recommendations');
  logInfo('  • Ready for WAR MODE: 100% focus on your active position');
  logInfo('  • Learning from outcomes to improve over time\n');
  
  logSuccess(`Dashboard available at: http://localhost:${process.env.PORT || 3000}`);
  logInfo('Type commands in the terminal to interact with the companion\n');
  logInfo('Press Ctrl+C to shut down gracefully\n');
}

// Handle graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n\n╔════════════════════════════════════════════════════════════╗');
  console.log('║                                                            ║');
  console.log('║                 🛑 SHUTTING DOWN COMPANION 🛑               ║');
  console.log('║                                                            ║');
  console.log('╚════════════════════════════════════════════════════════════╝\n');
  
  logInfo('Closing market connection...');
  if (pumpWebSocket) {
    pumpWebSocket.disconnect();
  }

  logInfo('Stopping trending scanner...');
  if (trendingScanner) {
    trendingScanner.stop();
  }

  logInfo('Stopping autonomous trader...');
  if (autonomousTrader) {
    autonomousTrader.stop();
  }

  logInfo('Stopping trailing stop manager...');
  if (trailingStopManager) {
    trailingStopManager.stop();
  }

  logInfo('Stopping position monitoring...');
  if (positionMonitor) {
    positionMonitor.stopMonitoring();
  }
  
  logInfo('Stopping pattern detection...');
  if (batchDetector) {
    batchDetector.stopBatchDetection();
  }

  logInfo('Stopping analysis loop...');
  stopAnalysisLoop();

  logInfo('Stopping alert aggregator...');
  if (alertAggregator) {
    alertAggregator.stop();
  }

  logInfo('Stopping runner detector...');
  if (runnerDetector) {
    runnerDetector.stop();
  }

  logInfo('Stopping meta trend tracker...');
  if (metaTrendTracker) {
    metaTrendTracker.stop();
  }

  logInfo('Disconnecting trade stream...');
  if (tradeStreamSocket) {
    tradeStreamSocket.disconnect();
  }

  logInfo('Stopping learning system...');
  if (learningSystem && learningSystem.stopReporting) {
    learningSystem.stopReporting();
  }

  logInfo('Stopping creator tracker...');
  if (creatorTracker) {
    creatorTracker.stop();
  }

  logInfo('Stopping health monitor...');
  if (healthCheckInterval) {
    clearInterval(healthCheckInterval);
  }

  logInfo('Closing database connections...');
  // Database cleanup if needed

  logSuccess('\n✓ Companion shutdown complete\n');
  process.exit(0);
});

// Start the companion
startCompanion().catch(error => {
  logError('Fatal startup error:', error);
  process.exit(1);
});
