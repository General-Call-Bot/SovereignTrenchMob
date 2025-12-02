/**
 * Autonomous Trader - Main Orchestrator
 *
 * Ties together all autonomous trading components:
 * - Listens for high-score alerts from alertAggregator
 * - Uses decisionEngine to analyze entry/exit opportunities
 * - Routes trades through executionRouter (paper/live/shadow)
 * - Announces all decisions through proactiveCompanion
 * - Monitors positions for exit signals
 *
 * This is the "brain" that makes autonomous trading work
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import { decisionEngine } from './decisionEngine.js';
import { executionRouter } from './executionRouter.js';
import { paperExecutor } from './paperExecutor.js';
import { positionPriceFeed } from './positionPriceFeed.js';
import alertAggregator from '../analysis/alertAggregator.js';
import { marketContext } from '../ai/marketContext.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import config from '../config.js';

// Mode system imports for WAR mode integration
import { modeManager } from '../modes/modeManager.js';
import { scanningMode } from '../modes/scanningMode.js';
import { warMode } from '../modes/warMode.js';
import tradeStreamSocket from '../websocket/tradeStreamSocket.js';

// CRITICAL: Momentum validator to prevent buying during dumps
import { momentumValidator } from './momentumValidator.js';

// Discord notifier for paper trade activity (buys, sells, blocks)
import { paperTradeNotifier } from '../notifications/paperTradeNotifier.js';

// Live position tracking
import { userPositionTracker } from '../learning/userPositionTracker.js';

/**
 * Mode-aware position getter - returns position from correct source based on trading mode
 */
function getModeAwarePosition(mintAddress) {
  const mode = executionRouter.getMode();
  if (mode === 'live') {
    return userPositionTracker.getPosition(mintAddress);
  } else if (mode === 'shadow') {
    // Check paper first, then live
    return paperExecutor.getPosition(mintAddress) || userPositionTracker.getPosition(mintAddress);
  }
  return paperExecutor.getPosition(mintAddress);
}

/**
 * Mode-aware positions getter - returns all positions from correct source
 */
function getModeAwarePositions() {
  const mode = executionRouter.getMode();
  if (mode === 'live') {
    const livePositions = userPositionTracker.getActivePositions();
    const positionsMap = new Map();
    for (const pos of livePositions) {
      positionsMap.set(pos.mintAddress, pos);
    }
    return positionsMap;
  } else if (mode === 'shadow') {
    const combined = new Map(paperExecutor.getPositions());
    const livePositions = userPositionTracker.getActivePositions();
    for (const pos of livePositions) {
      combined.set(pos.mintAddress, pos);
    }
    return combined;
  }
  return paperExecutor.getPositions();
}

/**
 * Mode-aware position price update
 */
function updateModeAwarePositionPrice(mintAddress, priceUSD, extraData = {}) {
  const mode = executionRouter.getMode();
  if (mode === 'live') {
    // For live mode, update via userPositionTracker
    return userPositionTracker.updatePositionPrice?.(mintAddress, priceUSD, extraData);
  } else if (mode === 'shadow') {
    // Update both
    paperExecutor.updatePositionPrice(mintAddress, priceUSD, extraData);
    userPositionTracker.updatePositionPrice?.(mintAddress, priceUSD, extraData);
    return paperExecutor.getPosition(mintAddress);
  }
  paperExecutor.updatePositionPrice(mintAddress, priceUSD, extraData);
  return paperExecutor.getPosition(mintAddress);
}

class AutonomousTrader {
  constructor() {
    this.isRunning = false;

    // Component references
    this.decisionEngine = decisionEngine;
    this.executionRouter = executionRouter;

    // Monitoring intervals
    this.positionCheckInterval = null;
    this.priceUpdateInterval = null;

    // Position monitoring settings (BACKUP only - event-driven from WarMode is primary)
    this.positionCheckFrequencyMs = 2000;   // 2 second backup (WarMode events are instant)
    this.priceUpdateFrequencyMs = 3000;     // 3 second backup (WebSocket prices are instant)

    // Decision log for debugging/learning
    this.decisionLog = [];

    // Track tokens we've already considered (prevent duplicate evaluations)
    this.evaluatedTokens = new Set();
    this.evaluationWindow = 300000; // 5 minutes - re-evaluate after this

    // Cleanup old evaluations periodically
    setInterval(() => {
      this.evaluatedTokens.clear();
    }, this.evaluationWindow);

    // Configure Discord webhook for paper trade alerts
    const discordWebhook = process.env.DISCORD_PAPER_TRADES_WEBHOOK || process.env.ELITE_DISCORD_WEBHOOK;
    if (discordWebhook) {
      paperTradeNotifier.setWebhook(discordWebhook);
    }

    logInfo('Autonomous Trader initialized');
  }

