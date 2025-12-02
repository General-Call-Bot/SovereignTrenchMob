/**
 * Paper Executor - Simulated Trade Execution for Autonomous Trading
 *
 * Simulates realistic trade execution with:
 * - Variable slippage based on order size and liquidity
 * - Execution delays (2-4 seconds)
 * - Simulated fees (0.5%)
 * - Virtual portfolio tracking
 *
 * Used by executionRouter.js for paper/shadow mode trading
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import db from '../database/connection.js';
import config from '../config.js';
import { positionPriceFeed } from './positionPriceFeed.js';
import { tradeOutcomeTracker } from '../learning/tradeOutcomeTracker.js';
import { creatorTracker } from '../learning/creatorTracker.js';

class PaperExecutor {
  constructor() {
    this.virtualPortfolio = {
      balanceSOL: config.autonomous?.paperStartingBalance || 2.0,
      positions: new Map(), // mintAddress -> position
      tradeHistory: [],     // All paper trades
      stats: {
        totalTrades: 0,
        wins: 0,
        losses: 0,
        totalPnLSOL: 0,
        totalPnLPercent: 0,
        largestWin: 0,
        largestLoss: 0,
        avgHoldTimeMs: 0,
        profitFactor: 0,
        maxDrawdown: 0,
        currentDrawdown: 0,
        peakBalance: config.autonomous?.paperStartingBalance || 2.0,
        startTime: Date.now()
      }
    };

    this.initialBalance = this.virtualPortfolio.balanceSOL;

    // Simulation settings
    this.settings = {
      baseSlippageMin: 0.005,   // 0.5% minimum slippage
      baseSlippageMax: 0.015,  // 1.5% maximum slippage
      lowLiquidityThreshold: 50, // SOL mcap below this = low liquidity
      largeOrderThreshold: 1.0,  // SOL amount above this = large order
      executionDelayMin: 2000,   // 2 seconds minimum
      executionDelayMax: 4000,   // 4 seconds maximum
      feePercent: 0.005          // 0.5% fee per trade
    };

    logInfo('Paper Executor initialized');
  }

  /**
   * Calculate realistic slippage based on order size and market conditions
   * @param {number} amountSOL - Order size in SOL
   * @param {number} mcapSOL - Market cap in SOL (liquidity proxy)
   * @param {string} side - 'buy' or 'sell'
   * @returns {number} Slippage multiplier (e.g., 1.012 = 1.2% slippage)
   */
  calculateSlippage(amountSOL, mcapSOL, side = 'buy') {
    // Base slippage: random between 0.5% and 1.5%
    const baseSlippage = this.settings.baseSlippageMin +
      (Math.random() * (this.settings.baseSlippageMax - this.settings.baseSlippageMin));

    let additionalSlippage = 0;

    // Add 0.5% if low liquidity (mcap < 50 SOL)
    if (mcapSOL < this.settings.lowLiquidityThreshold) {
      additionalSlippage += 0.005;
    }

    // Add 0.5% if large order (> 1 SOL)
    if (amountSOL > this.settings.largeOrderThreshold) {
      additionalSlippage += 0.005;
    }

    // Add extra slippage for very large orders relative to mcap
    const orderToMcapRatio = amountSOL / (mcapSOL || 1);
    if (orderToMcapRatio > 0.01) { // Order is >1% of mcap
      additionalSlippage += orderToMcapRatio * 0.5; // Scale additional slippage
    }

    const totalSlippage = baseSlippage + additionalSlippage;

    // Slippage is always against you:
    // - Buy: price goes up (multiply by 1 + slippage)
    // - Sell: price goes down (multiply by 1 - slippage)
    return side === 'buy' ? (1 + totalSlippage) : (1 - totalSlippage);
  }

  /**
   * Simulate execution delay
   * @returns {Promise<number>} Delay in milliseconds
   */
  async simulateExecutionDelay() {
    const delay = this.settings.executionDelayMin +
      Math.random() * (this.settings.executionDelayMax - this.settings.executionDelayMin);

    await new Promise(resolve => setTimeout(resolve, delay));
    return Math.round(delay);
  }

  /**
   * Execute a paper buy
   * @param {string} mintAddress - Token mint address
   * @param {number} amountSOL - Amount of SOL to spend
   * @param {number} currentPrice - Current token price in USD
   * @param {Object} tokenData - Token metadata from alert card
   * @returns {Object} Execution result
   */
  async executeBuy(mintAddress, amountSOL, currentPrice, tokenData) {
    try {
      // Validate balance
      if (amountSOL > this.virtualPortfolio.balanceSOL) {
        return {
          success: false,
          error: `Insufficient balance. Have: ${this.virtualPortfolio.balanceSOL.toFixed(4)} SOL, Need: ${amountSOL.toFixed(4)} SOL`
        };
      }

      // Check if already have position
      if (this.virtualPortfolio.positions.has(mintAddress)) {
        return {
          success: false,
          error: 'Already have a position in this token'
        };
      }

      // Simulate execution delay
      const executionTimeMs = await this.simulateExecutionDelay();

      // Calculate slippage
      const mcapSOL = tokenData.marketCapSOL || tokenData.mcap || 100;
      const slippageMultiplier = this.calculateSlippage(amountSOL, mcapSOL, 'buy');
      const fillPrice = currentPrice * slippageMultiplier;
      const slippagePercent = (slippageMultiplier - 1) * 100;

      // Calculate fee
      const fee = amountSOL * this.settings.feePercent;
      const netAmountSOL = amountSOL - fee;

      // Calculate tokens received (using fill price)
      // Assuming currentPrice is in USD, we need priceSOL for token calculation
      const priceSOL = tokenData.priceSOL || (currentPrice / (tokenData.solPriceUSD || 200));
      const fillPriceSOL = priceSOL * slippageMultiplier;
      const tokensReceived = netAmountSOL / fillPriceSOL;

      // Create position
      const position = {
        mintAddress,
        tokenName: tokenData.tokenName || tokenData.name || 'Unknown',
        tokenSymbol: tokenData.tokenSymbol || tokenData.symbol || '???',
        entryPrice: fillPrice,
        entryPriceSOL: fillPriceSOL,
        currentPrice: fillPrice,
        currentPriceSOL: fillPriceSOL,
        amountSOL: netAmountSOL,
        tokensHeld: tokensReceived,
        entryTime: Date.now(),
        entryMcap: mcapSOL,
        compositeScore: tokenData.compositeScore || 0,
        metaTrend: tokenData.metaTrend || null,
        pnlPercent: 0,
        pnlSOL: 0,
        highPrice: fillPrice,
        highPriceSOL: fillPriceSOL,
        highPnlPercent: 0,
        drawdownFromHigh: 0,
        takeProfitHits: [],
        partialSells: [],
        consecutiveSells: 0,
        lastSellTime: null,
        // Capture velocity and holder data from alert card
        velocity: tokenData.txVelocity || tokenData.velocity || 0,
        holders: tokenData.holderCount || tokenData.holders || 0,
        // Track creator for learning system
        creatorAddress: tokenData.creatorAddress || tokenData.creator || tokenData.creator_address || null,
        // Track for UI display
        source: 'paper',
        type: 'paper'
      };

      // Deduct from balance
      this.virtualPortfolio.balanceSOL -= amountSOL;

      // Store position
      this.virtualPortfolio.positions.set(mintAddress, position);

      // Start tracking price for this position (prevents price blindness after alert expiry)
      positionPriceFeed.startTracking(mintAddress, fillPrice, fillPriceSOL, {
        tokenName: position.tokenName,
        tokenSymbol: position.tokenSymbol
      });

      // Create trade record
      const trade = {
        id: `paper_buy_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        mintAddress,
        tokenName: position.tokenName,
        action: 'BUY',
        amountSOL,
        fillPrice,
        fillPriceSOL,
        tokensReceived,
        slippagePercent,
        fee,
        executionTimeMs,
        compositeScore: position.compositeScore,
        timestamp: Date.now()
      };

      this.virtualPortfolio.tradeHistory.push(trade);

      // Save to database
      await this.saveTradeToDatabase(trade);

      // Broadcast update
      this.broadcastPortfolioUpdate();

      logSuccess(`Paper BUY: ${amountSOL.toFixed(4)} SOL → ${position.tokenName} @ $${fillPrice.toFixed(8)} (slippage: ${slippagePercent.toFixed(2)}%)`);

      // Feed learning systems
      try {
        await tradeOutcomeTracker.recordEntry(
          {
            mint_address: mintAddress,
            name: position.tokenName,
            metaTrend: tokenData.metaTrend || null,
            trendStatus: tokenData.trendStatus || null,
            positionInTrend: tokenData.positionInTrend || 0,
            momentumScore: tokenData.scoreBreakdown?.momentum || 0,
            buyerComposition: tokenData.tradingIntelligence?.buyerQuality
              ? { quality: tokenData.tradingIntelligence.buyerQuality }
              : null,
            rotationCount: 0,
            marketCap: mcapSOL,
            holderCount: tokenData.holderCount || 0,
          },
          {
            score: tokenData.compositeScore || 0,
            breakdown: tokenData.scoreBreakdown || {}
          },
          fillPrice,
          Date.now()
        );
      } catch (err) {
        logWarning(`Learning system entry record failed: ${err.message}`);
      }

      return {
        success: true,
        fillPrice,
        fillPriceSOL,
        fillAmountTokens: tokensReceived,
        slippagePercent,
        fee,
        executionTimeMs,
        position,
        trade
      };

    } catch (error) {
      logError(`Paper buy failed: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  /**
   * Execute a paper sell
   * @param {string} mintAddress - Token mint address
   * @param {number} percent - Percentage of position to sell (1-100)
   * @param {number} currentPrice - Current token price in USD
   * @param {string} trigger - What triggered the sell (stop_loss, take_profit, etc.)
   * @param {number} tpLevel - Take profit level percent (optional, for tracking)
   * @returns {Object} Execution result
   */
  async executeSell(mintAddress, percent, currentPrice, trigger = 'manual', tpLevel = null) {
    try {
      const position = this.virtualPortfolio.positions.get(mintAddress);
      if (!position) {
        return {
          success: false,
          error: 'No position found for this token'
        };
      }

      if (percent < 1 || percent > 100) {
        return {
          success: false,
          error: 'Percent must be between 1 and 100'
        };
      }

      // Simulate execution delay
      const executionTimeMs = await this.simulateExecutionDelay();

      // Calculate slippage
      const mcapSOL = position.entryMcap || 100;
      const tokensToSell = position.tokensHeld * (percent / 100);
      const estimatedSOL = tokensToSell * position.currentPriceSOL;
      const slippageMultiplier = this.calculateSlippage(estimatedSOL, mcapSOL, 'sell');

      const fillPrice = currentPrice * slippageMultiplier;
      const fillPriceSOL = position.currentPriceSOL * slippageMultiplier;
      const slippagePercent = (1 - slippageMultiplier) * 100;

      // Calculate proceeds
      const grossSOL = tokensToSell * fillPriceSOL;
      const fee = grossSOL * this.settings.feePercent;
      const netSOL = grossSOL - fee;

      // Calculate P&L for this portion
      const costBasis = (position.amountSOL / position.tokensHeld) * tokensToSell;
      const pnlSOL = netSOL - costBasis;
      const pnlPercent = ((fillPriceSOL - position.entryPriceSOL) / position.entryPriceSOL) * 100;

      // Update position
      const isFullExit = percent >= 99.9;

      if (isFullExit) {
        // Full exit - close position
        this.virtualPortfolio.positions.delete(mintAddress);

        // Stop tracking price (position closed)
        positionPriceFeed.stopTracking(mintAddress);

        // Update stats
        this.updateStats(position, pnlPercent, pnlSOL);
      } else {
        // Partial exit - reduce position
        position.tokensHeld -= tokensToSell;
        position.amountSOL = position.tokensHeld * position.entryPriceSOL;
        position.partialSells.push({
          percent,
          pnlPercent,
          pnlSOL,
          timestamp: Date.now(),
          trigger,
          tpLevel
        });

        // Track which TP level was hit to prevent double-triggering
        if (trigger === 'take_profit' && tpLevel && !position.takeProfitHits.includes(tpLevel)) {
          position.takeProfitHits.push(tpLevel);
        }
      }

      // Add proceeds to balance
      this.virtualPortfolio.balanceSOL += netSOL;

      // Create trade record
      const trade = {
        id: `paper_sell_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        mintAddress,
        tokenName: position.tokenName,
        action: 'SELL',
        percent,
        tokensSold: tokensToSell,
        fillPrice,
        fillPriceSOL,
        solReceived: netSOL,
        slippagePercent,
        fee,
        pnlPercent,
        pnlSOL,
        trigger,
        executionTimeMs,
        holdTimeMs: Date.now() - position.entryTime,
        compositeScore: position.compositeScore,
        timestamp: Date.now()
      };

      this.virtualPortfolio.tradeHistory.push(trade);

      // Limit trade history in memory (keep last 100)
      if (this.virtualPortfolio.tradeHistory.length > 100) {
        this.virtualPortfolio.tradeHistory = this.virtualPortfolio.tradeHistory.slice(-100);
      }

      // Save to database
      await this.saveTradeToDatabase(trade);

      // Broadcast update
      this.broadcastPortfolioUpdate();

      const emoji = pnlPercent >= 0 ? '+' : '';
      logSuccess(`Paper SELL: ${percent}% of ${position.tokenName} @ $${fillPrice.toFixed(8)} | ${emoji}${pnlPercent.toFixed(1)}% (${emoji}${pnlSOL.toFixed(4)} SOL) [${trigger}]`);

      // Feed learning systems
      try {
        await tradeOutcomeTracker.recordExit(
          mintAddress,
          fillPrice,
          Date.now()
        );

        // Record creator outcome if available (only on full exit)
        if (isFullExit && position.creatorAddress) {
          const outcomeClass = pnlPercent >= 10 ? 'elite' :
                               pnlPercent >= 5 ? 'winner' :
                               pnlPercent < -30 ? 'rug' :
                               pnlPercent < 0 ? 'loser' : 'quick_profit';
          creatorTracker.recordOutcome(position.creatorAddress, {
            outcomeClass,
            maxGain: position.highPnlPercent || pnlPercent,
            wasWinner: pnlPercent >= 5,
            wasRug: pnlPercent < -30
          });
        }
      } catch (err) {
        logWarning(`Learning system exit record failed: ${err.message}`);
      }

      return {
        success: true,
        fillPrice,
        fillPriceSOL,
        solReceived: netSOL,
        slippagePercent,
        fee,
        pnlPercent,
        pnlSOL,
        executionTimeMs,
        isFullExit,
        trade
      };

    } catch (error) {
      logError(`Paper sell failed: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  /**
   * Update position with new price data
   * @param {string} mintAddress - Token mint address
   * @param {number} newPrice - New price in USD
   * @param {number} newPriceSOL - New price in SOL
   * @param {Object} extraData - Optional extra data (velocity, holders) from alert
   */
  updatePositionPrice(mintAddress, newPrice, newPriceSOL, extraData = {}) {
    const position = this.virtualPortfolio.positions.get(mintAddress);
    if (!position) return null;

    position.currentPrice = newPrice;
    position.currentPriceSOL = newPriceSOL || position.currentPriceSOL;

    // Calculate P&L
    position.pnlPercent = ((position.currentPriceSOL - position.entryPriceSOL) / position.entryPriceSOL) * 100;
    position.pnlSOL = position.tokensHeld * (position.currentPriceSOL - position.entryPriceSOL);

    // Track high water mark for price
    if (position.currentPriceSOL > position.highPriceSOL) {
      position.highPriceSOL = position.currentPriceSOL;
      position.highPrice = position.currentPrice;
    }

    // Track high water mark for P&L (used for momentum dying detection)
    if (position.pnlPercent > (position.highPnlPercent || 0)) {
      position.highPnlPercent = position.pnlPercent;
    }

    // Calculate drawdown from high
    position.drawdownFromHigh = ((position.currentPriceSOL - position.highPriceSOL) / position.highPriceSOL) * 100;

    // Update velocity and holders if provided
    if (extraData.velocity !== undefined) {
      position.velocity = extraData.velocity;
    }
    if (extraData.holders !== undefined) {
      position.holders = extraData.holders;
    }

    // VALVE SWITCH: Broadcast position update to dashboard (real-time P&L)
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('position_update', {
        mintAddress,
        position: {
          ...position,
          highPnl: position.highPnlPercent || 0,
          drawdownPercent: Math.abs(position.drawdownFromHigh || 0),
          currentVelocity: position.velocity || 0,
          currentHolders: position.holders || 0,
          unrealizedPnLSOL: position.pnlSOL || 0,
          holdTimeMs: Date.now() - (position.entryTime || Date.now())
        },
        timestamp: Date.now()
      });
    }

    return position;
  }

  /**
   * Update portfolio statistics after closing a trade
   */
  updateStats(position, pnlPercent, pnlSOL) {
    const stats = this.virtualPortfolio.stats;

    stats.totalTrades++;

    if (pnlPercent >= 0) {
      stats.wins++;
      if (pnlPercent > stats.largestWin) {
        stats.largestWin = pnlPercent;
      }
    } else {
      stats.losses++;
      if (pnlPercent < stats.largestLoss) {
        stats.largestLoss = pnlPercent;
      }
    }

    stats.totalPnLSOL += pnlSOL;
    stats.totalPnLPercent = ((this.virtualPortfolio.balanceSOL - this.initialBalance) / this.initialBalance) * 100;

    // Update peak balance and drawdown
    if (this.virtualPortfolio.balanceSOL > stats.peakBalance) {
      stats.peakBalance = this.virtualPortfolio.balanceSOL;
    }
    stats.currentDrawdown = ((stats.peakBalance - this.virtualPortfolio.balanceSOL) / stats.peakBalance) * 100;
    if (stats.currentDrawdown > stats.maxDrawdown) {
      stats.maxDrawdown = stats.currentDrawdown;
    }

    // Calculate profit factor
    const winningTrades = this.virtualPortfolio.tradeHistory.filter(t => t.action === 'SELL' && t.pnlSOL > 0);
    const losingTrades = this.virtualPortfolio.tradeHistory.filter(t => t.action === 'SELL' && t.pnlSOL < 0);
    const totalWins = winningTrades.reduce((sum, t) => sum + t.pnlSOL, 0);
    const totalLosses = Math.abs(losingTrades.reduce((sum, t) => sum + t.pnlSOL, 0));
    stats.profitFactor = totalLosses > 0 ? totalWins / totalLosses : totalWins > 0 ? Infinity : 0;

    // Calculate average hold time
    const closedTrades = this.virtualPortfolio.tradeHistory.filter(t => t.action === 'SELL' && t.holdTimeMs);
    if (closedTrades.length > 0) {
      stats.avgHoldTimeMs = closedTrades.reduce((sum, t) => sum + t.holdTimeMs, 0) / closedTrades.length;
    }
  }

  /**
   * Save trade to database
   * @param {Object} trade - Trade record
   * @param {number} userId - Optional user ID for multi-user isolation
   */
  async saveTradeToDatabase(trade, userId = null) {
    try {
      await db.query(
        `INSERT INTO paper_trades (
          id, mint_address, token_name, action, amount_sol,
          fill_price, slippage_percent, fee_sol, pnl_percent, pnl_sol,
          decision_reasoning, decision_confidence, composite_score,
          trigger, execution_time_ms, user_id, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())`,
        [
          trade.id,
          trade.mintAddress,
          trade.tokenName,
          trade.action,
          trade.amountSOL || trade.solReceived,
          trade.fillPrice,
          trade.slippagePercent,
          trade.fee,
          trade.pnlPercent || null,
          trade.pnlSOL || null,
          trade.reasoning || null,
          trade.confidence || null,
          trade.compositeScore || null,
          trade.trigger || null,
          trade.executionTimeMs,
          userId
        ]
      );
    } catch (error) {
      // Table might not exist yet
      logWarning(`Could not save paper trade: ${error.message}`);
    }
  }

  /**
   * Broadcast portfolio update to dashboard
   * Maps position fields to frontend-expected names
   */
  broadcastPortfolioUpdate() {
    if (dashboardWebSocket) {
      // Map positions to frontend-compatible format with field aliases
      const formattedPositions = Array.from(this.virtualPortfolio.positions.values()).map(pos => ({
        // Spread original position data
        ...pos,
        // Add frontend-expected field name aliases
        highPnl: pos.highPnlPercent || 0,
        drawdownPercent: Math.abs(pos.drawdownFromHigh || 0),
        currentVelocity: pos.velocity || 0,
        currentHolders: pos.holders || 0,
        unrealizedPnLSOL: pos.pnlSOL || 0,
        holdTimeMs: Date.now() - (pos.entryTime || Date.now()),
        // Ensure source/type are set
        source: pos.source || 'paper',
        type: pos.type || 'paper'
      }));

      dashboardWebSocket.broadcast('paper_portfolio_update', {
        balance: this.virtualPortfolio.balanceSOL,
        positions: formattedPositions,
        stats: this.getStats(),
        tradeHistory: this.getTradeHistory(20), // Last 20 trades for UI
        timestamp: Date.now()
      });
    }
  }

  // === Portfolio Access Methods ===

  getPosition(mintAddress) {
    return this.virtualPortfolio.positions.get(mintAddress) || null;
  }

  getPositions() {
    return this.virtualPortfolio.positions;
  }

  getPortfolio() {
    return {
      balanceSOL: this.virtualPortfolio.balanceSOL,
      initialBalance: this.initialBalance,
      positions: Array.from(this.virtualPortfolio.positions.values()),
      positionCount: this.virtualPortfolio.positions.size,
      stats: this.getStats()
    };
  }

  getStats() {
    const stats = this.virtualPortfolio.stats;
    const openPositions = this.virtualPortfolio.positions.size;

    // Count ALL SELL actions in trade history (includes partials)
    const allSells = this.virtualPortfolio.tradeHistory.filter(t => t.action === 'SELL');
    const closedTrades = allSells.length;

    // Count wins/losses from all sells (including partials)
    const wins = allSells.filter(t => (t.pnlPercent || 0) >= 0).length;
    const losses = allSells.filter(t => (t.pnlPercent || 0) < 0).length;

    const winRate = closedTrades > 0 ? (wins / closedTrades) * 100 : 0;
    const daysActive = (Date.now() - stats.startTime) / (1000 * 60 * 60 * 24);

    return {
      balance: this.virtualPortfolio.balanceSOL,
      initialBalance: this.initialBalance,
      totalPnLSOL: stats.totalPnLSOL,
      totalPnLPercent: stats.totalPnLPercent,
      // Trade counts - now includes partial sells
      openPositions: openPositions,
      closedTrades: closedTrades,  // All sells including partials
      totalTrades: openPositions + closedTrades,
      wins: wins,
      losses: losses,
      winRate: winRate.toFixed(1),
      winRateNum: winRate,
      profitFactor: stats.profitFactor,
      largestWin: stats.largestWin,
      largestLoss: stats.largestLoss,
      maxDrawdown: stats.maxDrawdown,
      currentDrawdown: stats.currentDrawdown,
      avgHoldTimeMs: stats.avgHoldTimeMs,
      avgHoldTimeMin: (stats.avgHoldTimeMs / 60000).toFixed(1),
      daysActive: daysActive.toFixed(1),
      startTime: stats.startTime
    };
  }

  getTradeHistory(limit = 50) {
    return this.virtualPortfolio.tradeHistory.slice(-limit);
  }

  /**
   * Reset to initial state
   * @param {number} startingBalance - New starting balance
   */
  reset(startingBalance) {
    const balance = startingBalance || config.autonomous?.paperStartingBalance || 2.0;

    this.virtualPortfolio = {
      balanceSOL: balance,
      positions: new Map(),
      tradeHistory: [],
      stats: {
        totalTrades: 0,
        wins: 0,
        losses: 0,
        totalPnLSOL: 0,
        totalPnLPercent: 0,
        largestWin: 0,
        largestLoss: 0,
        avgHoldTimeMs: 0,
        profitFactor: 0,
        maxDrawdown: 0,
        currentDrawdown: 0,
        peakBalance: balance,
        startTime: Date.now()
      }
    };

    this.initialBalance = balance;

    logSuccess(`Paper Executor reset with ${balance} SOL`);
    this.broadcastPortfolioUpdate();
  }

  /**
   * Initialize paper executor - load trade history from database
   */
  async init() {
    await this.loadTradeHistory();
  }

  /**
   * Load trade history from database on startup
   * @param {number} userId - Optional user ID to filter by (null = system trades)
   */
  async loadTradeHistory(userId = null) {
    try {
      let queryText;
      let params;

      if (userId !== null) {
        // Load trades for specific user
        queryText = `
          SELECT * FROM paper_trades
          WHERE user_id = $1
          ORDER BY created_at DESC
          LIMIT 100
        `;
        params = [userId];
      } else {
        // Load system trades (null user_id) for autonomous trader
        queryText = `
          SELECT * FROM paper_trades
          WHERE user_id IS NULL
          ORDER BY created_at DESC
          LIMIT 100
        `;
        params = [];
      }

      const result = await db.query(queryText, params);

      if (result.rows && result.rows.length > 0) {
        this.virtualPortfolio.tradeHistory = result.rows.map(t => ({
          id: t.id,
          mintAddress: t.mint_address,
          tokenName: t.token_name,
          action: t.action,
          amountSOL: parseFloat(t.amount_sol) || 0,
          fillPrice: parseFloat(t.fill_price) || 0,
          slippagePercent: parseFloat(t.slippage_percent) || 0,
          fee: parseFloat(t.fee_sol) || 0,
          pnlPercent: t.pnl_percent ? parseFloat(t.pnl_percent) : null,
          pnlSOL: t.pnl_sol ? parseFloat(t.pnl_sol) : null,
          trigger: t.trigger,
          compositeScore: t.composite_score,
          userId: t.user_id,
          timestamp: new Date(t.created_at).getTime()
        })).reverse(); // Oldest first for correct order

        logInfo(`Loaded ${this.virtualPortfolio.tradeHistory.length} historical paper trades`);
      }
    } catch (err) {
      logWarning(`Failed to load trade history: ${err.message}`);
    }
  }

  /**
   * Get trade history for a specific user
   * @param {number} userId - User ID
   * @param {number} limit - Max trades to return
   * @returns {Promise<Array>} User's trade history
   */
  async getTradeHistoryForUser(userId, limit = 50) {
    try {
      const result = await db.query(
        `SELECT * FROM paper_trades
         WHERE user_id = $1
         ORDER BY created_at DESC
         LIMIT $2`,
        [userId, limit]
      );

      return result.rows.map(t => ({
        id: t.id,
        mintAddress: t.mint_address,
        tokenName: t.token_name,
        action: t.action,
        amountSOL: parseFloat(t.amount_sol) || 0,
        fillPrice: parseFloat(t.fill_price) || 0,
        slippagePercent: parseFloat(t.slippage_percent) || 0,
        fee: parseFloat(t.fee_sol) || 0,
        pnlPercent: t.pnl_percent ? parseFloat(t.pnl_percent) : null,
        pnlSOL: t.pnl_sol ? parseFloat(t.pnl_sol) : null,
        trigger: t.trigger,
        compositeScore: t.composite_score,
        timestamp: new Date(t.created_at).getTime()
      }));
    } catch (err) {
      logWarning(`Failed to get user trade history: ${err.message}`);
      return [];
    }
  }
}

// Singleton instance
export const paperExecutor = new PaperExecutor();
export default paperExecutor;
