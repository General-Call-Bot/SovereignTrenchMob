/**
 * Trade Manager - Comprehensive P/L Tracking with Real-Time Updates
 *
 * Features:
 * - Full trade lifecycle management (entry -> partial sells -> exit)
 * - Real-time P/L calculations from trade stream
 * - Coaching trigger integration
 * - Trade history persistence
 * - Session and all-time statistics
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import db from '../database/connection.js';
import crypto from 'crypto';

class TradeManager {
  constructor() {
    // Active trades (mintAddress -> trade)
    this.activeTrades = new Map();

    // Session statistics
    this.sessionStats = {
      startTime: Date.now(),
      tradesOpened: 0,
      tradesClosed: 0,
      totalRealizedPnL: 0,
      totalUnrealizedPnL: 0,
      wins: 0,
      losses: 0,
      largestWin: 0,
      largestLoss: 0,
      bestTrade: null,
      worstTrade: null
    };

    // Coaching callbacks
    this.coachingCallbacks = [];

    // P/L thresholds for coaching triggers
    this.coachingThresholds = {
      profitTarget1: 25,      // First profit suggestion at +25%
      profitTarget2: 50,      // Strong sell suggestion at +50%
      profitTarget3: 100,     // "You're up 2x!" celebration
      stopLoss1: -15,         // First warning at -15%
      stopLoss2: -30,         // Strong exit suggestion at -30%
      stopLoss3: -50,         // Critical loss warning at -50%
      recoveryBounce: 15,     // Notify when recovering from loss
      newHigh: 10             // Notify on new high (if above previous by this %)
    };

    logInfo('💼 Trade Manager initialized');
  }

  /**
   * Generate unique trade ID
   */
  generateTradeId() {
    return 'trade_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
  }

  /**
   * Enter a new trade
   * @param {Object} params - Trade entry parameters
   */
  async enterTrade({
    mintAddress,
    tokenName,
    tokenSymbol,
    entryPrice,
    entryMcap,
    amountSOL,
    entryScore = 0,
    metaTrend = null,
    source = 'manual' // 'manual', 'paper', 'auto'
  }) {
    // Check if already in this trade
    if (this.activeTrades.has(mintAddress)) {
      // Add to existing position
      return this.addToPosition(mintAddress, amountSOL, entryPrice);
    }

    const trade = {
      id: this.generateTradeId(),
      mintAddress,
      tokenName: tokenName || 'Unknown',
      tokenSymbol: tokenSymbol || '???',

      // Entry data
      entryPrice,
      entryMcap,
      entryTime: Date.now(),
      entryAmountSOL: amountSOL,
      entryScore,
      metaTrend,
      source,

      // Position tracking
      totalBoughtSOL: amountSOL,
      totalSoldSOL: 0,
      remainingPositionSOL: amountSOL,
      initialOut: false,
      profitTakenSOL: 0,

      // Current state
      currentPrice: entryPrice,
      currentMcap: entryMcap,

      // P/L tracking
      realizedPnLSOL: 0,
      realizedPnLPercent: 0,
      unrealizedPnLSOL: 0,
      unrealizedPnLPercent: 0,

      // Performance metrics
      highestPrice: entryPrice,
      lowestPrice: entryPrice,
      maxGainPercent: 0,
      maxDrawdownPercent: 0,

      // Events log (all buys/sells)
      events: [{
        type: 'BUY',
        price: entryPrice,
        amountSOL,
        timestamp: Date.now(),
        note: `Initial entry at $${entryPrice?.toExponential(2) || '?'}`
      }],

      // Coaching log
      coachingLog: [],
      coachingTriggered: {
        profit25: false,
        profit50: false,
        profit100: false,
        loss15: false,
        loss30: false,
        loss50: false
      },

      // Status
      status: 'OPEN',
      exitPrice: null,
      exitTime: null,
      holdTimeMs: null,
      exitReason: null
    };

    // Store trade
    this.activeTrades.set(mintAddress, trade);
    this.sessionStats.tradesOpened++;

    // Save to database
    await this.saveTradeToDatabase(trade);

    // Broadcast update
    this.broadcastTradeUpdate(trade, 'opened');

    logSuccess(`💼 TRADE OPENED: ${tokenName} - ${amountSOL.toFixed(3)} SOL at $${entryPrice?.toExponential(2) || '?'}`);

    return trade;
  }

  /**
   * Add to existing position (average up/down)
   */
  async addToPosition(mintAddress, amountSOL, price) {
    const trade = this.activeTrades.get(mintAddress);
    if (!trade) {
      throw new Error('No active trade found');
    }

    // Calculate new average entry price
    const totalSOL = trade.totalBoughtSOL + amountSOL;
    const weightedOld = trade.entryPrice * trade.totalBoughtSOL;
    const weightedNew = price * amountSOL;
    trade.entryPrice = (weightedOld + weightedNew) / totalSOL;

    // Update position
    trade.totalBoughtSOL = totalSOL;
    trade.remainingPositionSOL += amountSOL;

    // Log event
    trade.events.push({
      type: 'BUY',
      price,
      amountSOL,
      timestamp: Date.now(),
      note: `Added to position - New avg: $${trade.entryPrice.toExponential(2)}`
    });

    // Update database
    await this.updateTradeInDatabase(trade);

    // Broadcast
    this.broadcastTradeUpdate(trade, 'position_added');

    logInfo(`💼 POSITION ADDED: ${trade.tokenName} +${amountSOL.toFixed(3)} SOL`);

    return trade;
  }

  /**
   * Handle real-time trade update (called from trade stream)
   * @param {string} mintAddress - Token mint address
   * @param {Object} tradeData - Trade stream data
   */
  handleRealTimeTrade(mintAddress, tradeData) {
    const trade = this.activeTrades.get(mintAddress);
    if (!trade) return;

    const previousPrice = trade.currentPrice;
    trade.currentPrice = tradeData.priceSOL || tradeData.price || trade.currentPrice;

    if (tradeData.mcap) {
      trade.currentMcap = tradeData.mcap;
    }

    // Update high/low tracking with guards
    if (trade.currentPrice > trade.highestPrice) {
      trade.highestPrice = trade.currentPrice;
      if (trade.entryPrice && trade.entryPrice > 0 && isFinite(trade.entryPrice)) {
        const gainPercent = ((trade.currentPrice - trade.entryPrice) / trade.entryPrice) * 100;
        if (isFinite(gainPercent) && gainPercent > trade.maxGainPercent) {
          trade.maxGainPercent = gainPercent;
        }
      }
    }

    if (trade.currentPrice < trade.lowestPrice) {
      trade.lowestPrice = trade.currentPrice;
      if (trade.entryPrice && trade.entryPrice > 0 && isFinite(trade.entryPrice)) {
        const drawdownPercent = ((trade.entryPrice - trade.currentPrice) / trade.entryPrice) * 100;
        if (isFinite(drawdownPercent) && drawdownPercent > trade.maxDrawdownPercent) {
          trade.maxDrawdownPercent = drawdownPercent;
        }
      }
    }

    // Calculate unrealized P/L with guards
    if (trade.entryPrice && trade.entryPrice > 0 && isFinite(trade.entryPrice)) {
      const pnlPercent = ((trade.currentPrice - trade.entryPrice) / trade.entryPrice) * 100;
      // Sanity check: cap extreme values
      if (isFinite(pnlPercent) && Math.abs(pnlPercent) <= 999999) {
        trade.unrealizedPnLPercent = pnlPercent;
        trade.unrealizedPnLSOL = (trade.remainingPositionSOL * pnlPercent) / 100;
      } else {
        logWarning(`⚠️ Invalid P/L for ${trade.tokenName}: ${pnlPercent}%`);
        trade.unrealizedPnLPercent = 0;
        trade.unrealizedPnLSOL = 0;
      }
    } else {
      trade.unrealizedPnLPercent = 0;
      trade.unrealizedPnLSOL = 0;
    }

    // Check coaching triggers
    this.checkCoachingTriggers(trade, previousPrice);

    // Update session stats
    this.updateSessionUnrealizedPnL();

    // Broadcast update
    this.broadcastPnLUpdate(trade);
  }

  /**
   * Check and trigger coaching alerts
   */
  checkCoachingTriggers(trade, previousPrice) {
    const pnl = trade.unrealizedPnLPercent;
    const coaching = [];

    // PROFIT TRIGGERS
    if (pnl >= this.coachingThresholds.profitTarget1 && !trade.coachingTriggered.profit25) {
      trade.coachingTriggered.profit25 = true;
      coaching.push({
        type: 'profit_target',
        level: 1,
        message: `💚 UP ${pnl.toFixed(1)}%! Consider taking initial profit.`,
        suggestion: 'TAKE_INITIAL',
        severity: 'positive'
      });
    }

    if (pnl >= this.coachingThresholds.profitTarget2 && !trade.coachingTriggered.profit50) {
      trade.coachingTriggered.profit50 = true;
      coaching.push({
        type: 'profit_target',
        level: 2,
        message: `🎯 UP ${pnl.toFixed(1)}%! Strong profit - secure gains!`,
        suggestion: 'SECURE_PROFITS',
        severity: 'positive'
      });
    }

    if (pnl >= this.coachingThresholds.profitTarget3 && !trade.coachingTriggered.profit100) {
      trade.coachingTriggered.profit100 = true;
      coaching.push({
        type: 'profit_target',
        level: 3,
        message: `🚀 2X ACHIEVED! ${pnl.toFixed(1)}%! Legendary move!`,
        suggestion: 'CELEBRATE',
        severity: 'positive'
      });
    }

    // LOSS TRIGGERS
    if (pnl <= this.coachingThresholds.stopLoss1 && !trade.coachingTriggered.loss15) {
      trade.coachingTriggered.loss15 = true;
      coaching.push({
        type: 'stop_loss',
        level: 1,
        message: `⚠️ DOWN ${Math.abs(pnl).toFixed(1)}%. Watch closely.`,
        suggestion: 'MONITOR',
        severity: 'warning'
      });
    }

    if (pnl <= this.coachingThresholds.stopLoss2 && !trade.coachingTriggered.loss30) {
      trade.coachingTriggered.loss30 = true;
      coaching.push({
        type: 'stop_loss',
        level: 2,
        message: `🔴 DOWN ${Math.abs(pnl).toFixed(1)}%! Consider cutting losses.`,
        suggestion: 'CUT_LOSSES',
        severity: 'warning'
      });
    }

    if (pnl <= this.coachingThresholds.stopLoss3 && !trade.coachingTriggered.loss50) {
      trade.coachingTriggered.loss50 = true;
      coaching.push({
        type: 'stop_loss',
        level: 3,
        message: `💀 DOWN ${Math.abs(pnl).toFixed(1)}%! Critical loss!`,
        suggestion: 'EXIT_NOW',
        severity: 'critical'
      });
    }

    // Log and broadcast coaching
    for (const coach of coaching) {
      trade.coachingLog.push({
        ...coach,
        pnlAtTime: pnl,
        priceAtTime: trade.currentPrice,
        timestamp: Date.now()
      });

      // Trigger coaching callback
      this.triggerCoaching(trade, coach);
    }
  }

  /**
   * Register coaching callback
   */
  onCoaching(callback) {
    this.coachingCallbacks.push(callback);
  }

  /**
   * Trigger coaching callbacks
   */
  triggerCoaching(trade, coaching) {
    for (const callback of this.coachingCallbacks) {
      try {
        callback(trade, coaching);
      } catch (error) {
        logError(`Coaching callback error: ${error.message}`);
      }
    }

    // Broadcast coaching to dashboard
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('trade_coaching', {
        tradeId: trade.id,
        mintAddress: trade.mintAddress,
        tokenName: trade.tokenName,
        coaching,
        currentPnL: trade.unrealizedPnLPercent,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Execute partial sell (take profits)
   * @param {string} mintAddress - Token mint
   * @param {number} sellPercent - Percentage of position to sell (0-100)
   * @param {number} sellPrice - Current sell price
   * @param {string} reason - Reason for sell
   */
  async partialSell(mintAddress, sellPercent, sellPrice, reason = 'manual') {
    const trade = this.activeTrades.get(mintAddress);
    if (!trade) {
      throw new Error('No active trade found');
    }

    if (sellPercent <= 0 || sellPercent > 100) {
      throw new Error('Invalid sell percentage');
    }

    // Calculate sell amount
    const sellAmountSOL = (trade.remainingPositionSOL * sellPercent) / 100;

    // Calculate P/L for this portion with guards
    let pnlPercent = 0;
    let pnlSOL = 0;
    if (trade.entryPrice && trade.entryPrice > 0 && isFinite(trade.entryPrice)) {
      pnlPercent = ((sellPrice - trade.entryPrice) / trade.entryPrice) * 100;
      if (isFinite(pnlPercent) && Math.abs(pnlPercent) <= 999999) {
        pnlSOL = (sellAmountSOL * pnlPercent) / 100;
      } else {
        logWarning(`⚠️ Invalid partial sell P/L for ${trade.tokenName}: ${pnlPercent}%`);
        pnlPercent = 0;
        pnlSOL = 0;
      }
    }

    // Update trade state
    trade.totalSoldSOL += sellAmountSOL;
    trade.remainingPositionSOL -= sellAmountSOL;
    trade.profitTakenSOL += (pnlSOL > 0 ? pnlSOL : 0);
    trade.realizedPnLSOL += pnlSOL;

    // Update realized P/L percent (weighted by sold amount)
    const totalSoldValue = trade.totalSoldSOL * trade.entryPrice;
    if (totalSoldValue > 0) {
      trade.realizedPnLPercent = (trade.realizedPnLSOL / (trade.totalSoldSOL * trade.entryPrice / 100));
    }

    // Mark initial out if first partial sell
    if (!trade.initialOut && sellPercent >= 20) {
      trade.initialOut = true;
    }

    // Log event
    trade.events.push({
      type: 'SELL',
      price: sellPrice,
      amountSOL: sellAmountSOL,
      percentSold: sellPercent,
      pnlSOL,
      pnlPercent,
      timestamp: Date.now(),
      reason,
      note: `Sold ${sellPercent}% at ${pnlPercent >= 0 ? '+' : ''}${pnlPercent.toFixed(1)}%`
    });

    // Check if fully closed
    if (trade.remainingPositionSOL <= 0.001) {
      return this.closeTrade(mintAddress, sellPrice, reason);
    }

    // Update database
    await this.updateTradeInDatabase(trade);

    // Broadcast update
    this.broadcastTradeUpdate(trade, 'partial_sell');

    const sign = pnlPercent >= 0 ? '+' : '';
    logSuccess(`💼 PARTIAL SELL: ${trade.tokenName} - ${sellPercent}% at ${sign}${pnlPercent.toFixed(1)}% (${sign}${pnlSOL.toFixed(4)} SOL)`);

    return trade;
  }

  /**
   * Close trade completely
   */
  async closeTrade(mintAddress, exitPrice, reason = 'manual') {
    const trade = this.activeTrades.get(mintAddress);
    if (!trade) {
      throw new Error('No active trade found');
    }

    // Sell remaining position
    if (trade.remainingPositionSOL > 0) {
      let pnlPercent = 0;
      let pnlSOL = 0;

      if (trade.entryPrice && trade.entryPrice > 0 && isFinite(trade.entryPrice)) {
        pnlPercent = ((exitPrice - trade.entryPrice) / trade.entryPrice) * 100;
        if (isFinite(pnlPercent) && Math.abs(pnlPercent) <= 999999) {
          pnlSOL = (trade.remainingPositionSOL * pnlPercent) / 100;
        }
      }

      trade.realizedPnLSOL += pnlSOL;
      trade.totalSoldSOL += trade.remainingPositionSOL;
      trade.remainingPositionSOL = 0;
    }

    // Calculate final P/L
    trade.exitPrice = exitPrice;
    trade.exitTime = Date.now();
    trade.holdTimeMs = trade.exitTime - trade.entryTime;
    trade.exitReason = reason;
    trade.status = 'CLOSED';

    // Final P/L is realized P/L with guards
    let finalPnLPercent = 0;
    if (trade.totalSoldSOL > 0 && trade.totalBoughtSOL > 0 && trade.entryPrice > 0 && isFinite(trade.entryPrice)) {
      finalPnLPercent = (trade.realizedPnLSOL / (trade.totalBoughtSOL * trade.entryPrice / 100));
      if (!isFinite(finalPnLPercent) || Math.abs(finalPnLPercent) > 999999) {
        finalPnLPercent = 0;
      }
    }

    trade.finalPnLSOL = trade.realizedPnLSOL;
    trade.finalPnLPercent = finalPnLPercent;

    // Clear unrealized
    trade.unrealizedPnLSOL = 0;
    trade.unrealizedPnLPercent = 0;

    // Log final event
    trade.events.push({
      type: 'CLOSE',
      price: exitPrice,
      timestamp: Date.now(),
      reason,
      finalPnLSOL: trade.finalPnLSOL,
      finalPnLPercent: trade.finalPnLPercent,
      note: `Closed trade: ${trade.finalPnLPercent >= 0 ? '+' : ''}${trade.finalPnLPercent.toFixed(1)}%`
    });

    // Update session stats
    this.sessionStats.tradesClosed++;
    this.sessionStats.totalRealizedPnL += trade.finalPnLSOL;

    if (trade.finalPnLSOL >= 0) {
      this.sessionStats.wins++;
      if (trade.finalPnLPercent > this.sessionStats.largestWin) {
        this.sessionStats.largestWin = trade.finalPnLPercent;
        this.sessionStats.bestTrade = {
          tokenName: trade.tokenName,
          pnlPercent: trade.finalPnLPercent,
          pnlSOL: trade.finalPnLSOL
        };
      }
    } else {
      this.sessionStats.losses++;
      if (trade.finalPnLPercent < this.sessionStats.largestLoss) {
        this.sessionStats.largestLoss = trade.finalPnLPercent;
        this.sessionStats.worstTrade = {
          tokenName: trade.tokenName,
          pnlPercent: trade.finalPnLPercent,
          pnlSOL: trade.finalPnLSOL
        };
      }
    }

    // Remove from active trades
    this.activeTrades.delete(mintAddress);

    // Save to database
    await this.updateTradeInDatabase(trade);

    // Broadcast update
    this.broadcastTradeUpdate(trade, 'closed');

    // Broadcast updated session stats
    this.broadcastSessionStats();

    const sign = trade.finalPnLPercent >= 0 ? '+' : '';
    const emoji = trade.finalPnLPercent >= 0 ? '💰' : '📉';
    logSuccess(`${emoji} TRADE CLOSED: ${trade.tokenName} - ${sign}${trade.finalPnLPercent.toFixed(1)}% (${sign}${trade.finalPnLSOL.toFixed(4)} SOL) - ${reason}`);

    return trade;
  }

  /**
   * Update session unrealized P/L
   */
  updateSessionUnrealizedPnL() {
    let totalUnrealized = 0;
    for (const trade of this.activeTrades.values()) {
      totalUnrealized += trade.unrealizedPnLSOL;
    }
    this.sessionStats.totalUnrealizedPnL = totalUnrealized;
  }

  /**
   * Get P/L summary
   */
  getPnLSummary() {
    // Calculate totals from active trades
    let totalUnrealizedSOL = 0;
    let totalRemainingPositionSOL = 0;

    const activeTrades = [];
    for (const trade of this.activeTrades.values()) {
      totalUnrealizedSOL += trade.unrealizedPnLSOL;
      totalRemainingPositionSOL += trade.remainingPositionSOL;

      activeTrades.push({
        id: trade.id,
        tokenName: trade.tokenName,
        tokenSymbol: trade.tokenSymbol,
        mintAddress: trade.mintAddress,
        entryPrice: trade.entryPrice,
        currentPrice: trade.currentPrice,
        remainingPositionSOL: trade.remainingPositionSOL,
        unrealizedPnLSOL: trade.unrealizedPnLSOL,
        unrealizedPnLPercent: trade.unrealizedPnLPercent,
        realizedPnLSOL: trade.realizedPnLSOL,
        initialOut: trade.initialOut,
        profitTakenSOL: trade.profitTakenSOL,
        maxGainPercent: trade.maxGainPercent,
        maxDrawdownPercent: trade.maxDrawdownPercent,
        holdTimeMs: Date.now() - trade.entryTime,
        coachingLog: trade.coachingLog.slice(-5) // Last 5 coaching messages
      });
    }

    // Calculate win rate
    const totalClosed = this.sessionStats.wins + this.sessionStats.losses;
    const winRate = totalClosed > 0 ? (this.sessionStats.wins / totalClosed) * 100 : 0;

    // Calculate total P/L (realized + unrealized)
    const totalPnLSOL = this.sessionStats.totalRealizedPnL + totalUnrealizedSOL;

    return {
      // Session summary
      session: {
        startTime: this.sessionStats.startTime,
        duration: Date.now() - this.sessionStats.startTime,
        tradesOpened: this.sessionStats.tradesOpened,
        tradesClosed: this.sessionStats.tradesClosed,
        activeTradesCount: this.activeTrades.size
      },

      // P/L summary
      pnl: {
        realizedSOL: this.sessionStats.totalRealizedPnL,
        unrealizedSOL: totalUnrealizedSOL,
        totalSOL: totalPnLSOL,
        totalRemainingPositionSOL
      },

      // Performance metrics
      performance: {
        wins: this.sessionStats.wins,
        losses: this.sessionStats.losses,
        winRate: winRate.toFixed(1),
        largestWin: this.sessionStats.largestWin,
        largestLoss: this.sessionStats.largestLoss,
        bestTrade: this.sessionStats.bestTrade,
        worstTrade: this.sessionStats.worstTrade
      },

      // Active trades detail
      activeTrades,

      timestamp: Date.now()
    };
  }

  /**
   * Get trade by mint address
   */
  getTrade(mintAddress) {
    return this.activeTrades.get(mintAddress);
  }

  /**
   * Get all active trades
   */
  getActiveTrades() {
    return Array.from(this.activeTrades.values());
  }

  /**
   * Save trade to database
   */
  async saveTradeToDatabase(trade) {
    try {
      await db.query(
        `INSERT INTO trade_history (
          id, mint_address, token_name, token_symbol,
          entry_price, entry_mcap, entry_time, entry_amount_sol, entry_score, meta_trend,
          total_bought_sol, total_sold_sol, remaining_position_sol, initial_out, profit_taken_sol,
          realized_pnl_sol, realized_pnl_percent, unrealized_pnl_sol,
          status, events, coaching_log,
          max_gain_percent, max_drawdown_percent, highest_price, lowest_price,
          created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27)`,
        [
          trade.id,
          trade.mintAddress,
          trade.tokenName,
          trade.tokenSymbol,
          trade.entryPrice,
          trade.entryMcap,
          trade.entryTime,
          trade.entryAmountSOL,
          trade.entryScore,
          trade.metaTrend,
          trade.totalBoughtSOL,
          trade.totalSoldSOL,
          trade.remainingPositionSOL,
          trade.initialOut ? 1 : 0,
          trade.profitTakenSOL,
          trade.realizedPnLSOL,
          trade.realizedPnLPercent,
          trade.unrealizedPnLSOL,
          trade.status,
          JSON.stringify(trade.events),
          JSON.stringify(trade.coachingLog),
          trade.maxGainPercent,
          trade.maxDrawdownPercent,
          trade.highestPrice,
          trade.lowestPrice,
          Date.now(),
          Date.now()
        ]
      );
    } catch (error) {
      logWarning(`Could not save trade to database: ${error.message}`);
    }
  }

  /**
   * Update trade in database
   */
  async updateTradeInDatabase(trade) {
    try {
      await db.query(
        `UPDATE trade_history SET
          total_bought_sol = $1,
          total_sold_sol = $2,
          remaining_position_sol = $3,
          initial_out = $4,
          profit_taken_sol = $5,
          exit_price = $6,
          exit_time = $7,
          realized_pnl_sol = $8,
          realized_pnl_percent = $9,
          unrealized_pnl_sol = $10,
          final_pnl_sol = $11,
          final_pnl_percent = $12,
          status = $13,
          events = $14,
          coaching_log = $15,
          hold_time_ms = $16,
          max_gain_percent = $17,
          max_drawdown_percent = $18,
          highest_price = $19,
          lowest_price = $20,
          updated_at = $21
        WHERE id = $22`,
        [
          trade.totalBoughtSOL,
          trade.totalSoldSOL,
          trade.remainingPositionSOL,
          trade.initialOut ? 1 : 0,
          trade.profitTakenSOL,
          trade.exitPrice,
          trade.exitTime,
          trade.realizedPnLSOL,
          trade.realizedPnLPercent,
          trade.unrealizedPnLSOL,
          trade.finalPnLSOL,
          trade.finalPnLPercent,
          trade.status,
          JSON.stringify(trade.events),
          JSON.stringify(trade.coachingLog),
          trade.holdTimeMs,
          trade.maxGainPercent,
          trade.maxDrawdownPercent,
          trade.highestPrice,
          trade.lowestPrice,
          Date.now(),
          trade.id
        ]
      );
    } catch (error) {
      logWarning(`Could not update trade in database: ${error.message}`);
    }
  }

  /**
   * Load trade history from database
   */
  async loadTradeHistory(limit = 50) {
    try {
      const result = await db.query(
        `SELECT * FROM trade_history
         WHERE status = 'CLOSED'
         ORDER BY exit_time DESC
         LIMIT $1`,
        [limit]
      );

      return result.rows.map(row => ({
        id: row.id,
        tokenName: row.token_name,
        tokenSymbol: row.token_symbol,
        mintAddress: row.mint_address,
        entryPrice: parseFloat(row.entry_price),
        exitPrice: parseFloat(row.exit_price),
        entryTime: parseInt(row.entry_time),
        exitTime: parseInt(row.exit_time),
        totalBoughtSOL: parseFloat(row.total_bought_sol),
        totalSoldSOL: parseFloat(row.total_sold_sol),
        finalPnLSOL: parseFloat(row.final_pnl_sol),
        finalPnLPercent: parseFloat(row.final_pnl_percent),
        holdTimeMs: parseInt(row.hold_time_ms),
        maxGainPercent: parseFloat(row.max_gain_percent),
        maxDrawdownPercent: parseFloat(row.max_drawdown_percent),
        entryScore: parseInt(row.entry_score),
        metaTrend: row.meta_trend,
        events: JSON.parse(row.events || '[]'),
        coachingLog: JSON.parse(row.coaching_log || '[]')
      }));
    } catch (error) {
      logWarning(`Could not load trade history: ${error.message}`);
      return [];
    }
  }

  /**
   * Get historical statistics
   */
  async getHistoricalStats() {
    try {
      const result = await db.query(`
        SELECT
          COUNT(*) as total_trades,
          SUM(CASE WHEN final_pnl_sol > 0 THEN 1 ELSE 0 END) as wins,
          SUM(CASE WHEN final_pnl_sol <= 0 THEN 1 ELSE 0 END) as losses,
          SUM(final_pnl_sol) as total_pnl_sol,
          AVG(final_pnl_percent) as avg_pnl_percent,
          MAX(final_pnl_percent) as best_trade_percent,
          MIN(final_pnl_percent) as worst_trade_percent,
          AVG(hold_time_ms) as avg_hold_time
        FROM trade_history
        WHERE status = 'CLOSED'
      `);

      const stats = result.rows[0] || {};
      const totalTrades = parseInt(stats.total_trades) || 0;
      const wins = parseInt(stats.wins) || 0;

      return {
        totalTrades,
        wins,
        losses: parseInt(stats.losses) || 0,
        winRate: totalTrades > 0 ? ((wins / totalTrades) * 100).toFixed(1) : '0.0',
        totalPnLSOL: parseFloat(stats.total_pnl_sol) || 0,
        avgPnLPercent: parseFloat(stats.avg_pnl_percent) || 0,
        bestTradePercent: parseFloat(stats.best_trade_percent) || 0,
        worstTradePercent: parseFloat(stats.worst_trade_percent) || 0,
        avgHoldTimeMs: parseFloat(stats.avg_hold_time) || 0
      };
    } catch (error) {
      logWarning(`Could not load historical stats: ${error.message}`);
      return {
        totalTrades: 0,
        wins: 0,
        losses: 0,
        winRate: '0.0',
        totalPnLSOL: 0,
        avgPnLPercent: 0,
        bestTradePercent: 0,
        worstTradePercent: 0,
        avgHoldTimeMs: 0
      };
    }
  }

  /**
   * Broadcast trade update to dashboard
   */
  broadcastTradeUpdate(trade, action) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('trade_update', {
        action,
        trade: {
          id: trade.id,
          tokenName: trade.tokenName,
          tokenSymbol: trade.tokenSymbol,
          mintAddress: trade.mintAddress,
          status: trade.status,
          entryPrice: trade.entryPrice,
          currentPrice: trade.currentPrice,
          exitPrice: trade.exitPrice,
          remainingPositionSOL: trade.remainingPositionSOL,
          realizedPnLSOL: trade.realizedPnLSOL,
          realizedPnLPercent: trade.realizedPnLPercent,
          unrealizedPnLSOL: trade.unrealizedPnLSOL,
          unrealizedPnLPercent: trade.unrealizedPnLPercent,
          finalPnLSOL: trade.finalPnLSOL,
          finalPnLPercent: trade.finalPnLPercent,
          initialOut: trade.initialOut,
          profitTakenSOL: trade.profitTakenSOL,
          exitReason: trade.exitReason
        },
        timestamp: Date.now()
      });
    }
  }

  /**
   * Broadcast P/L update (frequent, real-time)
   */
  broadcastPnLUpdate(trade) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('pnl_update', {
        mintAddress: trade.mintAddress,
        tokenName: trade.tokenName,
        currentPrice: trade.currentPrice,
        unrealizedPnLSOL: trade.unrealizedPnLSOL,
        unrealizedPnLPercent: trade.unrealizedPnLPercent,
        realizedPnLSOL: trade.realizedPnLSOL,
        maxGainPercent: trade.maxGainPercent,
        maxDrawdownPercent: trade.maxDrawdownPercent,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Broadcast session stats
   */
  broadcastSessionStats() {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('session_stats', this.getPnLSummary());
    }
  }

  /**
   * Reset session (keeps historical data)
   */
  resetSession() {
    this.activeTrades.clear();
    this.sessionStats = {
      startTime: Date.now(),
      tradesOpened: 0,
      tradesClosed: 0,
      totalRealizedPnL: 0,
      totalUnrealizedPnL: 0,
      wins: 0,
      losses: 0,
      largestWin: 0,
      largestLoss: 0,
      bestTrade: null,
      worstTrade: null
    };

    logInfo('💼 Trade Manager session reset');
    this.broadcastSessionStats();
  }
}

// Export singleton
export const tradeManager = new TradeManager();
export default tradeManager;