  /**
   * Start autonomous trading
   */
  async start() {
    if (this.isRunning) {
      logWarning('Autonomous Trader is already running');
      return;
    }

    // === VALVE SWITCH: STARTUP RECOVERY ===
    // Check if we have an existing position from before restart
    // If so, activate War Mode instead of starting normal scanning
    const existingPositions = getModeAwarePositions();
    if (existingPositions.size > 0) {
      const [mintAddress, position] = existingPositions.entries().next().value;
      logInfo(`🔄 Found existing position: ${position.tokenName} - activating War Mode`);

      this.isRunning = true;

      // Activate War Mode for this position
      await warMode.activate(mintAddress, position, position.entryPrice, position.amountSOL);

      // Block scanning - we're in a position
      scanningMode.blockForWarMode();

      // Register event listeners for this position
      this.registerAlertListener();
      this.registerWarModeEventListeners();

      logSuccess(`Startup recovery complete - War Mode active for ${position.tokenName}`);
      return { success: true, mode: 'recovery', position: position.tokenName };
    }

    this.isRunning = true;
    const mode = this.executionRouter.getMode();

    logSuccess(`Autonomous Trader STARTED in ${mode.toUpperCase()} mode`);

    // Register for high-score alerts
    this.registerAlertListener();

    // Register War Mode event listeners
    this.registerWarModeEventListeners();

    // RE-ENABLED: Position monitoring loop - CRITICAL for live trading stop-losses
    // War Mode handles paper positions, but live positions need this backup
    this.positionCheckInterval = setInterval(
      () => this.monitorPositions(),
      this.positionCheckFrequencyMs
    );

    // Start price update loop (for position price tracking)
    this.priceUpdateInterval = setInterval(
      () => this.updatePositionPrices(),
      this.priceUpdateFrequencyMs
    );

    // Broadcast start event
    this.broadcastStatus('started');

    // Announce start
    this.broadcastAnnouncement(
      `Autonomous trading STARTED in ${mode.toUpperCase()} mode`,
      'trade',
      { action: 'start', mode }
    );

    return { success: true, mode };
  }

  /**
   * Stop autonomous trading
   */
  stop() {
    if (!this.isRunning) {
      logWarning('Autonomous Trader is not running');
      return;
    }

    this.isRunning = false;

    // Clear intervals
    if (this.positionCheckInterval) {
      clearInterval(this.positionCheckInterval);
      this.positionCheckInterval = null;
    }

    if (this.priceUpdateInterval) {
      clearInterval(this.priceUpdateInterval);
      this.priceUpdateInterval = null;
    }

    logSuccess('Autonomous Trader STOPPED');

    // Broadcast stop event
    this.broadcastStatus('stopped');

    // Announce stop
    this.broadcastAnnouncement(
      'Autonomous trading STOPPED',
      'trade',
      { action: 'stop' }
    );

    return { success: true };
  }

  /**
   * Register listener for high-score alerts
   */
  registerAlertListener() {
    // The alertAggregator will call this callback when a high-score alert is generated
    if (alertAggregator.onHighScoreAlert) {
      alertAggregator.onHighScoreAlert((alertCard) => {
        this.onAlertReceived(alertCard);
      });
      logInfo('Registered for high-score alert callbacks');
    } else {
      // Fallback: Poll alerts periodically if callback not available
      logWarning('onHighScoreAlert not available, using polling mode');
      this.startAlertPolling();
    }
  }

  /**
   * Register War Mode event listeners for exit signals
   * Called both on normal startup and recovery with existing position
   */
  registerWarModeEventListeners() {
    // Listen for emergency exit events (instant response to rug signals)
    warMode.on('emergencyExit', async (event) => {
      console.log(`\n🚨 ═══════════════════════════════════════`);
      console.log(`🚨 EMERGENCY EXIT SIGNAL: ${event.tokenName}`);
      console.log(`🚨 Trigger: ${event.trigger}`);
      console.log(`🚨 Reason: ${event.reason}`);
      console.log(`🚨 P&L: ${event.pnlPercent.toFixed(1)}%`);
      console.log(`🚨 ═══════════════════════════════════════\n`);

      await this.executeEmergencySell(event.mintAddress, event.trigger, event.reason);
    });

    // Listen for take profit events
    warMode.on('takeProfit', async (event) => {
      console.log(`\n💰 ═══════════════════════════════════════`);
      console.log(`💰 TAKE PROFIT SIGNAL: ${event.tokenName}`);
      console.log(`💰 Trigger: ${event.trigger}`);
      console.log(`💰 P&L: ${event.pnlPercent.toFixed(1)}%`);
      console.log(`💰 ═══════════════════════════════════════\n`);

      await this.executeTakeProfit(event.mintAddress, event.trigger);
    });

    // Listen for trailing stop hit events
    warMode.on('trailingStopHit', async (event) => {
      console.log(`\n📉 ═══════════════════════════════════════`);
      console.log(`📉 TRAILING STOP HIT: ${event.tokenName}`);
      console.log(`📉 Trail Price: ${event.trailPrice?.toFixed(10) || 'N/A'}`);
      console.log(`📉 Current: ${event.currentPrice?.toFixed(10) || 'N/A'}`);
      console.log(`📉 P&L: ${event.pnlPercent?.toFixed(1) || 0}%`);
      console.log(`📉 Hit #${event.hitCount || 1}`);
      console.log(`📉 ═══════════════════════════════════════\n`);

      await this.executeTakeProfit(event.mintAddress, 'trailing_stop');
    });

    logInfo('Registered for War Mode event-driven exit signals (including trailing stop)');
  }

  /**
   * Fallback polling mode if callback not available
   */
  startAlertPolling() {
    setInterval(() => {
      if (!this.isRunning) return;

      const alerts = alertAggregator.getAllAlerts();
      for (const alert of alerts) {
        if (alert.compositeScore >= this.decisionEngine.config.minScoreToConsider) {
          // Only evaluate if we haven't recently
          if (!this.evaluatedTokens.has(alert.mintAddress)) {
            this.onAlertReceived(alert);
          }
        }
      }
    }, 3000); // Check every 3 seconds
  }

