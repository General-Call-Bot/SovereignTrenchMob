/**
 * Paper Trader - Simulated trading for testing strategies
 * Uses real-time trade streaming data for realistic paper trades
 * Records all trades for performance analysis
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { userPositionTracker } from '../learning/userPositionTracker.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import db from '../database/connection.js';
import crypto from 'crypto';

class PaperTrader {
  constructor() {
    // Paper trading state
    this.enabled = false;
    this.balance = 10; // Starting paper balance in SOL
    this.initialBalance = 10;

    // Trade history
    this.trades = [];
    this.openTrades = new Map(); // mintAddress -> trade

    // Auto-trading settings
    this.autoTradeEnabled = false;
    this.autoTradeSettings = {
      minScore: 85,           // Minimum alert score to buy
      tradeSize: 0.5,         // SOL per trade
      maxOpenTrades: 3,       // Maximum concurrent positions
      autoSellOnProfit: 50,   // Auto-sell at +50%
      autoSellOnLoss: -30,    // Auto-sell at -30%
      autoSellOnRug: true     // Auto-sell on rug detection
    };

    // Statistics
    this.stats = {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      totalPnlSOL: 0,
      totalPnlPercent: 0,
      largestWin: 0,
      largestLoss: 0,
      avgHoldTime: 0
    };

    logInfo('📝 Paper Trader initialized');
  }

  /**
   * Generate unique trade ID
   */
  generateId() {
    return 'paper_' + crypto.randomBytes(6).toString('hex');
  }

  /**
   * Enable paper trading mode
   */
  enable(startingBalance = 10) {
    this.enabled = true;
    this.balance = startingBalance;
    this.initialBalance = startingBalance;
    logSuccess(`📝 Paper trading ENABLED with ${startingBalance} SOL`);
    this.broadcastStatus();
  }

  /**
   * Disable paper trading mode
   */
  disable() {
    this.enabled = false;
    logInfo('📝 Paper trading DISABLED');
    this.broadcastStatus();
  }

  /**
   * Execute a paper buy
   * @param {string} mintAddress - Token mint address
   * @param {number} solAmount - Amount in SOL to invest
   * @param {Object} tokenData - Token data from alert card
   */
  async executePaperBuy(mintAddress, solAmount, tokenData) {
    if (!this.enabled) {
      throw new Error('Paper trading is not enabled');
    }

    if (solAmount > this.balance) {
      throw new Error(`Insufficient paper balance. Have: ${this.balance.toFixed(2)} SOL, Need: ${solAmount.toFixed(2)} SOL`);
    }

    if (this.openTrades.has(mintAddress)) {
      throw new Error('Already have a paper position in this token');
    }

    const trade = {
      id: this.generateId(),
      type: 'PAPER',
      mintAddress,
      tokenName: tokenData.tokenName || tokenData.name || 'Unknown',
      tokenSymbol: tokenData.tokenSymbol || tokenData.symbol || '???',
      solAmount,
      entryPrice: tokenData.currentPrice || tokenData.priceUSD || 0,
      entryMcap: tokenData.marketCapSOL || tokenData.marketCap || 0,
      entryScore: tokenData.compositeScore || 0,
      metaTrend: tokenData.metaTrend || null,
      timestamp: Date.now(),
      status: 'OPEN',

      // Will be filled on exit
      exitPrice: null,
      exitTime: null,
      pnlPercent: null,
      pnlSOL: null,
      holdTimeMs: null,
      exitReason: null
    };

    // Deduct from balance
    this.balance -= solAmount;

    // Store trade
    this.trades.push(trade);
    this.openTrades.set(mintAddress, trade);

    // Enter real-time position tracking
    await userPositionTracker.enterPosition({
      mintAddress,
      entryPrice: trade.entryPrice,
      amount: solAmount,
      amountType: 'SOL',
      tokenData: {
        tokenName: trade.tokenName,
        tokenSymbol: trade.tokenSymbol,
        mcap: trade.entryMcap,
        metaTrend: trade.metaTrend,
        compositeScore: trade.entryScore
      }
    });

    // Broadcast update
    this.broadcastTradeUpdate(trade, 'opened');

    logSuccess(`📝 PAPER BUY: ${solAmount} SOL into ${trade.tokenName} at $${trade.entryPrice?.toFixed(8) || '?'}`);
    logInfo(`   Balance: ${this.balance.toFixed(2)} SOL remaining`);

    return trade;
  }

  /**
   * Execute a paper sell
   * @param {string} mintAddress - Token mint address
   * @param {string} reason - Reason for selling (manual, profit, loss, rug)
   */
  async executePaperSell(mintAddress, reason = 'manual') {
    if (!this.enabled) {
      throw new Error('Paper trading is not enabled');
    }

    const trade = this.openTrades.get(mintAddress);
    if (!trade) {
      throw new Error('No open paper position for this token');
    }

    // Get current position data
    const position = userPositionTracker.getPosition(mintAddress);
    if (!position) {
      throw new Error('Position data not found');
    }

    // Calculate P&L
    const exitPrice = position.currentPrice;
    const pnlPercent = ((exitPrice - trade.entryPrice) / trade.entryPrice) * 100;
    const pnlSOL = (trade.solAmount * pnlPercent) / 100;

    // Update trade record
    trade.exitPrice = exitPrice;
    trade.exitTime = Date.now();
    trade.pnlPercent = pnlPercent;
    trade.pnlSOL = pnlSOL;
    trade.holdTimeMs = trade.exitTime - trade.timestamp;
    trade.exitReason = reason;
    trade.status = 'CLOSED';

    // Add back to balance
    this.balance += trade.solAmount + pnlSOL;

    // Update statistics
    this.updateStats(trade);

    // Remove from open trades
    this.openTrades.delete(mintAddress);

    // Exit position tracking
    await userPositionTracker.exitPosition(mintAddress, exitPrice);

    // Save to database
    await this.saveTradeToDatabase(trade);

    // Broadcast update
    this.broadcastTradeUpdate(trade, 'closed');

    const emoji = pnlPercent >= 0 ? '💰' : '📉';
    const sign = pnlPercent >= 0 ? '+' : '';
    logSuccess(`📝 PAPER SELL: ${trade.tokenName} ${sign}${pnlPercent.toFixed(1)}% (${sign}${pnlSOL.toFixed(4)} SOL) - ${reason}`);
    logInfo(`   Balance: ${this.balance.toFixed(2)} SOL`);

    return trade;
  }

  /**
   * Check if should auto-trade on alert
   * @param {Object} alertCard - Alert card data
   */
  async checkAutoTrade(alertCard) {
    if (!this.enabled || !this.autoTradeEnabled) return;

    // Check if meets criteria
    if (alertCard.compositeScore < this.autoTradeSettings.minScore) return;
    if (this.openTrades.size >= this.autoTradeSettings.maxOpenTrades) return;
    if (this.openTrades.has(alertCard.mintAddress)) return;
    if (this.autoTradeSettings.tradeSize > this.balance) return;

    // Check signal
    const signal = alertCard.tradingIntelligence?.signal;
    if (signal?.action !== 'BUY') return;

    // Execute paper buy
    try {
      await this.executePaperBuy(
        alertCard.mintAddress,
        this.autoTradeSettings.tradeSize,
        alertCard
      );
      logSuccess(`📝 AUTO PAPER BUY triggered by alert score ${alertCard.compositeScore}`);
    } catch (error) {
      logWarning(`Auto paper buy failed: ${error.message}`);
    }
  }

  /**
   * Check positions for auto-sell conditions
   * Called periodically or on position updates
   */
  async checkAutoSells() {
    if (!this.enabled || !this.autoTradeEnabled) return;

    for (const [mintAddress, trade] of this.openTrades) {
      const position = userPositionTracker.getPosition(mintAddress);
      if (!position) continue;

      // Check profit target
      if (position.pnlPercent >= this.autoTradeSettings.autoSellOnProfit) {
        await this.executePaperSell(mintAddress, 'profit_target');
        continue;
      }

      // Check stop loss
      if (position.pnlPercent <= this.autoTradeSettings.autoSellOnLoss) {
        await this.executePaperSell(mintAddress, 'stop_loss');
        continue;
      }

      // Check rug detection - LOOSENED to 10 consecutive sells
      if (this.autoTradeSettings.autoSellOnRug) {
        if (position.consecutiveSells >= 10 || position.pnlPercent <= -50) {
          await this.executePaperSell(mintAddress, 'rug_detected');
          continue;
        }
      }
    }
  }

  /**
   * Update statistics from closed trade
   */
  updateStats(trade) {
    this.stats.totalTrades++;

    if (trade.pnlPercent >= 0) {
      this.stats.wins++;
      if (trade.pnlPercent > this.stats.largestWin) {
        this.stats.largestWin = trade.pnlPercent;
      }
    } else {
      this.stats.losses++;
      if (trade.pnlPercent < this.stats.largestLoss) {
        this.stats.largestLoss = trade.pnlPercent;
      }
    }

    this.stats.totalPnlSOL += trade.pnlSOL;
    this.stats.totalPnlPercent = ((this.balance - this.initialBalance) / this.initialBalance) * 100;

    // Calculate average hold time
    const closedTrades = this.trades.filter(t => t.status === 'CLOSED');
    if (closedTrades.length > 0) {
      const totalHoldTime = closedTrades.reduce((sum, t) => sum + (t.holdTimeMs || 0), 0);
      this.stats.avgHoldTime = totalHoldTime / closedTrades.length;
    }
  }

  /**
   * Save trade to database
   */
  async saveTradeToDatabase(trade) {
    try {
      await db.query(
        `INSERT INTO paper_trades (
          id, mint_address, token_name, sol_amount,
          entry_price, exit_price, entry_time, exit_time,
          pnl_percent, pnl_sol, hold_time_ms, exit_reason,
          entry_score, meta_trend, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          trade.id,
          trade.mintAddress,
          trade.tokenName,
          trade.solAmount,
          trade.entryPrice,
          trade.exitPrice,
          trade.timestamp,
          trade.exitTime,
          trade.pnlPercent,
          trade.pnlSOL,
          trade.holdTimeMs,
          trade.exitReason,
          trade.entryScore,
          trade.metaTrend,
          trade.status
        ]
      );
    } catch (error) {
      logWarning(`Could not save paper trade to database: ${error.message}`);
    }
  }

  /**
   * Load trade history from database
   */
  async loadFromDatabase() {
    try {
      const result = await db.query(
        `SELECT * FROM paper_trades ORDER BY entry_time DESC LIMIT 100`
      );

      if (result.rows.length > 0) {
        logInfo(`📝 Loaded ${result.rows.length} paper trades from history`);

        // Recalculate stats
        for (const row of result.rows) {
          if (row.status === 'CLOSED') {
            const trade = {
              pnlPercent: parseFloat(row.pnl_percent),
              pnlSOL: parseFloat(row.pnl_sol),
              holdTimeMs: parseInt(row.hold_time_ms)
            };
            this.updateStats(trade);
          }
        }
      }
    } catch (error) {
      // Table might not exist
      logWarning(`Could not load paper trades: ${error.message}`);
    }
  }

  /**
   * Broadcast status update
   */
  broadcastStatus() {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('paper_trader_status', {
        enabled: this.enabled,
        balance: this.balance,
        openTrades: this.openTrades.size,
        stats: this.getStats(),
        autoTradeEnabled: this.autoTradeEnabled,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Broadcast trade update
   */
  broadcastTradeUpdate(trade, action) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('paper_trade_update', {
        action,
        trade: {
          id: trade.id,
          tokenName: trade.tokenName,
          solAmount: trade.solAmount,
          entryPrice: trade.entryPrice,
          exitPrice: trade.exitPrice,
          pnlPercent: trade.pnlPercent,
          pnlSOL: trade.pnlSOL,
          status: trade.status,
          exitReason: trade.exitReason
        },
        balance: this.balance,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Get trading statistics
   */
  getStats() {
    return {
      enabled: this.enabled,
      balance: this.balance,
      initialBalance: this.initialBalance,
      totalPnlSOL: this.stats.totalPnlSOL,
      totalPnlPercent: this.stats.totalPnlPercent,
      totalTrades: this.stats.totalTrades,
      wins: this.stats.wins,
      losses: this.stats.losses,
      winRate: this.stats.totalTrades > 0
        ? ((this.stats.wins / this.stats.totalTrades) * 100).toFixed(1)
        : '0.0',
      largestWin: this.stats.largestWin,
      largestLoss: this.stats.largestLoss,
      avgHoldTimeMs: this.stats.avgHoldTime,
      openTrades: Array.from(this.openTrades.values()).map(t => ({
        tokenName: t.tokenName,
        solAmount: t.solAmount,
        entryPrice: t.entryPrice
      })),
      autoTradeEnabled: this.autoTradeEnabled,
      autoTradeSettings: this.autoTradeSettings
    };
  }

  /**
   * Get open positions
   */
  getOpenTrades() {
    return Array.from(this.openTrades.values());
  }

  /**
   * Get trade history
   */
  getTradeHistory(limit = 50) {
    return this.trades
      .filter(t => t.status === 'CLOSED')
      .slice(-limit);
  }

  /**
   * Reset paper trading (start fresh)
   */
  reset(startingBalance = 10) {
    this.balance = startingBalance;
    this.initialBalance = startingBalance;
    this.trades = [];
    this.openTrades.clear();
    this.stats = {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      totalPnlSOL: 0,
      totalPnlPercent: 0,
      largestWin: 0,
      largestLoss: 0,
      avgHoldTime: 0
    };

    logSuccess(`📝 Paper trading RESET with ${startingBalance} SOL`);
    this.broadcastStatus();
  }

  /**
   * Update auto-trade settings
   */
  updateAutoTradeSettings(settings) {
    this.autoTradeSettings = {
      ...this.autoTradeSettings,
      ...settings
    };
    logInfo(`📝 Auto-trade settings updated`);
    this.broadcastStatus();
  }

  /**
   * Enable auto-trading
   */
  enableAutoTrade() {
    this.autoTradeEnabled = true;
    logSuccess('📝 Auto paper trading ENABLED');
    this.broadcastStatus();
  }

  /**
   * Disable auto-trading
   */
  disableAutoTrade() {
    this.autoTradeEnabled = false;
    logInfo('📝 Auto paper trading DISABLED');
    this.broadcastStatus();
  }
}

// Export singleton
export const paperTrader = new PaperTrader();
export default paperTrader;
