/**
 * Auto-Exit Manager - Automated exit rules with learning
 *
 * Features:
 * - Stop Loss (% from entry)
 * - Trailing Stop (% from high)
 * - Take Profit Ladder (25% at each level)
 * - Rug Detection Auto-Exit
 * - Exit decision logging for ML training
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import { tradeExecutor } from './tradeExecutor.js';
import { userPositionTracker } from '../learning/userPositionTracker.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import { getSolPrice } from '../utils/freeApiClients.js';
import db from '../database/connection.js';

class AutoExitManager {
  constructor() {
    // Default settings (all OFF by default)
    this.settings = {
      stopLoss: {
        enabled: false,
        threshold: -50, // -50% from entry
        sellPercent: 100
      },
      trailingStop: {
        enabled: false,
        threshold: -30, // -30% from high
        sellPercent: 100,
        activateAfterGain: 20 // Only activate after +20% gain
      },
      takeProfitLadder: {
        enabled: false,
        levels: [
          { gain: 50, sellPercent: 25, triggered: false },
          { gain: 100, sellPercent: 25, triggered: false },
          { gain: 200, sellPercent: 25, triggered: false }
        ],
        keepMoonbag: 25 // Keep 25% as moonbag
      },
      rugDetection: {
        enabled: false,
        velocityDropThreshold: 70, // Velocity dropped 70%
        consecutiveSellsThreshold: 8,
        priceDropThreshold: 40, // 40% drop from recent high
        sellPercent: 100
      }
    };

    // Position-specific rule state (tracks which rules have fired per position)
    this.positionRuleState = new Map(); // mintAddress -> { stopLossFired, trailingStopFired, takeProfitLevels: [] }

    // Exit decisions log (for ML training)
    this.exitDecisions = [];

    // Initialize database table
    this.initDatabase();

    // Register callback for position updates (with delay to avoid circular init)
    setTimeout(() => this.registerPositionCallback(), 1000);

    logInfo('🤖 Auto-Exit Manager initialized');
  }

  /**
   * Register callback with position tracker
   */
  registerPositionCallback() {
    userPositionTracker.setPositionUpdateCallback(async (position) => {
      // Check if any auto-exit rules should trigger
      const exitRule = await this.checkAutoExitRules(position);
      if (exitRule) {
        await this.executeAutoExit(
          position.mintAddress,
          exitRule.trigger,
          exitRule.sellPercent,
          exitRule.reason
        );
      }
    });
  }

  /**
   * Initialize exit decisions database table
   */
  async initDatabase() {
    try {
      await db.query(`
        CREATE TABLE IF NOT EXISTS exit_decisions (
          id TEXT PRIMARY KEY,
          timestamp BIGINT NOT NULL,
          token_mint TEXT NOT NULL,
          token_name TEXT,
          action TEXT NOT NULL,
          trigger TEXT NOT NULL,
          sell_percent REAL,
          ai_recommendation TEXT,
          ai_confidence REAL,
          user_agreed_with_ai INTEGER,
          entry_price REAL,
          exit_price REAL,
          high_price REAL,
          low_price REAL,
          hold_time_ms BIGINT,
          velocity_at_exit REAL,
          holders_at_exit INTEGER,
          drawdown_at_exit REAL,
          pnl_percent REAL,
          pnl_sol REAL,
          pnl_usd REAL,
          position_data TEXT,
          created_at BIGINT DEFAULT (strftime('%s', 'now') * 1000)
        )
      `);
      logInfo('📊 Exit decisions table ready');
    } catch (error) {
      logWarning(`Could not create exit_decisions table: ${error.message}`);
    }
  }

  /**
   * Update settings
   */
  updateSettings(newSettings) {
    // Deep merge settings
    if (newSettings.stopLoss) {
      this.settings.stopLoss = { ...this.settings.stopLoss, ...newSettings.stopLoss };
    }
    if (newSettings.trailingStop) {
      this.settings.trailingStop = { ...this.settings.trailingStop, ...newSettings.trailingStop };
    }
    if (newSettings.takeProfitLadder) {
      this.settings.takeProfitLadder = { ...this.settings.takeProfitLadder, ...newSettings.takeProfitLadder };
    }
    if (newSettings.rugDetection) {
      this.settings.rugDetection = { ...this.settings.rugDetection, ...newSettings.rugDetection };
    }

    logInfo('🤖 Auto-exit settings updated');
    this.broadcastSettingsUpdate();
    return this.settings;
  }

  /**
   * Get current settings
   */
  getSettings() {
    return this.settings;
  }

  /**
   * Check all auto-exit rules for a position
   * Called on every price update
   */
  async checkAutoExitRules(position) {
    if (!position || position.status !== 'active') return null;

    const mintAddress = position.mintAddress;

    // Initialize rule state for this position if needed
    if (!this.positionRuleState.has(mintAddress)) {
      this.positionRuleState.set(mintAddress, {
        stopLossFired: false,
        trailingStopFired: false,
        trailingStopActivated: false,
        takeProfitLevels: [false, false, false],
        rugDetectionFired: false
      });
    }

    const ruleState = this.positionRuleState.get(mintAddress);
    const pnlPercent = position.pnlPercent || 0;
    const drawdownPercent = position.drawdownPercent || 0;

    // 1. Stop Loss Check
    if (this.settings.stopLoss.enabled && !ruleState.stopLossFired) {
      if (pnlPercent <= this.settings.stopLoss.threshold) {
        ruleState.stopLossFired = true;
        return {
          trigger: 'STOP_LOSS',
          sellPercent: this.settings.stopLoss.sellPercent,
          reason: `Stop loss triggered at ${pnlPercent.toFixed(1)}% (threshold: ${this.settings.stopLoss.threshold}%)`
        };
      }
    }

    // 2. Trailing Stop Check
    if (this.settings.trailingStop.enabled && !ruleState.trailingStopFired) {
      // Activate trailing stop after initial gain
      if (!ruleState.trailingStopActivated && pnlPercent >= this.settings.trailingStop.activateAfterGain) {
        ruleState.trailingStopActivated = true;
        logInfo(`🎯 Trailing stop activated for ${position.tokenName} at +${pnlPercent.toFixed(1)}%`);
      }

      // Check if trailing stop should trigger
      if (ruleState.trailingStopActivated && drawdownPercent >= Math.abs(this.settings.trailingStop.threshold)) {
        ruleState.trailingStopFired = true;
        return {
          trigger: 'TRAILING_STOP',
          sellPercent: this.settings.trailingStop.sellPercent,
          reason: `Trailing stop triggered at ${drawdownPercent.toFixed(1)}% from high (threshold: ${Math.abs(this.settings.trailingStop.threshold)}%)`
        };
      }
    }

    // 3. Take Profit Ladder Check
    if (this.settings.takeProfitLadder.enabled) {
      for (let i = 0; i < this.settings.takeProfitLadder.levels.length; i++) {
        const level = this.settings.takeProfitLadder.levels[i];
        if (!ruleState.takeProfitLevels[i] && pnlPercent >= level.gain) {
          ruleState.takeProfitLevels[i] = true;
          return {
            trigger: 'TAKE_PROFIT',
            sellPercent: level.sellPercent,
            reason: `Take profit level ${i + 1} triggered at +${pnlPercent.toFixed(1)}% (target: +${level.gain}%)`
          };
        }
      }
    }

    // 4. Rug Detection Check
    if (this.settings.rugDetection.enabled && !ruleState.rugDetectionFired) {
      const rugScore = this.calculateRugScore(position);
      if (rugScore >= 70) { // 70% rug confidence
        ruleState.rugDetectionFired = true;
        return {
          trigger: 'RUG_DETECT',
          sellPercent: this.settings.rugDetection.sellPercent,
          reason: `Rug detection triggered (score: ${rugScore}%) - ${this.getRugIndicators(position)}`
        };
      }
    }

    return null;
  }

  /**
   * Calculate rug score based on multiple indicators
   */
  calculateRugScore(position) {
    let score = 0;

    // Velocity collapse
    if (position.entryVelocity > 0 && position.currentVelocity > 0) {
      const velocityDrop = ((position.entryVelocity - position.currentVelocity) / position.entryVelocity) * 100;
      if (velocityDrop >= this.settings.rugDetection.velocityDropThreshold) {
        score += 30;
      }
    }

    // Consecutive sells
    if (position.consecutiveSells >= this.settings.rugDetection.consecutiveSellsThreshold) {
      score += 30;
    }

    // Large price drop from high
    if (position.drawdownPercent >= this.settings.rugDetection.priceDropThreshold) {
      score += 25;
    }

    // Sell volume > Buy volume recently
    if (position.sellVolume > position.buyVolume * 1.5) {
      score += 15;
    }

    return Math.min(score, 100);
  }

  /**
   * Get human-readable rug indicators
   */
  getRugIndicators(position) {
    const indicators = [];

    if (position.consecutiveSells >= 5) {
      indicators.push(`${position.consecutiveSells} consecutive sells`);
    }
    if (position.drawdownPercent >= 30) {
      indicators.push(`${position.drawdownPercent.toFixed(0)}% drawdown`);
    }
    if (position.currentVelocity < position.entryVelocity * 0.3) {
      indicators.push('velocity collapsed');
    }

    return indicators.join(', ') || 'multiple risk factors';
  }

  /**
   * Execute an auto-exit sell
   */
  async executeAutoExit(mintAddress, trigger, sellPercent, reason) {
    const position = userPositionTracker.activePositions.get(mintAddress);
    if (!position) {
      logError(`Cannot execute auto-exit: position not found for ${mintAddress}`);
      return { success: false, error: 'Position not found' };
    }

    logWarning(`🚨 AUTO-EXIT: ${position.tokenName} - ${trigger} (${sellPercent}%)`);
    logWarning(`   Reason: ${reason}`);

    // Broadcast alert before executing
    this.broadcastAutoExitAlert(position, trigger, sellPercent, reason);

    try {
      // Execute the sell
      const result = await tradeExecutor.sellPercent(mintAddress, sellPercent, {
        slippageBps: 500 // Higher slippage for auto-exits (5%)
      });

      if (result.success) {
        // Get exit price from trade
        const exitPrice = result.trade?.solReceived
          ? (result.trade.solReceived * (await getSolPrice() || 200)) / (position.tokenAmount * (sellPercent / 100))
          : position.currentPrice;

        // Log exit decision
        await this.logExitDecision({
          mintAddress,
          tokenName: position.tokenName,
          action: 'SELL',
          trigger,
          sellPercent,
          position,
          exitPrice,
          solReceived: result.trade?.solReceived || 0
        });

        // Update position
        if (sellPercent >= 100) {
          await userPositionTracker.exitPosition(mintAddress, exitPrice);
        }

        // Broadcast success
        this.broadcastAutoExitComplete(position, trigger, result, sellPercent);

        logSuccess(`✅ Auto-exit completed: ${position.tokenName} - ${sellPercent}% sold`);
        return { success: true, result, trigger, reason };
      }

      logError(`Auto-exit failed: ${result.error}`);
      return { success: false, error: result.error };

    } catch (error) {
      logError(`Auto-exit error: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  /**
   * Log exit decision to database (for ML training)
   */
  async logExitDecision(data) {
    const {
      mintAddress,
      tokenName,
      action,
      trigger,
      sellPercent,
      position,
      exitPrice,
      solReceived,
      aiRecommendation = null,
      aiConfidence = null,
      userAgreedWithAi = null
    } = data;

    const decision = {
      id: `exit_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
      timestamp: Date.now(),
      tokenMint: mintAddress,
      tokenName,
      action,
      trigger,
      sellPercent,
      aiRecommendation,
      aiConfidence,
      userAgreedWithAi,
      entryPrice: position.entryPrice,
      exitPrice,
      highPrice: position.highPrice,
      lowPrice: position.lowPrice,
      holdTimeMs: position.holdTimeMs || (Date.now() - position.entryTime),
      velocityAtExit: position.currentVelocity || 0,
      holdersAtExit: position.currentHolders || 0,
      drawdownAtExit: position.drawdownPercent || 0,
      pnlPercent: position.pnlPercent || 0,
      pnlSol: solReceived - position.amountSOL,
      pnlUsd: position.pnlUSD || 0,
      positionData: JSON.stringify({
        entryMcap: position.entryMcap,
        currentMcap: position.currentMcap,
        buyVolume: position.buyVolume,
        sellVolume: position.sellVolume,
        consecutiveSells: position.consecutiveSells,
        entryVelocity: position.entryVelocity,
        metaTrend: position.metaTrend
      })
    };

    // Save to memory
    this.exitDecisions.push(decision);
    if (this.exitDecisions.length > 1000) {
      this.exitDecisions.shift();
    }

    // Save to database
    try {
      await db.query(`
        INSERT INTO exit_decisions (
          id, timestamp, token_mint, token_name, action, trigger, sell_percent,
          ai_recommendation, ai_confidence, user_agreed_with_ai,
          entry_price, exit_price, high_price, low_price, hold_time_ms,
          velocity_at_exit, holders_at_exit, drawdown_at_exit,
          pnl_percent, pnl_sol, pnl_usd, position_data
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)
      `, [
        decision.id, decision.timestamp, decision.tokenMint, decision.tokenName,
        decision.action, decision.trigger, decision.sellPercent,
        decision.aiRecommendation, decision.aiConfidence, decision.userAgreedWithAi ? 1 : 0,
        decision.entryPrice, decision.exitPrice, decision.highPrice, decision.lowPrice,
        decision.holdTimeMs, decision.velocityAtExit, decision.holdersAtExit, decision.drawdownAtExit,
        decision.pnlPercent, decision.pnlSol, decision.pnlUsd, decision.positionData
      ]);
      logInfo(`📊 Exit decision logged: ${trigger} - ${tokenName}`);
    } catch (error) {
      logWarning(`Could not save exit decision: ${error.message}`);
    }

    return decision;
  }

  /**
   * Generate AI exit analysis for a position
   */
  generateExitAnalysis(position) {
    if (!position) return null;

    const pnl = position.pnlPercent || 0;
    const drawdown = position.drawdownPercent || 0;
    const velocity = position.currentVelocity || 0;
    const entryVelocity = position.entryVelocity || velocity;
    const consecutiveSells = position.consecutiveSells || 0;
    const holdTimeMinutes = (position.holdTimeMs || 0) / 60000;

    // Momentum analysis
    let momentum = 'NEUTRAL';
    let momentumReason = '';
    if (consecutiveSells >= 5) {
      momentum = 'BEARISH';
      momentumReason = `${consecutiveSells} consecutive sells`;
    } else if (velocity < entryVelocity * 0.5) {
      momentum = 'BEARISH';
      momentumReason = 'velocity declining';
    } else if (velocity > entryVelocity * 1.2) {
      momentum = 'BULLISH';
      momentumReason = 'velocity increasing';
    } else {
      momentumReason = 'stable trading';
    }

    // Recovery probability (rough estimate based on indicators)
    let recoveryProbability = 50;
    if (pnl < -20) recoveryProbability -= 15;
    if (pnl < -40) recoveryProbability -= 15;
    if (consecutiveSells >= 5) recoveryProbability -= 20;
    if (velocity < entryVelocity * 0.3) recoveryProbability -= 15;
    if (drawdown >= 30) recoveryProbability -= 10;
    recoveryProbability = Math.max(5, Math.min(95, recoveryProbability));

    // Recommendation
    let recommendation = 'HOLD';
    let confidence = 50;
    let reasoning = '';

    if (pnl >= 100) {
      recommendation = 'TAKE_PROFIT';
      confidence = 75;
      reasoning = 'Strong gains achieved - consider securing profits';
    } else if (pnl >= 50 && drawdown >= 20) {
      recommendation = 'SELL';
      confidence = 70;
      reasoning = 'Good gains with significant drawdown - protect profits';
    } else if (pnl <= -30 && momentum === 'BEARISH') {
      recommendation = 'SELL';
      confidence = 80;
      reasoning = 'Significant loss with bearish momentum - cut losses';
    } else if (pnl <= -50) {
      recommendation = 'SELL';
      confidence = 85;
      reasoning = 'Major loss - consider exiting to preserve remaining capital';
    } else if (consecutiveSells >= 8) {
      recommendation = 'SELL';
      confidence = 78;
      reasoning = 'Rapid sell pattern suggests exit liquidity drying up';
    } else if (pnl > 20 && momentum === 'BULLISH') {
      recommendation = 'HOLD';
      confidence = 65;
      reasoning = 'Profitable with bullish momentum - let it ride';
    } else if (pnl > 0 && pnl < 20) {
      recommendation = 'HOLD';
      confidence = 55;
      reasoning = 'Small profit - wait for clearer signal';
    } else if (pnl > -15 && pnl < 0) {
      recommendation = 'HOLD';
      confidence = 50;
      reasoning = 'Small loss - may recover if momentum improves';
    }

    // Adjust confidence based on hold time
    if (holdTimeMinutes < 5) {
      confidence = Math.max(40, confidence - 10);
      reasoning += ' (low confidence due to short hold time)';
    }

    return {
      momentum: {
        status: momentum,
        reason: momentumReason
      },
      recoveryProbability,
      recommendation,
      confidence,
      reasoning,
      indicators: {
        pnlPercent: pnl,
        drawdownPercent: drawdown,
        velocity,
        entryVelocity,
        consecutiveSells,
        holdTimeMinutes,
        buyVolume: position.buyVolume || 0,
        sellVolume: position.sellVolume || 0
      },
      timestamp: Date.now()
    };
  }

  /**
   * Clean up rule state when position is closed
   */
  clearPositionRuleState(mintAddress) {
    this.positionRuleState.delete(mintAddress);
  }

  /**
   * Broadcast auto-exit alert
   */
  broadcastAutoExitAlert(position, trigger, sellPercent, reason) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('auto_exit_alert', {
        type: 'pending',
        mintAddress: position.mintAddress,
        tokenName: position.tokenName,
        trigger,
        sellPercent,
        reason,
        pnlPercent: position.pnlPercent,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Broadcast auto-exit completion
   */
  broadcastAutoExitComplete(position, trigger, result, sellPercent) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('auto_exit_complete', {
        mintAddress: position.mintAddress,
        tokenName: position.tokenName,
        trigger,
        sellPercent,
        success: result.success,
        solReceived: result.trade?.solReceived,
        signature: result.signature,
        pnlPercent: position.pnlPercent,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Broadcast settings update
   */
  broadcastSettingsUpdate() {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('auto_exit_settings', {
        settings: this.settings,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Get exit statistics
   */
  async getExitStats() {
    try {
      const result = await db.query(`
        SELECT
          trigger,
          COUNT(*) as count,
          AVG(pnl_percent) as avg_pnl,
          SUM(CASE WHEN pnl_percent > 0 THEN 1 ELSE 0 END) as wins,
          SUM(CASE WHEN pnl_percent <= 0 THEN 1 ELSE 0 END) as losses
        FROM exit_decisions
        GROUP BY trigger
      `);

      return result.rows;
    } catch (error) {
      return [];
    }
  }
}

// Export singleton
export const autoExitManager = new AutoExitManager();
export default autoExitManager;