  /**
   * Handle incoming high-score alert
   * @param {Object} alertCard - Alert card from alertAggregator
   */
  async onAlertReceived(alertCard) {
    if (!this.isRunning) return;

    // Skip if below consideration threshold
    if (alertCard.compositeScore < this.decisionEngine.config.minScoreToConsider) {
      return;
    }

    // Skip if already evaluated recently
    if (this.evaluatedTokens.has(alertCard.mintAddress)) {
      return;
    }

    // Mark as evaluated
    this.evaluatedTokens.add(alertCard.mintAddress);

    try {
      // Build market context
      const context = await marketContext.buildContext();

      // Get portfolio state
      const portfolio = this.executionRouter.getPortfolio();

      // Analyze entry opportunity
      const decision = await this.decisionEngine.analyzeEntry(alertCard, context, portfolio);

      // Log decision
      this.logDecision('ENTRY', alertCard, decision);

      if (decision.action === 'BUY') {
        // ═══════════════════════════════════════════════════════════════════
        // CRITICAL: REAL-TIME MOMENTUM VALIDATION
        // This check fetches FRESH price data and blocks buys during dumps
        // Added after discovering bot was buying during active rugs
        // ═══════════════════════════════════════════════════════════════════
        const momentumCheck = await momentumValidator.validateBeforeBuy(
          alertCard.mintAddress, 
          alertCard
        );

        if (!momentumCheck.valid) {
          // BLOCKED: Momentum indicates dump/rug in progress
          logWarning(`🚫 BUY BLOCKED by momentum validator: ${alertCard.tokenName}`);
          logWarning(`   Reason: ${momentumCheck.reason}`);
          
          // Log this as a blocked decision for learning
          this.logDecision('BLOCKED_MOMENTUM', alertCard, {
            action: 'BLOCKED',
            confidence: 0,
            reasoning: `Momentum validator blocked: ${momentumCheck.reason}`,
            params: { trigger: 'momentum_validation_failed', momentum: momentumCheck.momentum }
          });

          // Broadcast the block to dashboard
          this.broadcastAnnouncement(
            `🚫 BUY BLOCKED: ${alertCard.tokenName}\n` +
            `Reason: ${momentumCheck.reason}\n` +
            `Trend: ${momentumCheck.momentum?.trend || 'unknown'}`,
            'warning',
            {
              action: 'BLOCKED',
              mintAddress: alertCard.mintAddress,
              tokenName: alertCard.tokenName,
              score: alertCard.compositeScore,
              blockReason: momentumCheck.reason,
              momentum: momentumCheck.momentum
            }
          );

          // Discord alert for blocked trade
          try {
            await paperTradeNotifier.alertBlocked(alertCard, momentumCheck.reason, momentumCheck.momentum);
          } catch (discordError) {
            logWarning(`Discord blocked alert failed: ${discordError.message}`);
          }

          return; // DO NOT PROCEED WITH BUY
        }

        logSuccess(`✅ Momentum validated for ${alertCard.tokenName} - proceeding with buy`);
        // ═══════════════════════════════════════════════════════════════════
        
        // Announce decision
        this.broadcastAnnouncement(
          `AUTO BUY: ${alertCard.tokenName} (Score: ${alertCard.compositeScore})\n` +
          `Size: ${decision.params.size.toFixed(3)} SOL | Confidence: ${decision.confidence}%\n` +
          `Reason: ${decision.reasoning}`,
          'trade',
          {
            action: 'BUY',
            mintAddress: alertCard.mintAddress,
            tokenName: alertCard.tokenName,
            score: alertCard.compositeScore,
            confidence: decision.confidence,
            size: decision.params.size,
            reasoning: decision.reasoning
          }
        );

        // Execute the buy
        const result = await this.executionRouter.executeBuy(decision, alertCard);

        if (result.success) {
          logSuccess(`Autonomous BUY executed: ${alertCard.tokenName}`);

          // ═══════════════════════════════════════════════════════════════════
          // DISCORD ALERT - Only sent for VALIDATED, EXECUTED buys
          // This means: passed score check, passed momentum check, buy succeeded
          // ═══════════════════════════════════════════════════════════════════
          try {
            await paperTradeNotifier.alertBuy(alertCard, decision, momentumCheck);
          } catch (discordError) {
            logWarning(`Discord alert failed: ${discordError.message}`);
          }
          // ═══════════════════════════════════════════════════════════════════

          // Activate WAR mode for focused position monitoring
          try {
            const position = getModeAwarePosition(alertCard.mintAddress);
            if (position) {
              // Enter WAR mode - FIXED: use correct method name
              await modeManager.enterWarMode(position);
              scanningMode.blockForWarMode(); // VALVE SWITCH: Complete block, not just pause

              // Subscribe to trade stream for real-time updates WITH CALLBACK
              tradeStreamSocket.subscribeToToken(
                alertCard.mintAddress,
                (tradeData) => this.handleRealtimeTrade(tradeData),
                alertCard.tokenName
              );

              // Activate war mode tracking with position context
              // warMode.activate(mintAddress, tokenData, entryPrice, amount)
              await warMode.activate(
                alertCard.mintAddress,
                { tokenName: alertCard.tokenName, tokenSymbol: alertCard.symbol || position.tokenSymbol },
                position.entryPrice,
                position.amountSOL
              );

              logInfo(`WAR MODE activated for paper position: ${alertCard.tokenName}`);

              // Broadcast position entered for UI
              this.broadcastPositionEntered(position, alertCard);
            }
          } catch (modeError) {
            logWarning(`Could not activate WAR mode: ${modeError.message}`);
          }
        } else {
          logError(`Autonomous BUY failed: ${result.error}`);
        }

      } else {
        // Log skip (for learning/debugging)
        logInfo(`Skipped ${alertCard.tokenName}: ${decision.reasoning}`);
      }

    } catch (error) {
      logError(`Error processing alert ${alertCard.tokenName}: ${error.message}`);
    }
  }

