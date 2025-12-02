/**
 * Trading Coach - Real-Time AI Coaching During Active Trades
 *
 * Features:
 * - Context-aware coaching based on position state
 * - Profit-taking strategies and suggestions
 * - Stop-loss guidance and exit signals
 * - Pattern recognition during trades
 * - Emotional support and discipline reminders
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { tradeManager } from './tradeManager.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';

class TradingCoach {
  constructor() {
    // Register for coaching triggers from trade manager
    tradeManager.onCoaching((trade, coaching) => {
      this.handleCoachingTrigger(trade, coaching);
    });

    // Coaching templates organized by situation
    this.coachingTemplates = {
      // PROFIT SCENARIOS
      profit_early: [
        "Nice entry! Up {pnl}%. Let it breathe but set mental stops.",
        "Good start at +{pnl}%. Don't rush - wait for conviction to take profits.",
        "Up {pnl}%! Stay patient. First 25% is just the warm-up."
      ],
      profit_take_initial: [
        "💚 UP {pnl}%! Consider taking your initial out (25-30%).",
        "Solid gains at +{pnl}%! Time to secure some profit. Initial out recommended.",
        "You're in profit! +{pnl}%. Smart traders take initial at this level."
      ],
      profit_secure: [
        "🎯 +{pnl}%! This is significant. Take 50%+ and let rest ride.",
        "Excellent trade! +{pnl}%. Secure your gains - don't let winners become losers.",
        "Strong profit at +{pnl}%! Take profits now. You can always re-enter."
      ],
      profit_moon: [
        "🚀 2X at +{pnl}%! Legendary! Take most profits - house money time!",
        "MOON MODE! +{pnl}%! This is rare - lock in the majority NOW.",
        "🎉 +{pnl}%! Incredible! Don't get greedy. Take 70%+ and celebrate!"
      ],

      // LOSS SCENARIOS
      loss_minor: [
        "Down {pnl}%. Normal fluctuation. Check if thesis still valid.",
        "-{pnl}% - Stay calm. Review why you entered. Exit plan ready?",
        "Small drawdown at -{pnl}%. Monitor closely. Don't let it run."
      ],
      loss_warning: [
        "⚠️ -{pnl}%! Getting dangerous. What's your max loss tolerance?",
        "Warning: -{pnl}%. Consider cutting losses. Hope is not a strategy.",
        "Down {pnl}%! This is your warning. Protect your capital."
      ],
      loss_critical: [
        "🔴 CRITICAL: -{pnl}%! Cut losses NOW. Capital preservation first!",
        "💀 Down {pnl}%! Exit recommended immediately. Live to trade another day.",
        "STOP! -{pnl}% loss. This trade is over. Exit and reset."
      ],

      // RUG WARNINGS
      rug_detected: [
        "🚨 RUG ALERT! Heavy selling detected. EXIT IMMEDIATELY!",
        "💀 DANGER: Massive dumps detected. Get out NOW!",
        "⚠️ RUG PATTERN: Rapid sells + price crash. SELL EVERYTHING!"
      ],

      // RECOVERY
      recovery: [
        "📈 Recovery bounce! Was down, now at {pnl}%. Consider taking some off.",
        "Bouncing back! Currently {pnl}%. Good time to reduce position.",
        "Recovery in progress. {pnl}% now. Don't let it slip back."
      ],

      // HOLD REMINDERS
      hold_patience: [
        "Patience. Current: {pnl}%. Good trades take time.",
        "HODL check: {pnl}%. Is your thesis still valid? If yes, stay disciplined.",
        "Diamond hands required. {pnl}% - stick to your plan."
      ],

      // NEW HIGHS
      new_high: [
        "📈 NEW HIGH! {pnl}%! Trail your stop - don't give it all back.",
        "Breaking out! {pnl}%. Move stop-loss up to lock gains.",
        "Peak profit: {pnl}%! Consider trailing stop strategy."
      ]
    };

    // Coaching state per trade
    this.coachingState = new Map();

    logInfo('🎓 Trading Coach initialized');
  }

  /**
   * Handle coaching trigger from trade manager
   */
  handleCoachingTrigger(trade, coaching) {
    // Get or create coaching state for this trade
    let state = this.coachingState.get(trade.mintAddress);
    if (!state) {
      state = {
        messagesShown: [],
        lastCoachingTime: 0,
        coachingLevel: 0
      };
      this.coachingState.set(trade.mintAddress, state);
    }

    // Generate coaching message
    const message = this.generateCoachingMessage(trade, coaching, state);

    // Broadcast to dashboard
    this.broadcastCoaching(trade, coaching, message);

    // Update state
    state.lastCoachingTime = Date.now();
    state.coachingLevel = coaching.level || state.coachingLevel;
  }

  /**
   * Generate contextual coaching message
   */
  generateCoachingMessage(trade, coaching, state) {
    const pnl = Math.abs(trade.unrealizedPnLPercent).toFixed(1);
    let templates;

    // Select template category based on coaching type and level
    if (coaching.type === 'profit_target') {
      if (coaching.level === 1) {
        templates = this.coachingTemplates.profit_take_initial;
      } else if (coaching.level === 2) {
        templates = this.coachingTemplates.profit_secure;
      } else {
        templates = this.coachingTemplates.profit_moon;
      }
    } else if (coaching.type === 'stop_loss') {
      if (coaching.level === 1) {
        templates = this.coachingTemplates.loss_minor;
      } else if (coaching.level === 2) {
        templates = this.coachingTemplates.loss_warning;
      } else {
        templates = this.coachingTemplates.loss_critical;
      }
    } else if (coaching.type === 'rug_alert') {
      templates = this.coachingTemplates.rug_detected;
    } else if (coaching.type === 'recovery') {
      templates = this.coachingTemplates.recovery;
    } else if (coaching.type === 'new_high') {
      templates = this.coachingTemplates.new_high;
    } else {
      templates = this.coachingTemplates.hold_patience;
    }

    // Pick random template (avoiding recently used)
    let template = templates[Math.floor(Math.random() * templates.length)];

    // Replace placeholders
    template = template.replace(/{pnl}/g, pnl);
    template = template.replace(/{token}/g, trade.tokenName);

    return template;
  }

  /**
   * Get real-time coaching for a position
   */
  getPositionCoaching(mintAddress) {
    const trade = tradeManager.getTrade(mintAddress);
    if (!trade) return null;

    const pnl = trade.unrealizedPnLPercent;
    const holdTime = Date.now() - trade.entryTime;
    const holdMinutes = Math.floor(holdTime / 60000);

    // Build coaching response
    const coaching = {
      tokenName: trade.tokenName,
      currentPnL: pnl,
      holdTime: holdMinutes,
      initialOut: trade.initialOut,
      profitTaken: trade.profitTakenSOL,
      maxGain: trade.maxGainPercent,
      maxDrawdown: trade.maxDrawdownPercent,
      suggestion: null,
      message: null,
      urgency: 'normal' // normal, warning, critical, positive
    };

    // Determine suggestion based on current state
    if (pnl >= 100) {
      coaching.suggestion = 'TAKE_MAJORITY';
      coaching.message = `Up ${pnl.toFixed(1)}%! Take 70%+ profit. Don't let this slip away.`;
      coaching.urgency = 'positive';
    } else if (pnl >= 50) {
      if (!trade.initialOut) {
        coaching.suggestion = 'TAKE_HALF';
        coaching.message = `Strong +${pnl.toFixed(1)}%! Take 50% now. Let rest ride with house money.`;
        coaching.urgency = 'positive';
      } else {
        coaching.suggestion = 'TRAIL_STOP';
        coaching.message = `Nice! +${pnl.toFixed(1)}% and initial out done. Trail stops tightly.`;
        coaching.urgency = 'positive';
      }
    } else if (pnl >= 25) {
      if (!trade.initialOut) {
        coaching.suggestion = 'TAKE_INITIAL';
        coaching.message = `Up ${pnl.toFixed(1)}%. Good time for initial out (25-30%).`;
        coaching.urgency = 'normal';
      } else {
        coaching.suggestion = 'HOLD';
        coaching.message = `+${pnl.toFixed(1)}% and initial secured. Hold for more gains.`;
        coaching.urgency = 'normal';
      }
    } else if (pnl >= 0) {
      coaching.suggestion = 'HOLD';
      coaching.message = `+${pnl.toFixed(1)}%. Healthy position. Patience.`;
      coaching.urgency = 'normal';
    } else if (pnl >= -15) {
      coaching.suggestion = 'MONITOR';
      coaching.message = `${pnl.toFixed(1)}%. Normal pullback. Watch for bounce.`;
      coaching.urgency = 'normal';
    } else if (pnl >= -30) {
      coaching.suggestion = 'CONSIDER_EXIT';
      coaching.message = `${pnl.toFixed(1)}%! Getting risky. Consider cutting losses.`;
      coaching.urgency = 'warning';
    } else {
      coaching.suggestion = 'EXIT';
      coaching.message = `${pnl.toFixed(1)}%! Exit recommended. Protect remaining capital.`;
      coaching.urgency = 'critical';
    }

    // Add context based on trade history
    if (trade.maxGainPercent > 50 && pnl < trade.maxGainPercent - 30) {
      coaching.message += ` (Was up ${trade.maxGainPercent.toFixed(0)}% - don't give it all back!)`;
    }

    return coaching;
  }

  /**
   * Get coaching for all active positions
   */
  getAllPositionCoaching() {
    const trades = tradeManager.getActiveTrades();
    return trades.map(trade => this.getPositionCoaching(trade.mintAddress)).filter(c => c !== null);
  }

  /**
   * Generate AI response for coaching question
   */
  async answerCoachingQuestion(question, mintAddress = null) {
    const questionLower = question.toLowerCase();

    // Get relevant trade context
    let trade = null;
    if (mintAddress) {
      trade = tradeManager.getTrade(mintAddress);
    }

    // If no specific trade, get all active trades
    const activeTrades = tradeManager.getActiveTrades();
    const pnlSummary = tradeManager.getPnLSummary();

    // Route to appropriate coaching response
    if (questionLower.includes('sell') || questionLower.includes('exit') || questionLower.includes('out')) {
      return this.generateSellCoaching(trade, activeTrades, pnlSummary);
    }

    if (questionLower.includes('hold') || questionLower.includes('stay')) {
      return this.generateHoldCoaching(trade, activeTrades);
    }

    if (questionLower.includes('profit') || questionLower.includes('take')) {
      return this.generateProfitCoaching(trade, activeTrades);
    }

    if (questionLower.includes('loss') || questionLower.includes('stop')) {
      return this.generateLossCoaching(trade, activeTrades);
    }

    if (questionLower.includes('doing') || questionLower.includes('performance')) {
      return this.generatePerformanceCoaching(pnlSummary);
    }

    // Default - overview
    return this.generateOverviewCoaching(trade, activeTrades, pnlSummary);
  }

  /**
   * Generate sell/exit coaching
   */
  generateSellCoaching(trade, activeTrades, pnlSummary) {
    if (trade) {
      const coaching = this.getPositionCoaching(trade.mintAddress);
      if (coaching.suggestion === 'EXIT') {
        return `🔴 ${trade.tokenName}: YES, exit recommended. Down ${Math.abs(trade.unrealizedPnLPercent).toFixed(1)}%. Protect your capital.`;
      } else if (coaching.suggestion === 'TAKE_MAJORITY' || coaching.suggestion === 'TAKE_HALF') {
        return `💚 ${trade.tokenName}: Take profits! Up ${trade.unrealizedPnLPercent.toFixed(1)}%. ${trade.initialOut ? 'Take another 50%.' : 'At least take initial out.'}`;
      } else {
        return `${trade.tokenName}: ${coaching.message}`;
      }
    }

    // Check all trades
    const shouldSell = activeTrades.filter(t => t.unrealizedPnLPercent <= -30 || t.unrealizedPnLPercent >= 50);
    if (shouldSell.length > 0) {
      const msgs = shouldSell.map(t => {
        if (t.unrealizedPnLPercent <= -30) {
          return `🔴 ${t.tokenName}: Down ${Math.abs(t.unrealizedPnLPercent).toFixed(1)}% - exit recommended`;
        }
        return `💚 ${t.tokenName}: Up ${t.unrealizedPnLPercent.toFixed(1)}% - take profits`;
      });
      return msgs.join('\n');
    }

    return `No urgent sells needed. ${activeTrades.length} positions open with ${pnlSummary.pnl.unrealizedSOL >= 0 ? '+' : ''}${pnlSummary.pnl.unrealizedSOL.toFixed(4)} SOL unrealized.`;
  }

  /**
   * Generate hold coaching
   */
  generateHoldCoaching(trade, activeTrades) {
    if (trade) {
      const pnl = trade.unrealizedPnLPercent;
      if (pnl <= -30) {
        return `❌ ${trade.tokenName}: Don't hold! Down ${Math.abs(pnl).toFixed(1)}%. Cut losses.`;
      } else if (pnl >= 50) {
        return `⚠️ ${trade.tokenName}: Consider taking profits first! Up ${pnl.toFixed(1)}%. At least secure initial.`;
      } else {
        return `✅ ${trade.tokenName}: OK to hold. Current: ${pnl >= 0 ? '+' : ''}${pnl.toFixed(1)}%. Monitor closely.`;
      }
    }

    const safeToHold = activeTrades.filter(t => t.unrealizedPnLPercent > -30 && t.unrealizedPnLPercent < 50);
    const needAction = activeTrades.length - safeToHold.length;

    if (needAction > 0) {
      return `⚠️ ${needAction} position(s) need attention. ${safeToHold.length} OK to hold.`;
    }
    return `✅ All ${activeTrades.length} positions OK to hold. Stay disciplined.`;
  }

  /**
   * Generate profit-taking coaching
   */
  generateProfitCoaching(trade, activeTrades) {
    const inProfit = trade ? [trade] : activeTrades.filter(t => t.unrealizedPnLPercent > 20);

    if (inProfit.length === 0) {
      return `No positions at profit-taking levels yet. Patience!`;
    }

    const msgs = inProfit.map(t => {
      const pnl = t.unrealizedPnLPercent;
      if (pnl >= 100) {
        return `🚀 ${t.tokenName}: +${pnl.toFixed(0)}%! Take 70%+ NOW!`;
      } else if (pnl >= 50) {
        return `🎯 ${t.tokenName}: +${pnl.toFixed(0)}%! Take 50% and let rest ride.`;
      } else {
        return `💚 ${t.tokenName}: +${pnl.toFixed(0)}%. Consider initial out (25-30%).`;
      }
    });

    return msgs.join('\n');
  }

  /**
   * Generate loss/stop-loss coaching
   */
  generateLossCoaching(trade, activeTrades) {
    const inLoss = trade ? [trade] : activeTrades.filter(t => t.unrealizedPnLPercent < -10);

    if (inLoss.length === 0) {
      return `✅ No positions in significant loss. Keep your stops ready.`;
    }

    const msgs = inLoss.map(t => {
      const pnl = t.unrealizedPnLPercent;
      if (pnl <= -50) {
        return `💀 ${t.tokenName}: ${pnl.toFixed(0)}% - EXIT NOW!`;
      } else if (pnl <= -30) {
        return `🔴 ${t.tokenName}: ${pnl.toFixed(0)}% - Strongly consider exiting`;
      } else {
        return `⚠️ ${t.tokenName}: ${pnl.toFixed(0)}% - Monitor closely`;
      }
    });

    return msgs.join('\n');
  }

  /**
   * Generate performance coaching
   */
  generatePerformanceCoaching(pnlSummary) {
    const realized = pnlSummary.pnl.realizedSOL;
    const unrealized = pnlSummary.pnl.unrealizedSOL;
    const total = pnlSummary.pnl.totalSOL;
    const winRate = parseFloat(pnlSummary.performance.winRate);

    let assessment = '';
    if (total > 0) {
      assessment = `💚 Profitable session! `;
    } else if (total < 0) {
      assessment = `📉 Down this session. `;
    } else {
      assessment = `Flat session. `;
    }

    if (winRate >= 60) {
      assessment += `Strong ${winRate}% win rate! `;
    } else if (winRate <= 40 && pnlSummary.performance.wins + pnlSummary.performance.losses > 3) {
      assessment += `Win rate needs work (${winRate}%). `;
    }

    return `${assessment}
📊 Session: ${total >= 0 ? '+' : ''}${total.toFixed(4)} SOL total
   Realized: ${realized >= 0 ? '+' : ''}${realized.toFixed(4)} SOL
   Unrealized: ${unrealized >= 0 ? '+' : ''}${unrealized.toFixed(4)} SOL
   Record: ${pnlSummary.performance.wins}W/${pnlSummary.performance.losses}L`;
  }

  /**
   * Generate overview coaching
   */
  generateOverviewCoaching(trade, activeTrades, pnlSummary) {
    if (activeTrades.length === 0) {
      return `No active positions. Session P/L: ${pnlSummary.pnl.realizedSOL >= 0 ? '+' : ''}${pnlSummary.pnl.realizedSOL.toFixed(4)} SOL realized.`;
    }

    // Quick status of each position
    const statuses = activeTrades.map(t => {
      const pnl = t.unrealizedPnLPercent;
      const emoji = pnl >= 50 ? '🚀' : pnl >= 20 ? '💚' : pnl >= 0 ? '📊' : pnl >= -20 ? '⚠️' : '🔴';
      return `${emoji} ${t.tokenName}: ${pnl >= 0 ? '+' : ''}${pnl.toFixed(1)}%`;
    });

    return `${activeTrades.length} Active Positions:
${statuses.join('\n')}

Total: ${pnlSummary.pnl.totalSOL >= 0 ? '+' : ''}${pnlSummary.pnl.totalSOL.toFixed(4)} SOL`;
  }

  /**
   * Broadcast coaching to dashboard
   */
  broadcastCoaching(trade, coaching, message) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('coaching_message', {
        tradeId: trade.id,
        mintAddress: trade.mintAddress,
        tokenName: trade.tokenName,
        type: coaching.type,
        level: coaching.level,
        severity: coaching.severity,
        suggestion: coaching.suggestion,
        message,
        currentPnL: trade.unrealizedPnLPercent,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Clean up state for closed trade
   */
  cleanupTrade(mintAddress) {
    this.coachingState.delete(mintAddress);
  }
}

// Export singleton
export const tradingCoach = new TradingCoach();
export default tradingCoach;
