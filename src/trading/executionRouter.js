/**
 * Execution Router - Routes Trading Decisions to Paper or Live Executor
 *
 * Modes:
 * - 'paper': Execute only on paper portfolio (simulation)
 * - 'live': Execute only with real funds (requires wallet unlock)
 * - 'shadow': Execute on both (paper tracking alongside live trades)
 *
 * CRITICAL: The DecisionEngine is IDENTICAL for all modes
 * Only this router changes where trades go
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import { paperExecutor } from './paperExecutor.js';
import { tradeExecutor } from './tradeExecutor.js';
import { walletManager } from '../wallet/walletManager.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import { userPositionTracker } from '../learning/userPositionTracker.js';
import config from '../config.js';

class ExecutionRouter {
  constructor() {
    // Default to paper mode for safety
    this.mode = config.autonomous?.mode || 'paper';

    // References to executors - set lazily to avoid circular dependency
    this._paperExecutor = null;
    this._tradeExecutor = null;

    // Track execution results
    this.executionHistory = [];

    logInfo(`Execution Router initialized in ${this.mode.toUpperCase()} mode`);
  }
  
  // Lazy getter for paperExecutor
  get paperExecutor() {
    if (!this._paperExecutor) {
      this._paperExecutor = paperExecutor;
    }
    return this._paperExecutor;
  }
  
  // Lazy getter for tradeExecutor  
  get tradeExecutor() {
    if (!this._tradeExecutor) {
      this._tradeExecutor = tradeExecutor;
    }
    return this._tradeExecutor;
  }

  /**
   * Execute a buy decision
   * @param {Object} decision - Decision from decisionEngine.analyzeEntry()
   * @param {Object} alertCard - Alert card data
   * @returns {Object} Execution results for paper and/or live
   */
  async executeBuy(decision, alertCard) {
    const results = {
      paper: null,
      live: null,
      mode: this.mode,
      success: false,
      error: null
    };

    const mintAddress = alertCard.mintAddress;
    const amountSOL = decision.params.size;
    const currentPrice = alertCard.priceUSD || alertCard.currentPrice;

    try {
      // === PAPER MODE ===
      if (this.mode === 'paper' || this.mode === 'shadow') {
        logInfo(`[PAPER] Executing buy: ${amountSOL.toFixed(4)} SOL → ${alertCard.tokenName}`);

        results.paper = await this.paperExecutor.executeBuy(
          mintAddress,
          amountSOL,
          currentPrice,
          alertCard
        );

        if (results.paper.success) {
          logSuccess(`[PAPER] Buy executed: ${alertCard.tokenName} @ $${results.paper.fillPrice.toFixed(8)}`);
        } else {
          logWarning(`[PAPER] Buy failed: ${results.paper.error}`);
        }
      }

      // === LIVE MODE ===
      if (this.mode === 'live' || this.mode === 'shadow') {
        // Check wallet is unlocked
        const walletStatus = walletManager.getStatus();
        if (!walletStatus.unlocked) {
          results.live = {
            success: false,
            error: 'Wallet not unlocked. Cannot execute live trade.'
          };
          logWarning('[LIVE] Skipped: Wallet not unlocked');
        } else {
          logInfo(`[LIVE] Executing buy: ${amountSOL.toFixed(4)} SOL → ${alertCard.tokenName}`);

          results.live = await this.tradeExecutor.buy(
            mintAddress,
            amountSOL,
            { slippageBps: 1000 } // 10% slippage for pump.fun - these tokens are extremely volatile
          );

          if (results.live.success) {
            logSuccess(`[LIVE] Buy executed: ${results.live.signature}`);
            
            // CRITICAL FIX: Calculate ACTUAL entry price from trade execution
            // tokensReceived is in RAW units (smallest denomination, usually 6 decimals)
            const tokensReceivedRaw = results.live.trade?.tokensReceived || 0;
            const solSpent = results.live.trade?.solSpent || amountSOL;
            const tokenDecimals = 6; // pump.fun tokens use 6 decimals
            const tokensReceived = tokensReceivedRaw / Math.pow(10, tokenDecimals);
            
            // Calculate actual price per token in USD
            // Use the alert card price as primary source since it's more reliable
            let actualEntryPrice = currentPrice; // Use alert price as the base
            
            // Only override if we have valid token data AND it makes sense
            if (tokensReceived > 0 && solSpent > 0 && currentPrice > 0) {
              const solPriceUSD = alertCard.solPriceUSD || 230; // Current SOL price ~$230
              const calculatedPrice = (solSpent * solPriceUSD) / tokensReceived;
              
              // Sanity check: calculated price should be within 50% of alert price
              // If it's wildly different, use alert price (more reliable)
              const priceDiff = Math.abs(calculatedPrice - currentPrice) / currentPrice;
              if (priceDiff < 0.5) {
                actualEntryPrice = calculatedPrice;
                const slippagePercent = ((actualEntryPrice - currentPrice) / currentPrice) * 100;
                logInfo(`[LIVE] Actual entry: $${actualEntryPrice.toFixed(10)} (${slippagePercent >= 0 ? '+' : ''}${slippagePercent.toFixed(2)}% slippage)`);
              } else {
                logWarning(`[LIVE] Calculated price $${calculatedPrice.toFixed(10)} differs too much from alert price $${currentPrice.toFixed(10)}, using alert price`);
              }
            }
            
            // Ensure entry price is never zero or invalid
            if (!actualEntryPrice || actualEntryPrice <= 0 || !isFinite(actualEntryPrice)) {
              actualEntryPrice = currentPrice || alertCard.priceUSD || 0.0000001;
              logWarning(`[LIVE] Entry price invalid, using fallback: $${actualEntryPrice}`);
            }
            
            // Track live position for dashboard display using enterPosition
            try {
              const positionData = await userPositionTracker.enterPosition({
                mintAddress,
                entryPrice: actualEntryPrice,  // USE ACTUAL PRICE, NOT ALERT PRICE
                amount: amountSOL,
                amountType: 'SOL',
                tokenData: {
                  name: alertCard.tokenName,
                  symbol: alertCard.tokenSymbol || alertCard.tokenName?.substring(0, 6),
                  compositeScore: alertCard.compositeScore
                },
                type: 'real',  // This is a real trade, not just tracked
                txSignature: results.live.signature,
                tokenAmount: tokensReceived
              });
              
              logSuccess(`[LIVE] Position tracked: ${positionData.tokenName}`);
              
              // Broadcast position entered to dashboard
              if (dashboardWebSocket) {
                dashboardWebSocket.broadcastPositionEntered(positionData);
              }
            } catch (trackError) {
              logWarning(`[LIVE] Failed to track position: ${trackError.message}`);
            }
          } else {
            logError(`[LIVE] Buy failed: ${results.live.error}`);
          }
        }
      }

      // Determine overall success
      if (this.mode === 'paper') {
        results.success = results.paper?.success || false;
      } else if (this.mode === 'live') {
        results.success = results.live?.success || false;
      } else if (this.mode === 'shadow') {
        // Shadow mode: consider successful if paper succeeded (live is bonus)
        results.success = results.paper?.success || false;
        if (results.live?.success) {
          logSuccess('[SHADOW] Both paper and live trades executed');
        }
      }

      // Track execution
      this.trackExecution('BUY', mintAddress, alertCard.tokenName, decision, results);

      // Broadcast update
      this.broadcastExecution('BUY', alertCard, decision, results);

      return results;

    } catch (error) {
      results.error = error.message;
      logError(`Execution router error: ${error.message}`);
      return results;
    }
  }

  /**
   * Execute a sell decision
   * @param {Object} decision - Decision from decisionEngine.analyzeExit()
   * @param {Object} position - Position data
   * @returns {Object} Execution results
   */
  async executeSell(decision, position) {
    const results = {
      paper: null,
      live: null,
      mode: this.mode,
      success: false,
      error: null
    };

    const mintAddress = position.mintAddress;
    const percent = decision.params.percent;
    const currentPrice = position.currentPrice;

    try {
      // === PAPER MODE ===
      if (this.mode === 'paper' || this.mode === 'shadow') {
        logInfo(`[PAPER] Executing sell: ${percent}% of ${position.tokenName}`);

        results.paper = await this.paperExecutor.executeSell(
          mintAddress,
          percent,
          currentPrice,
          decision.params.trigger,
          decision.params.tpLevel  // Pass TP level for tracking
        );

        if (results.paper.success) {
          const sign = results.paper.pnlPercent >= 0 ? '+' : '';
          logSuccess(`[PAPER] Sell executed: ${sign}${results.paper.pnlPercent.toFixed(1)}% (${sign}${results.paper.pnlSOL.toFixed(4)} SOL)`);
        } else {
          logWarning(`[PAPER] Sell failed: ${results.paper.error}`);
        }
      }

      // === LIVE MODE ===
      if (this.mode === 'live' || this.mode === 'shadow') {
        const walletStatus = walletManager.getStatus();
        if (!walletStatus.unlocked) {
          results.live = {
            success: false,
            error: 'Wallet not unlocked'
          };
          logWarning('[LIVE] Skipped: Wallet not unlocked');
        } else {
          logInfo(`[LIVE] Executing sell: ${percent}% of ${position.tokenName}`);

          results.live = await this.tradeExecutor.sellPercent(
            mintAddress,
            percent,
            { slippageBps: 1000 } // 10% slippage for pump.fun sells - need high tolerance for volatile exits
          );

          if (results.live.success) {
            logSuccess(`[LIVE] Sell executed: ${results.live.signature}`);
            
            // If full exit (100%), remove position from tracker
            if (percent >= 100) {
              try {
                await userPositionTracker.exitPosition(mintAddress, position.currentPrice);
                logSuccess(`[LIVE] Position closed: ${position.tokenName}`);
              } catch (exitError) {
                logWarning(`[LIVE] Failed to close position in tracker: ${exitError.message}`);
              }
            }
          } else {
            logError(`[LIVE] Sell failed: ${results.live.error}`);
          }
        }
      }

      // Determine overall success
      if (this.mode === 'paper') {
        results.success = results.paper?.success || false;
      } else if (this.mode === 'live') {
        results.success = results.live?.success || false;
      } else if (this.mode === 'shadow') {
        results.success = results.paper?.success || false;
      }

      // Track execution
      this.trackExecution('SELL', mintAddress, position.tokenName, decision, results);

      // Broadcast update
      this.broadcastExecution('SELL', position, decision, results);

      return results;

    } catch (error) {
      results.error = error.message;
      logError(`Execution router error: ${error.message}`);
      return results;
    }
  }

  /**
   * Track execution for history
   */
  trackExecution(action, mintAddress, tokenName, decision, results) {
    const execution = {
      action,
      mintAddress,
      tokenName,
      decision: {
        action: decision.action,
        confidence: decision.confidence,
        reasoning: decision.reasoning,
        trigger: decision.params.trigger
      },
      results: {
        mode: this.mode,
        paperSuccess: results.paper?.success,
        liveSuccess: results.live?.success,
        paperPnL: results.paper?.pnlPercent,
        livePnL: results.live?.pnlPercent
      },
      timestamp: Date.now()
    };

    this.executionHistory.push(execution);

    // Keep only last 100 executions
    if (this.executionHistory.length > 100) {
      this.executionHistory.shift();
    }
  }

  /**
   * Broadcast execution to dashboard
   */
  broadcastExecution(action, tokenData, decision, results) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('autonomous_trade', {
        action,
        tokenName: tokenData.tokenName || tokenData.name,
        mintAddress: tokenData.mintAddress,
        mode: this.mode,
        decision: {
          confidence: decision.confidence,
          reasoning: decision.reasoning,
          trigger: decision.params.trigger,
          size: decision.params.size,
          percent: decision.params.percent
        },
        results: {
          paperSuccess: results.paper?.success,
          liveSuccess: results.live?.success,
          paperPnL: results.paper?.pnlPercent,
          paperPnLSOL: results.paper?.pnlSOL,
          fillPrice: results.paper?.fillPrice || results.live?.trade?.priceImpact
        },
        timestamp: Date.now()
      });
    }
  }

  // === MODE MANAGEMENT ===

  /**
   * Set trading mode
   * @param {string} mode - 'paper', 'live', or 'shadow'
   */
  setMode(mode) {
    const validModes = ['paper', 'live', 'shadow'];
    if (!validModes.includes(mode)) {
      throw new Error(`Invalid mode: ${mode}. Valid modes: ${validModes.join(', ')}`);
    }

    // Warn about live mode
    if (mode === 'live' || mode === 'shadow') {
      const walletStatus = walletManager.getStatus();
      if (!walletStatus.unlocked) {
        logWarning(`Switching to ${mode} mode, but wallet is not unlocked. Live trades will fail.`);
      } else {
        logWarning(`Switching to ${mode.toUpperCase()} mode - REAL FUNDS WILL BE USED!`);
      }
    }

    this.mode = mode;
    logSuccess(`Execution Router mode set to ${mode.toUpperCase()}`);

    // Broadcast mode change
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('autonomous_mode_change', {
        mode,
        timestamp: Date.now()
      });
    }

    return mode;
  }

  getMode() {
    return this.mode;
  }

  // === PORTFOLIO ACCESS ===

  /**
   * Get portfolio based on current mode
   */
  getPortfolio() {
    if (this.mode === 'paper' || this.mode === 'shadow') {
      return this.paperExecutor.getPortfolio();
    }

    // For live mode, get actual wallet balance
    // Use cached balance or fetch async (return reasonable default for sync calls)
    const walletStatus = walletManager.getStatus();
    return {
      balanceSOL: walletStatus.unlocked ? (this._cachedLiveBalance || 1.0) : 0,
      positions: userPositionTracker?.getActivePositions() || [],
      positionCount: userPositionTracker?.getActivePositions()?.length || 0,
      stats: {
        mode: 'live',
        walletUnlocked: walletStatus.unlocked
      }
    };
  }

  /**
   * Update cached live balance (call this periodically or after trades)
   */
  async updateLiveBalance() {
    if (this.mode === 'live' && walletManager.isUnlocked()) {
      try {
        this._cachedLiveBalance = await walletManager.getBalance();
      } catch (e) {
        // Keep existing cached value on error
      }
    }
  }

  /**
   * Get positions based on current mode
   */
  getPositions() {
    if (this.mode === 'paper') {
      return this.paperExecutor.getPositions();
    }

    if (this.mode === 'shadow') {
      // Shadow mode: combine paper and live positions
      const combined = new Map(this.paperExecutor.getPositions());
      const livePositions = userPositionTracker.getActivePositions();
      for (const pos of livePositions) {
        combined.set(pos.mintAddress, pos);
      }
      return combined;
    }

    // For live mode, return tracked live positions as Map
    const livePositions = userPositionTracker.getActivePositions();
    const positionsMap = new Map();
    for (const pos of livePositions) {
      positionsMap.set(pos.mintAddress, pos);
    }
    return positionsMap;
  }

  /**
   * Get execution history
   */
  getExecutionHistory(limit = 50) {
    return this.executionHistory.slice(-limit);
  }

  /**
   * Get router status
   */
  getStatus() {
    return {
      mode: this.mode,
      paperExecutorReady: true,
      liveExecutorReady: tradeExecutor.getStatus().connected,
      walletUnlocked: walletManager.getStatus().unlocked,
      recentExecutions: this.executionHistory.length,
      paperPortfolio: this.paperExecutor.getPortfolio()
    };
  }
}

// Singleton instance
export const executionRouter = new ExecutionRouter();
export default executionRouter;