  /**
   * Monitor positions for exit signals
   * NOTE: War Mode handles event-driven exits, this is a backup polling check
   */
  async monitorPositions() {
    if (!this.isRunning) return;

    try {
      const positions = this.executionRouter.getPositions();
      if (positions.size === 0) return;

      const context = await marketContext.buildContext();

      for (const [mintAddress, position] of positions) {
        // SKIP: If War Mode is actively monitoring this position, let it handle exits
        // War Mode uses event-driven (faster) exit detection
        if (warMode.active && warMode.position?.mintAddress === mintAddress) {
          // Only fall back to polling if War Mode hasn't triggered exit yet
          if (!warMode.exitTriggered) {
            continue; // Let War Mode handle it
          }
        }
        
        // Analyze exit opportunity
        const decision = await this.decisionEngine.analyzeExit(position, context);

        // Log decision
        this.logDecision('EXIT', position, decision);

        if (decision.action === 'SELL' || decision.action === 'PARTIAL_SELL') {
          const pnlText = position.pnlPercent >= 0
            ? `+${position.pnlPercent.toFixed(1)}%`
            : `${position.pnlPercent.toFixed(1)}%`;

          // Announce decision
          this.broadcastAnnouncement(
            `AUTO SELL: ${position.tokenName} at ${pnlText}\n` +
            `Trigger: ${decision.params.trigger}\n` +
            `Reason: ${decision.reasoning}`,
            decision.params.trigger === 'stop_loss' || decision.params.trigger === 'rug_pattern' ? 'warning' : 'trade',
            {
              action: decision.action,
              mintAddress,
              tokenName: position.tokenName,
              pnlPercent: position.pnlPercent,
              trigger: decision.params.trigger,
              reasoning: decision.reasoning
            }
          );

          // Execute the sell
          const result = await this.executionRouter.executeSell(decision, position);

          if (result.success) {
            const sign = result.paper?.pnlPercent >= 0 ? '+' : '';
            logSuccess(`Autonomous SELL executed: ${position.tokenName} (${sign}${result.paper?.pnlPercent?.toFixed(1) || 0}%)`);

            // Discord alert for sell
            try {
              const pnlPercent = result.paper?.pnlPercent || position.pnlPercent || 0;
              const pnlSOL = result.paper?.pnlSOL || position.pnlSOL || 0;
              await paperTradeNotifier.alertSell(position, decision.params.trigger, pnlPercent, pnlSOL);
            } catch (discordError) {
              logWarning(`Discord sell alert failed: ${discordError.message}`);
            }

            // Check if this was a full exit (position closed)
            const isFullExit = result.paper?.isFullExit || decision.params.percent >= 99;

            // Record outcome for adaptive learning (on full exits)
            if (isFullExit) {
              const finalPnl = result.paper?.pnlPercent || position.pnlPercent || 0;
              this.decisionEngine.recordOutcome(mintAddress, finalPnl);
            }

            if (isFullExit) {
              // Deactivate WAR mode and resume scanning
              try {
                tradeStreamSocket.unsubscribeFromToken(mintAddress);
                warMode.deactivate();
                scanningMode.unblockFromWarMode(); // VALVE SWITCH: Proper unblock
                await modeManager.exitWarMode({ pnlPercent: result.paper?.pnlPercent });

                logInfo(`WAR MODE deactivated - position closed: ${position.tokenName}`);

                // Broadcast position closed for UI
                this.broadcastPositionClosed(position, result.paper);
              } catch (modeError) {
                logWarning(`Could not deactivate WAR mode: ${modeError.message}`);
              }
            }
          } else {
            logError(`Autonomous SELL failed: ${result.error}`);
          }
        }
      }

    } catch (error) {
      logError(`Error in position monitoring: ${error.message}`);
    }
  }

  /**
   * Update position prices from market data
   * This keeps paper positions in sync with real prices
   * Uses positionPriceFeed as primary source (handles alert expiry gracefully)
   * CRITICAL: Calculates priceSOL from priceUSD when not provided
   */
  async updatePositionPrices() {
    if (!this.isRunning) return;

    const positions = this.executionRouter.getPositions();
    if (positions.size === 0) return;

    // Get current SOL price for USD→SOL conversion
    // This is critical - alerts only have priceUSD, not priceSOL
    const solPriceUSD = config.solPriceUSD || 200;

    for (const [mintAddress, position] of positions) {
      // Use positionPriceFeed as primary source - it handles all fallback strategies
      const priceData = positionPriceFeed.getPrice(mintAddress);

      if (!priceData) {
        // Not tracked in price feed - fall back to alert lookup
        let alert = alertAggregator.getAlert(mintAddress);
        if (!alert) {
          const allAlerts = alertAggregator.getAllAlerts();
          alert = allAlerts.find(a => a.mintAddress === mintAddress);
        }

        if (alert && (alert.priceUSD || alert.currentPrice)) {
          const newPriceUSD = alert.priceUSD || alert.currentPrice;
          // CRITICAL FIX: Calculate priceSOL from priceUSD
          const newPriceSOL = alert.priceSOL || (newPriceUSD / solPriceUSD);

          if (newPriceUSD !== position.currentPrice) {
            const extraData = {
              velocity: alert.txVelocity || alert.velocity || position.velocity || 0,
              holders: alert.holderCount || alert.holders || position.holders || 0
            };
            updateModeAwarePositionPrice(mintAddress, newPriceUSD, extraData);
            const updatedPosition = getModeAwarePosition(mintAddress);
            if (updatedPosition) {
              this.broadcastPositionUpdate(updatedPosition, 'alert_fallback');
            }
          }
        } else if (Math.random() < 0.1) {
          logWarning(`No price data for ${position.tokenName} - position not in price feed`);
        }
        continue;
      }

      // Log if using stale/expired price data
      if (priceData.expired && Math.random() < 0.05) {
        logWarning(`${position.tokenName} using expired price data (${Math.round(priceData.staleMs / 1000)}s old)`);
      }

      // Update position if price changed
      if (priceData.price && priceData.price !== position.currentPrice) {
        // CRITICAL FIX: Calculate priceSOL if not provided
        let priceSOL = priceData.priceSOL;
        if (!priceSOL && priceData.price) {
          priceSOL = priceData.price / solPriceUSD;
        }

        // Get velocity and holder data from alert
        let alert = alertAggregator.getAlert(mintAddress);
        if (!alert) {
          const allAlerts = alertAggregator.getAllAlerts();
          alert = allAlerts.find(a => a.mintAddress === mintAddress);
        }

        const extraData = {
          velocity: alert?.txVelocity || alert?.velocity || position.velocity || 0,
          holders: alert?.holderCount || alert?.holders || position.holders || 0
        };

        updateModeAwarePositionPrice(mintAddress, priceData.price, extraData);

        // Get updated position
        const updatedPosition = getModeAwarePosition(mintAddress);

        // Broadcast position update for UI and proactiveCompanion
        if (updatedPosition) {
          this.broadcastPositionUpdate(updatedPosition, priceData.source);
        }
      }
    }
  }

  /**
   * Broadcast position update to dashboard and AI systems
   * Maps position fields to frontend-expected names
   */
  broadcastPositionUpdate(position, priceSource = 'unknown') {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('position_update', {
        action: 'updated',
        position: {
          // Core identifiers
          mintAddress: position.mintAddress,
          tokenName: position.tokenName,
          tokenSymbol: position.tokenSymbol,

          // Prices
          entryPrice: position.entryPrice,
          entryPriceSOL: position.entryPriceSOL,
          currentPrice: position.currentPrice,
          currentPriceSOL: position.currentPriceSOL,
          highPrice: position.highPrice,
          highPriceSOL: position.highPriceSOL,

          // P&L - include both original and frontend-expected names
          pnlPercent: position.pnlPercent,
          pnlSOL: position.pnlSOL,
          pnlUSD: (position.pnlSOL || 0) * (config?.solPriceUSD || 200),
          unrealizedPnLSOL: position.pnlSOL,
          realizedPnLSOL: position.realizedPnLSOL || 0,

          // High/Drawdown - map to names frontend expects
          highPnl: position.highPnlPercent || 0,
          highPnlPercent: position.highPnlPercent || 0,
          drawdownPercent: Math.abs(position.drawdownFromHigh || 0),
          drawdownFromHigh: position.drawdownFromHigh || 0,

          // Health metrics - map to names frontend expects
          currentVelocity: position.velocity || 0,
          velocity: position.velocity || 0,
          currentHolders: position.holders || 0,
          holders: position.holders || 0,

          // Timing
          entryTime: position.entryTime,
          holdTimeMs: Date.now() - (position.entryTime || Date.now()),

          // Trading state
          consecutiveSells: position.consecutiveSells || 0,
          takeProfitHits: position.takeProfitHits || [],
          amountSOL: position.amountSOL,
          tokensHeld: position.tokensHeld,
          tokenAmount: position.tokensHeld,  // Alias for frontend

          // Meta
          compositeScore: position.compositeScore,
          metaTrend: position.metaTrend,

          // Source
          source: 'paper',
          type: 'paper'
        },
        priceSource,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Broadcast position entered event
   * Maps position fields to frontend-expected names
   */
  broadcastPositionEntered(position, alertCard) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('position_update', {
        action: 'entered',
        position: {
          // Core identifiers
          mintAddress: position.mintAddress,
          tokenName: position.tokenName,
          tokenSymbol: position.tokenSymbol,

          // Prices
          entryPrice: position.entryPrice,
          entryPriceSOL: position.entryPriceSOL,
          currentPrice: position.currentPrice || position.entryPrice,
          currentPriceSOL: position.currentPriceSOL || position.entryPriceSOL,
          highPrice: position.highPrice || position.entryPrice,

          // P&L - starts at 0
          pnlPercent: 0,
          pnlSOL: 0,
          unrealizedPnLSOL: 0,

          // High/Drawdown - starts at 0
          highPnl: 0,
          highPnlPercent: 0,
          drawdownPercent: 0,
          drawdownFromHigh: 0,

          // Health metrics from alert card
          currentVelocity: alertCard.txVelocity || alertCard.velocity || 0,
          velocity: alertCard.txVelocity || alertCard.velocity || 0,
          currentHolders: alertCard.holderCount || alertCard.holders || 0,
          holders: alertCard.holderCount || alertCard.holders || 0,

          // Timing
          entryTime: position.entryTime || Date.now(),
          holdTimeMs: 0,

          // Position size
          amountSOL: position.amountSOL,
          tokensHeld: position.tokensHeld,

          // Meta
          compositeScore: alertCard.compositeScore,
          metaTrend: alertCard.metaTrend,

          // Source
          source: 'paper',
          type: 'paper'
        },
        timestamp: Date.now()
      });
    }
  }

  /**
   * Broadcast position closed event
   * Maps position fields to frontend-expected names
   */
  broadcastPositionClosed(position, result) {
    if (dashboardWebSocket) {
      const finalPnlPercent = result?.pnlPercent || position.pnlPercent || 0;
      const finalPnlSOL = result?.pnlSOL || position.pnlSOL || 0;

      dashboardWebSocket.broadcast('position_update', {
        action: 'exited',
        position: {
          // Core identifiers
          mintAddress: position.mintAddress,
          tokenName: position.tokenName,
          tokenSymbol: position.tokenSymbol,

          // Final P&L
          pnlPercent: finalPnlPercent,
          pnlSOL: finalPnlSOL,
          realizedPnLSOL: finalPnlSOL,

          // High achieved during trade
          highPnl: position.highPnlPercent || 0,
          highPnlPercent: position.highPnlPercent || 0,

          // Timing
          entryTime: position.entryTime,
          holdTimeMs: Date.now() - (position.entryTime || Date.now()),

          // Source
          source: 'paper',
          type: 'paper'
        },
        timestamp: Date.now()
      });
    }
  }

  /**
   * Log decision for debugging and learning
   */
  logDecision(type, data, decision) {
    const logEntry = {
      type,
      timestamp: Date.now(),
      token: data.tokenName || data.name,
      mintAddress: data.mintAddress,
      score: data.compositeScore,
      pnlPercent: data.pnlPercent,
      action: decision.action,
      confidence: decision.confidence,
      reasoning: decision.reasoning,
      trigger: decision.params?.trigger
    };

    this.decisionLog.push(logEntry);

    // Keep only last 200 decisions
    if (this.decisionLog.length > 200) {
      this.decisionLog.shift();
    }
  }

  /**
   * Broadcast AI announcement to dashboard
   */
  broadcastAnnouncement(message, type, metadata) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('ai_proactive_message', {
        message: `[AUTO] ${message}`,
        type,
        timestamp: Date.now(),
        source: 'autonomous_trader',
        ...metadata
      });
    }

    // Also log locally
    const logFn = type === 'warning' ? logWarning : logSuccess;
    logFn(`[AUTO] ${message.split('\n')[0]}`);
  }

  /**
   * Broadcast status update
   */
  broadcastStatus(action) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('autonomous_status', {
        isRunning: this.isRunning,
        mode: this.executionRouter.getMode(),
        action,
        portfolio: this.executionRouter.getPortfolio(),
        timestamp: Date.now()
      });
    }
  }

  // === STATUS & MANAGEMENT ===

  /**
   * Get trader status
   */
  getStatus() {
    const portfolio = this.executionRouter.getPortfolio();
    const stats = paperExecutor.getStats();

    return {
      isRunning: this.isRunning,
      mode: this.executionRouter.getMode(),
      portfolio: {
        balance: portfolio.balanceSOL,
        positions: portfolio.positionCount || portfolio.positions?.length || 0,
        totalPnL: stats.totalPnLPercent,
        totalPnLSOL: stats.totalPnLSOL
      },
      stats: {
        totalTrades: stats.totalTrades,
        wins: stats.wins,
        losses: stats.losses,
        winRate: stats.winRate,
        profitFactor: stats.profitFactor
      },
      config: this.decisionEngine.getConfig(),
      recentDecisions: this.decisionLog.slice(-10),
      evaluatedCount: this.evaluatedTokens.size
    };
  }

  /**
   * Get decision log
   */
  getDecisionLog(limit = 50) {
    return this.decisionLog.slice(-limit);
  }

  /**
   * Set trading mode
   */
  setMode(mode) {
    return this.executionRouter.setMode(mode);
  }

  /**
   * Update decision engine config
   */
  updateConfig(newConfig) {
    this.decisionEngine.updateConfig(newConfig);
  }

  // === REAL-TIME TRADE HANDLING (WAR MODE) ===

  /**
   * Handle real-time trade from WebSocket stream
   * Called INSTANTLY on every trade - this is the core of WAR mode
   */
  async handleRealtimeTrade(tradeData) {
    const { mint, type, newPrice, newMcap, solAmount } = tradeData;

    const position = getModeAwarePosition(mint);
    if (!position) return;

    // Calculate prices (newPrice from tradeStreamSocket is in SOL)
    const priceSOL = newPrice;
    const solPriceUSD = config.solPriceUSD || 200;
    const priceUSD = priceSOL * solPriceUSD;

    // Get velocity/holders from alert if available
    const alert = alertAggregator.getAlert(mint);
    const extraData = {
      velocity: alert?.txVelocity || alert?.velocity || position.velocity,
      holders: alert?.holderCount || alert?.holders || position.holders
    };

    // Update position price IMMEDIATELY
    updateModeAwarePositionPrice(mint, priceUSD, extraData);

    const updatedPosition = getModeAwarePosition(mint);
    if (!updatedPosition) return;

    const pnl = updatedPosition.pnlPercent;
    const highPnl = updatedPosition.highPnlPercent || 0;
    const drawdown = updatedPosition.drawdownFromHigh || 0;

    // Log significant sells (potential rug signals)
    if (type === 'sell' && solAmount > 1) {
      logWarning(`📡 ${position.tokenName}: SELL ${solAmount.toFixed(2)} SOL | P&L: ${pnl.toFixed(1)}% | Drawdown: ${drawdown.toFixed(1)}%`);
    }

    // === INSTANT EXIT CHECKS ===
    // LOOSENED for pump.fun volatility - these tokens swing wildly

    // 1. CRASH DETECTION - was profitable, now significantly red
    // Changed: Only trigger if was +25% and now below -5% (not just negative)
    if (highPnl >= 25 && pnl < -5) {
      logWarning(`🚨 CRASH: ${position.tokenName} was +${highPnl.toFixed(1)}%, now ${pnl.toFixed(1)}%`);
      await this.executeInstantExit(mint, 'crash_detection',
        `Crash: Was +${highPnl.toFixed(1)}%, now ${pnl.toFixed(1)}%`);
      return;
    }

    // 2. TRAILING STOP - gave back too much from high
    // Only activates after significant profit (+30%), allows 20% drawdown
    if (highPnl >= this.decisionEngine.config.trailingStopActivation) {
      const trailingThreshold = -this.decisionEngine.config.trailingStopDistance;
      if (drawdown <= trailingThreshold) {
        logWarning(`🛑 TRAILING STOP: ${position.tokenName} gave back ${Math.abs(drawdown).toFixed(1)}% from +${highPnl.toFixed(1)}%`);
        await this.executeInstantExit(mint, 'trailing_stop',
          `Trailing stop: Peak +${highPnl.toFixed(1)}%, gave back ${Math.abs(drawdown).toFixed(1)}%`);
        return;
      }
    }

    // 3. STOP LOSS - only at configured level
    if (pnl <= this.decisionEngine.config.stopLossPercent) {
      logWarning(`🛑 STOP LOSS: ${position.tokenName} at ${pnl.toFixed(1)}%`);
      await this.executeInstantExit(mint, 'stop_loss', `Stop loss: ${pnl.toFixed(1)}%`);
      return;
    }

    // 4. TAKE PROFIT LEVELS
    // GUARD: Prevent rapid-fire TP triggers with cooldown
    if (!this.tpCooldowns) this.tpCooldowns = new Map();
    const lastTpTime = this.tpCooldowns.get(mint) || 0;
    const tpCooldownMs = 10000; // 10 second cooldown between TP triggers per token
    
    if (Date.now() - lastTpTime < tpCooldownMs) {
      // Skip TP check if we just triggered one
      return;
    }
    
    for (const tp of this.decisionEngine.config.takeProfitLevels) {
      const alreadyHit = (updatedPosition.takeProfitHits || []).includes(tp.percent);
      if (!alreadyHit && pnl >= tp.percent) {
        this.tpCooldowns.set(mint, Date.now()); // Set cooldown BEFORE executing
        logSuccess(`💰 TP${tp.percent}: ${position.tokenName} at ${pnl.toFixed(1)}%`);
        await this.executeInstantPartialSell(mint, tp, pnl);
        return;
      }
    }

    // 5. CONSECUTIVE SELLS TRACKING (rug pattern)
    // LOOSENED: Now requires 8 consecutive sells AND pnl below 0%
    if (type === 'sell') {
      updatedPosition.consecutiveSells = (updatedPosition.consecutiveSells || 0) + 1;
      if (updatedPosition.consecutiveSells >= 8 && pnl < 0) {
        logWarning(`🚨 RUG PATTERN: ${position.tokenName} - ${updatedPosition.consecutiveSells} consecutive sells`);
        await this.executeInstantExit(mint, 'rug_pattern',
          `Rug pattern: ${updatedPosition.consecutiveSells} consecutive sells`);
        return;
      }
    } else if (type === 'buy') {
      updatedPosition.consecutiveSells = 0;
    }

    // Throttled UI broadcast (not every trade)
    if (!this.lastBroadcastPnl) this.lastBroadcastPnl = new Map();
    if (Math.abs(pnl - (this.lastBroadcastPnl.get(mint) || 0)) > 1) {
      this.broadcastPositionUpdate(updatedPosition, 'realtime');
      this.lastBroadcastPnl.set(mint, pnl);
    }
  }

  /**
   * Execute instant full exit
   */
  async executeInstantExit(mintAddress, trigger, reasoning) {
    const position = getModeAwarePosition(mintAddress);
    if (!position) return;

    this.broadcastAnnouncement(
      `🚨 ${trigger.toUpperCase()}: ${position.tokenName}\n${reasoning}`,
      ['crash_detection', 'stop_loss', 'rug_pattern'].includes(trigger) ? 'warning' : 'trade',
      { action: 'SELL', mintAddress, tokenName: position.tokenName, pnlPercent: position.pnlPercent, trigger }
    );

    const result = await this.executionRouter.executeSell({
      action: 'SELL',
      confidence: 95,
      params: { percent: 100, trigger },
      reasoning
    }, position);  // Pass full position object, not just mintAddress

    if (result.success) {
      logSuccess(`✅ Instant exit: ${position.tokenName} at ${position.pnlPercent.toFixed(1)}%`);

      // Record outcome for adaptive learning
      this.decisionEngine.recordOutcome(mintAddress, position.pnlPercent);

      this.cleanupAfterExit(mintAddress, position.tokenName);
    }
  }

  /**
   * Execute instant partial sell (take profit)
   */
  async executeInstantPartialSell(mintAddress, tpLevel, currentPnl) {
    const position = getModeAwarePosition(mintAddress);
    if (!position) return;

    // CRITICAL: Mark TP as hit BEFORE executing to prevent loops
    // This updates the actual position in the tracker, not just a copy
    const mode = executionRouter.getMode();
    if (mode === 'live') {
      const livePos = userPositionTracker.getPosition(mintAddress);
      if (livePos) {
        if (!livePos.takeProfitHits) livePos.takeProfitHits = [];
        if (!livePos.takeProfitHits.includes(tpLevel.percent)) {
          livePos.takeProfitHits.push(tpLevel.percent);
        }
      }
    } else {
      const paperPos = paperExecutor.getPosition(mintAddress);
      if (paperPos) {
        if (!paperPos.takeProfitHits) paperPos.takeProfitHits = [];
        if (!paperPos.takeProfitHits.includes(tpLevel.percent)) {
          paperPos.takeProfitHits.push(tpLevel.percent);
        }
      }
    }

    const sellPercent = Math.round(tpLevel.sellPortion * 100);

    this.broadcastAnnouncement(
      `💰 TP${tpLevel.percent}: ${position.tokenName} at +${currentPnl.toFixed(1)}%\nSelling ${sellPercent}%`,
      'trade',
      { action: 'PARTIAL_SELL', mintAddress, tokenName: position.tokenName, pnlPercent: currentPnl, tpLevel: tpLevel.percent }
    );

    const result = await this.executionRouter.executeSell({
      action: 'PARTIAL_SELL',
      confidence: 85,
      params: { percent: sellPercent, trigger: 'take_profit', tpLevel: tpLevel.percent }
    }, position);  // Pass full position object, not just mintAddress

    // Result tracking (TP already marked above before execution)
    if (!result.success) {
      logWarning(`TP${tpLevel.percent} sell failed, but TP marked as hit to prevent retry loop`);
    }
  }

  /**
   * Cleanup after full exit
   * VALVE SWITCH: Uses unblockFromWarMode to properly resume scanning
   */
  cleanupAfterExit(mintAddress, tokenName) {
    try {
      tradeStreamSocket.unsubscribeFromToken(mintAddress);
      warMode.deactivate();
      scanningMode.unblockFromWarMode(); // VALVE SWITCH: Proper unblock instead of resume
      modeManager.exitWarMode(); // FIXED: Use correct method
      this.lastBroadcastPnl?.delete(mintAddress);
      logInfo(`🔄 WAR MODE deactivated: ${tokenName} - scanning RESUMED`);
    } catch (error) {
      logWarning(`Cleanup error: ${error.message}`);
    }
  }

  // === EVENT-DRIVEN EXIT EXECUTION (FROM WAR MODE) ===

  /**
   * Execute emergency sell - FAST PATH
   * Called directly from War Mode events, bypasses normal decision flow
   */
  async executeEmergencySell(mintAddress, trigger, reason) {
    try {
      const position = getModeAwarePosition(mintAddress);
      if (!position) {
        logWarning(`Emergency sell: No position found for ${mintAddress}`);
        return;
      }

      // Broadcast announcement
      this.broadcastAnnouncement(
        `🚨 EMERGENCY SELL: ${position.tokenName}\n` +
        `Trigger: ${trigger}\n` +
        `Reason: ${reason}\n` +
        `P&L: ${position.pnlPercent >= 0 ? '+' : ''}${position.pnlPercent.toFixed(1)}%`,
        'warning',
        { action: 'EMERGENCY_SELL', mintAddress, trigger }
      );

      // Execute sell immediately
      const result = await this.executionRouter.executeSell({
        action: 'SELL',
        confidence: 99,
        params: { percent: 100, trigger },
        reasoning: reason
      }, position);

      if (result.success) {
        logSuccess(`Emergency sell executed: ${position.tokenName} at ${position.pnlPercent.toFixed(1)}%`);

        // Discord alert for emergency sell
        try {
          await paperTradeNotifier.alertSell(position, trigger, position.pnlPercent, position.pnlSOL || 0);
        } catch (discordError) {
          logWarning(`Discord emergency sell alert failed: ${discordError.message}`);
        }

        // Record outcome for adaptive learning
        this.decisionEngine.recordOutcome(mintAddress, position.pnlPercent);

        this.cleanupAfterExit(mintAddress, position.tokenName);
      } else {
        logError(`Emergency sell failed: ${result.error}`);
      }
    } catch (error) {
      logError(`Emergency sell error: ${error.message}`);
    }
  }

  /**
   * Execute take profit sell - FAST PATH
   * Called directly from War Mode events
   */
  async executeTakeProfit(mintAddress, trigger) {
    try {
      const position = getModeAwarePosition(mintAddress);
      if (!position) return;

      // Broadcast announcement
      this.broadcastAnnouncement(
        `💰 TAKING PROFIT: ${position.tokenName}\n` +
        `Trigger: ${trigger}\n` +
        `P&L: +${position.pnlPercent.toFixed(1)}%`,
        'trade',
        { action: 'TAKE_PROFIT', mintAddress, trigger }
      );

      // Execute sell
      const result = await this.executionRouter.executeSell({
        action: 'SELL',
        confidence: 90,
        params: { percent: 100, trigger },
        reasoning: `Take profit at +${position.pnlPercent.toFixed(1)}%`
      }, position);

      if (result.success) {
        logSuccess(`Take profit executed: ${position.tokenName} at +${position.pnlPercent.toFixed(1)}%`);

        // Discord alert for take profit
        try {
          await paperTradeNotifier.alertSell(position, trigger, position.pnlPercent, position.pnlSOL || 0);
        } catch (discordError) {
          logWarning(`Discord take profit alert failed: ${discordError.message}`);
        }

        // Record outcome for adaptive learning
        this.decisionEngine.recordOutcome(mintAddress, position.pnlPercent);

        this.cleanupAfterExit(mintAddress, position.tokenName);
      } else {
        logError(`Take profit failed: ${result.error}`);
      }
    } catch (error) {
      logError(`Take profit error: ${error.message}`);
    }
  }

  /**
   * Reset paper portfolio
   */
  reset(startingBalance) {
    paperExecutor.reset(startingBalance);
    this.decisionLog = [];
    this.evaluatedTokens.clear();

    this.broadcastAnnouncement(
      `Paper portfolio RESET to ${startingBalance || 2.0} SOL`,
      'info',
      { action: 'reset' }
    );
  }
}

// Singleton instance
export const autonomousTrader = new AutonomousTrader();
export default autonomousTrader;
