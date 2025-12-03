/**
 * User Position Tracker - REAL-TIME position monitoring via WebSocket
 * Uses trade streaming for instant rug detection - NO MORE POLLING
 * Every trade triggers an update - no 5-second delays
 */

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import { fetchBondingCurveData } from '../analysis/marketDataFetcher.js';
import { heliusClient } from '../utils/apiClients.js';
import { getSolPrice } from '../utils/freeApiClients.js';
import { outcomeTracker } from './outcomeTracker.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import { tradeStreamSocket } from '../websocket/tradeStreamSocket.js';
import db from '../database/connection.js';
import crypto from 'crypto';

class UserPositionTracker {
  constructor() {
    // Active positions: mintAddress -> position data
    this.activePositions = new Map();

    // Auto-exit callback (set externally to avoid circular deps)
    this.onPositionUpdateCallback = null;

    // Closed positions (in-memory cache)
    this.closedPositions = [];
    this.maxClosedCache = 50;

    // Position alerts queue
    this.positionAlerts = new Map(); // mintAddress -> [alerts]

    // REAL-TIME: Trade stream connected flag
    this.tradeStreamConnected = false;

    // Fallback polling (only if WebSocket fails)
    this.fallbackInterval = null;
    this.FALLBACK_INTERVAL = 30000; // 30 seconds fallback

    // Alert thresholds - INSTANT RUG DETECTION
    this.alertThresholds = {
      // Profit targets
      profitTarget1: 30,
      profitTarget2: 50,
      profitTarget3: 100,
      profitTarget4: 200,
      // Stop losses
      stopLossWarning: -10,
      stopLossAlert: -20,
      stopLossSevere: -40,
      stopLossCritical: -60,
      // Real-time rug detection
      whaleDumpSOL: 5,           // Alert on 5+ SOL sell
      massiveDumpSOL: 10,        // Critical on 10+ SOL sell
      rapidSellCount: 5,         // Alert after 5 consecutive sells
      priceCrashPercent: 15,     // Alert on 15% drop in one trade
      priceCrashCritical: 30,    // Critical on 30% drop in one trade
      drawdownPercent: 25,       // Alert on 25% drawdown from high
      // Other
      newHigh: true
    };

    // SOL price cache
    this.solPriceUSD = 0;
    this.solPriceLastFetch = 0;

    logInfo('🚀 User Position Tracker initialized (REAL-TIME trade streaming)');
  }

  /**
   * Generate unique position ID
   */
  generateId() {
    return 'pos_' + crypto.randomBytes(6).toString('hex');
  }

  /**
   * Get current SOL price (cached)
   */
  async getSolPriceUSD() {
    const now = Date.now();
    if (this.solPriceUSD > 0 && now - this.solPriceLastFetch < 60000) {
      return this.solPriceUSD;
    }

    try {
      const price = await getSolPrice();
      if (price && price > 0) {
        this.solPriceUSD = price;
        this.solPriceLastFetch = now;
        return price;
      }
    } catch (error) {
      logWarning(`Failed to fetch SOL price: ${error.message}`);
    }

    return this.solPriceUSD > 0 ? this.solPriceUSD : 200;
  }

  /**
   * Enter a new position (user clicked "I'm In This")
   * @param {Object} params - Position parameters
   * @param {string} params.mintAddress - Token mint address
   * @param {number} params.entryPrice - Entry price in USD
   * @param {number} params.amount - Amount invested (in SOL or USD)
   * @param {string} params.amountType - 'SOL' or 'USD'
   * @param {Object} params.tokenData - Optional token metadata
   */
  async enterPosition(params) {
    console.log('[DEBUG] enterPosition called with params:', JSON.stringify(params, null, 2));

    const {
      mintAddress,
      entryPrice,
      amount,
      amountType = 'SOL',
      tokenData = {},
      // Phase 5: Position type fields
      type = 'tracked',        // 'real' (bought through app) or 'tracked' (manual)
      txSignature = null,      // Transaction signature if real trade
      tokenAmount = 0          // Actual token amount if real trade
    } = params || {};

    // Ensure tokenData is a valid object (not null)
    const safeTokenData = tokenData && typeof tokenData === 'object' ? tokenData : {};
    console.log('[DEBUG] safeTokenData:', JSON.stringify(safeTokenData, null, 2));

    if (!mintAddress || !entryPrice || !amount) {
      throw new Error('Missing required fields: mintAddress, entryPrice, amount');
    }

    // Check if already in this position
    if (this.activePositions.has(mintAddress)) {
      logWarning(`Already have position in ${mintAddress.substring(0, 8)}`);
      return this.activePositions.get(mintAddress);
    }

    // Convert amount to both SOL and USD
    const solPrice = await this.getSolPriceUSD();
    let amountSOL, amountUSD;

    if (amountType === 'SOL') {
      amountSOL = amount;
      amountUSD = amount * solPrice;
    } else {
      amountUSD = amount;
      amountSOL = amount / solPrice;
    }

    const position = {
      id: this.generateId(),
      mintAddress,
      tokenName: safeTokenData.tokenName || safeTokenData.name || 'Unknown',
      tokenSymbol: safeTokenData.tokenSymbol || safeTokenData.symbol || '???',

      // Entry data
      entryPrice,
      entryPriceSOL: entryPrice / solPrice,
      entryTime: Date.now(),
      amountSOL,
      amountUSD,

      // Current state (updated REAL-TIME via trade stream)
      currentPrice: entryPrice,
      currentPriceSOL: entryPrice / solPrice,
      highPrice: entryPrice,
      lowPrice: entryPrice,

      // P&L tracking
      pnlPercent: 0,
      pnlUSD: 0,
      pnlSOL: 0,

      // Enhanced analytics during hold
      entryMcap: safeTokenData.mcap || 0,
      entryHolders: safeTokenData.holders || 0,
      currentMcap: safeTokenData.mcap || 0,
      currentHolders: safeTokenData.holders || 0,
      holdersPeak: safeTokenData.holders || 0,
      holdersLow: safeTokenData.holders || 0,

      // REAL-TIME trade tracking
      trades: [],                // All trades since entry (last 50)
      buyVolume: 0,              // Total SOL bought
      sellVolume: 0,             // Total SOL sold
      buyCount: 0,
      sellCount: 0,
      largestBuy: 0,
      largestSell: 0,
      consecutiveSells: 0,       // RUG INDICATOR - sells in a row
      lastTradeType: null,
      lastTradeTime: null,

      // Velocity tracking (calculated from trade frequency)
      entryVelocity: safeTokenData.velocity || 0,
      currentVelocity: safeTokenData.velocity || 0,
      previousVelocity: safeTokenData.velocity || 0,
      velocityTrend: 'stable',
      tradeTimestamps: [],       // For calculating velocity

      // Drawdown tracking
      drawdownPercent: 0,
      maxDrawdown: 0,

      // Metrics
      holdTimeMs: 0,
      lastUpdate: Date.now(),
      updateCount: 0,

      // Alert tracking (which alerts have been sent)
      alertsSent: {
        profit30: false,
        profit50: false,
        profit100: false,
        profit200: false,
        loss10: false,
        loss20: false,
        loss40: false,
        loss60: false,
        newHigh: false,
        drawdown25: false,
        whaleDump: false,
        massiveDump: false,
        rapidSells: false,
        priceCrash: false,
        rugAlert: false
      },

      // Position-specific alerts
      alerts: [],

      // Meta data
      metaTrend: safeTokenData.metaTrend || null,
      trendStatus: safeTokenData.trendStatus || null,
      compositeScore: safeTokenData.compositeScore || 0,

      // Streaming status
      isStreaming: false,

      // Status
      status: 'active',

      // Phase 5: Position type (real vs tracked)
      type,                     // 'real' or 'tracked'
      txSignature,              // Transaction signature if real trade
      tokenAmount               // Actual token amount if real trade
    };

    this.activePositions.set(mintAddress, position);
    this.positionAlerts.set(mintAddress, []);

    // Save to database
    await this.savePositionToDatabase(position);

    // REAL-TIME: Subscribe to trade stream for this token
    this.subscribeToTradeStream(mintAddress, position.tokenName);

    // Broadcast new position to dashboard
    this.broadcastPositionUpdate(position, 'entered');

    logSuccess(`🚀 Entered position: ${position.tokenName} at $${entryPrice.toFixed(6)} (${amountSOL.toFixed(2)} SOL) - REAL-TIME streaming active`);

    return position;
  }

  /**
   * Subscribe to real-time trade stream for a position
   */
  subscribeToTradeStream(mintAddress, tokenName) {
    // Ensure trade stream is connected
    if (!tradeStreamSocket.isConnected) {
      tradeStreamSocket.connect();
    }

    // Subscribe to trades with our callback
    tradeStreamSocket.subscribeToToken(
      mintAddress,
      (trade) => this.handleRealtimeTrade(mintAddress, trade),
      tokenName
    );

    const position = this.activePositions.get(mintAddress);
    if (position) {
      position.isStreaming = true;
    }

    logInfo(`📡 Real-time trade stream active for ${tokenName}`);
  }

  /**
   * Handle real-time trade from WebSocket - INSTANT updates
   * This is where rug detection happens
   */
  async handleRealtimeTrade(mintAddress, trade) {
    const position = this.activePositions.get(mintAddress);
    if (!position) return;

    // Handle graduation event
    if (trade.type === 'graduation') {
      this.generatePositionAlert(position, 'graduation',
        `🎓 ${position.tokenName} GRADUATED to Raydium!`, 'positive');
      return;
    }

    const solPrice = await this.getSolPriceUSD();
    const oldPrice = position.currentPrice;
    const oldPnl = position.pnlPercent;

    // UPDATE PRICE INSTANTLY
    const newPriceUSD = trade.newPrice * solPrice;
    position.currentPrice = newPriceUSD;
    position.currentPriceSOL = trade.newPrice;
    position.currentMcap = trade.newMcap;
    position.lastUpdate = Date.now();
    position.holdTimeMs = Date.now() - position.entryTime;
    position.updateCount++;

    // Store trade (keep last 50)
    position.trades.push({
      type: trade.type,
      solAmount: trade.solAmount,
      price: newPriceUSD,
      timestamp: trade.timestamp
    });
    if (position.trades.length > 50) {
      position.trades.shift();
    }

    // Track trade timestamps for velocity
    position.tradeTimestamps.push(trade.timestamp);
    if (position.tradeTimestamps.length > 20) {
      position.tradeTimestamps.shift();
    }

    // Calculate velocity (trades per minute)
    if (position.tradeTimestamps.length >= 2) {
      const first = position.tradeTimestamps[0];
      const last = position.tradeTimestamps[position.tradeTimestamps.length - 1];
      const minutes = (last - first) / 60000;
      if (minutes > 0) {
        position.previousVelocity = position.currentVelocity;
        position.currentVelocity = position.tradeTimestamps.length / minutes;
      }
    }

    // Track high/low
    if (newPriceUSD > position.highPrice) {
      const previousHigh = position.highPrice;
      position.highPrice = newPriceUSD;

      // New ATH alert (throttled)
      const holdMinutes = position.holdTimeMs / 60000;
      const pnlAtHigh = ((newPriceUSD - position.entryPrice) / position.entryPrice) * 100;
      if (holdMinutes > 1 && pnlAtHigh > 10) {
        const lastHighAlert = position.alerts.findLast(a => a.type === 'new_high');
        if (!lastHighAlert || (Date.now() - lastHighAlert.timestamp > 30000)) {
          this.generatePositionAlert(position, 'new_high',
            `📈 NEW HIGH! +${pnlAtHigh.toFixed(1)}%`, 'positive');
        }
      }
    }
    if (newPriceUSD < position.lowPrice) {
      position.lowPrice = newPriceUSD;
    }

    // Calculate P&L with guards against division by zero
    if (position.entryPrice && position.entryPrice > 0 && isFinite(position.entryPrice)) {
      position.pnlPercent = ((newPriceUSD - position.entryPrice) / position.entryPrice) * 100;
      position.pnlUSD = (newPriceUSD - position.entryPrice) * (position.amountUSD / position.entryPrice);
      position.pnlSOL = position.pnlUSD / solPrice;

      // Sanity check: cap extreme percentages that indicate calculation bugs
      if (!isFinite(position.pnlPercent) || Math.abs(position.pnlPercent) > 999999) {
        logWarning(`⚠️ Invalid P/L calculation detected for ${position.tokenName}: ${position.pnlPercent}%`);
        position.pnlPercent = 0;
        position.pnlUSD = 0;
        position.pnlSOL = 0;
      }
    } else {
      // Entry price is invalid - can't calculate P/L
      position.pnlPercent = 0;
      position.pnlUSD = 0;
      position.pnlSOL = 0;
    }

    // Calculate drawdown
    if (position.highPrice > 0) {
      position.drawdownPercent = ((position.highPrice - newPriceUSD) / position.highPrice) * 100;
      if (position.drawdownPercent > position.maxDrawdown) {
        position.maxDrawdown = position.drawdownPercent;
      }
    }

    // PROCESS TRADE TYPE
    if (trade.type === 'sell') {
      position.sellVolume += trade.solAmount;
      position.sellCount++;
      position.consecutiveSells++;
      position.lastTradeType = 'sell';
      position.lastTradeTime = trade.timestamp;

      if (trade.solAmount > position.largestSell) {
        position.largestSell = trade.solAmount;
      }

      // === INSTANT RUG DETECTION ===

      // 1. WHALE DUMP - Large single sell
      if (trade.solAmount >= this.alertThresholds.massiveDumpSOL && !position.alertsSent.massiveDump) {
        this.generatePositionAlert(position, 'massive_dump',
          `🐋💥 MASSIVE DUMP: ${trade.solAmount.toFixed(2)} SOL sold!`, 'critical');
        position.alertsSent.massiveDump = true;
        this.broadcastSound('critical');
      } else if (trade.solAmount >= this.alertThresholds.whaleDumpSOL && !position.alertsSent.whaleDump) {
        this.generatePositionAlert(position, 'whale_dump',
          `🐋 WHALE SELLING: ${trade.solAmount.toFixed(2)} SOL dumped`, 'warning');
        position.alertsSent.whaleDump = true;
      }

      // 2. RAPID CONSECUTIVE SELLS
      if (position.consecutiveSells >= this.alertThresholds.rapidSellCount && !position.alertsSent.rapidSells) {
        this.generatePositionAlert(position, 'rapid_sells',
          `🚨 RAPID SELLING: ${position.consecutiveSells} sells in a row!`, 'critical');
        position.alertsSent.rapidSells = true;
        this.broadcastSound('critical');
      }

      // 3. PRICE CRASH - Single trade crash
      const priceDropPercent = oldPrice > 0 ? ((oldPrice - newPriceUSD) / oldPrice) * 100 : 0;
      if (priceDropPercent >= this.alertThresholds.priceCrashCritical && !position.alertsSent.priceCrash) {
        this.generatePositionAlert(position, 'price_crash',
          `💥 PRICE CRASHED ${priceDropPercent.toFixed(1)}% IN ONE TRADE!`, 'critical');
        position.alertsSent.priceCrash = true;
        this.broadcastSound('critical');
      } else if (priceDropPercent >= this.alertThresholds.priceCrashPercent) {
        this.generatePositionAlert(position, 'price_drop',
          `📉 Price dropped ${priceDropPercent.toFixed(1)}% on this trade`, 'warning');
      }

    } else if (trade.type === 'buy') {
      position.buyVolume += trade.solAmount;
      position.buyCount++;
      position.consecutiveSells = 0; // Reset sell counter
      position.lastTradeType = 'buy';
      position.lastTradeTime = trade.timestamp;

      if (trade.solAmount > position.largestBuy) {
        position.largestBuy = trade.solAmount;
      }
    }

    // === P&L THRESHOLD ALERTS ===

    // Profit alerts
    if (position.pnlPercent >= 200 && !position.alertsSent.profit200) {
      this.generatePositionAlert(position, 'profit_target',
        `🌙 ${position.tokenName} 3X! +200%`, 'positive');
      position.alertsSent.profit200 = true;
      this.broadcastSound('positive');
    } else if (position.pnlPercent >= 100 && !position.alertsSent.profit100) {
      this.generatePositionAlert(position, 'profit_target',
        `🚀 DOUBLED! ${position.tokenName} +100%`, 'positive');
      position.alertsSent.profit100 = true;
      this.broadcastSound('positive');
    } else if (position.pnlPercent >= 50 && !position.alertsSent.profit50) {
      this.generatePositionAlert(position, 'profit_target',
        `💰 ${position.tokenName} UP 50%!`, 'positive');
      position.alertsSent.profit50 = true;
    } else if (position.pnlPercent >= 30 && !position.alertsSent.profit30) {
      this.generatePositionAlert(position, 'profit_target',
        `📈 ${position.tokenName} UP 30%`, 'info');
      position.alertsSent.profit30 = true;
    }

    // Loss alerts
    if (position.pnlPercent <= -60 && !position.alertsSent.loss60) {
      this.generatePositionAlert(position, 'stop_loss_critical',
        `💀 DOWN 60%! ${position.tokenName} - POSSIBLE RUG`, 'critical');
      position.alertsSent.loss60 = true;
      position.alertsSent.rugAlert = true;
      this.broadcastSound('critical');
    } else if (position.pnlPercent <= -40 && !position.alertsSent.loss40) {
      this.generatePositionAlert(position, 'stop_loss_severe',
        `🚨 DOWN 40%! ${position.tokenName} - EXIT?`, 'critical');
      position.alertsSent.loss40 = true;
      this.broadcastSound('critical');
    } else if (position.pnlPercent <= -20 && !position.alertsSent.loss20) {
      this.generatePositionAlert(position, 'stop_loss_alert',
        `⚠️ DOWN 20%! ${position.tokenName}`, 'warning');
      position.alertsSent.loss20 = true;
    } else if (position.pnlPercent <= -10 && !position.alertsSent.loss10) {
      this.generatePositionAlert(position, 'stop_loss_warning',
        `📉 DOWN 10%: ${position.tokenName}`, 'info');
      position.alertsSent.loss10 = true;
    }

    // Drawdown alert
    if (position.drawdownPercent >= this.alertThresholds.drawdownPercent && !position.alertsSent.drawdown25) {
      const highPnl = ((position.highPrice - position.entryPrice) / position.entryPrice) * 100;
      this.generatePositionAlert(position, 'drawdown',
        `📉 ${position.drawdownPercent.toFixed(0)}% DOWN from high! Was +${highPnl.toFixed(0)}%`, 'warning');
      position.alertsSent.drawdown25 = true;
    }

    // Broadcast update to frontend INSTANTLY
    this.broadcastPositionUpdate(position, 'updated');
    this.broadcastTradeUpdate(mintAddress, trade);

    // Call auto-exit callback if registered (for stop-loss, trailing stop, etc.)
    if (this.onPositionUpdateCallback) {
      try {
        await this.onPositionUpdateCallback(position);
      } catch (error) {
        logWarning(`Auto-exit callback error: ${error.message}`);
      }
    }
  }

  /**
   * Set callback for position updates (used by auto-exit manager)
   */
  setPositionUpdateCallback(callback) {
    this.onPositionUpdateCallback = callback;
    logInfo('📊 Position update callback registered');
  }

  /**
   * Update position price manually (for polling-based updates)
   * @param {string} mintAddress - Token mint address  
   * @param {number} priceUSD - New price in USD
   * @param {Object} extraData - Optional extra data (velocity, holders)
   * @returns {Object|null} Updated position or null
   */
  updatePositionPrice(mintAddress, priceUSD, extraData = {}) {
    const position = this.activePositions.get(mintAddress);
    if (!position) return null;

    const oldPrice = position.currentPrice;
    const solPrice = this.solPriceUSD || 200;

    // Update price
    position.currentPrice = priceUSD;
    position.currentPriceSOL = priceUSD / solPrice;
    position.lastUpdate = Date.now();
    position.holdTimeMs = Date.now() - position.entryTime;

    // Update extra data if provided
    if (extraData.velocity !== undefined) {
      position.currentVelocity = extraData.velocity;
    }
    if (extraData.holders !== undefined) {
      position.currentHolders = extraData.holders;
    }

    // Track high/low
    if (priceUSD > position.highPrice) {
      position.highPrice = priceUSD;
    }
    if (priceUSD < position.lowPrice) {
      position.lowPrice = priceUSD;
    }

    // Recalculate P&L
    if (position.entryPrice && position.entryPrice > 0) {
      position.pnlPercent = ((priceUSD - position.entryPrice) / position.entryPrice) * 100;
      position.pnlUSD = (priceUSD - position.entryPrice) * (position.amountUSD / position.entryPrice);
      position.pnlSOL = position.pnlUSD / solPrice;
      
      // Track high P&L
      if (position.pnlPercent > (position.highPnlPercent || 0)) {
        position.highPnlPercent = position.pnlPercent;
      }
      
      // Calculate drawdown from high
      if (position.highPnlPercent > 0 && position.pnlPercent < position.highPnlPercent) {
        position.drawdownFromHigh = position.highPnlPercent - position.pnlPercent;
      }
    }

    return position;
  }

  /**
   * Exit a position
   * @param {string} mintAddress - Token mint address
   * @param {number} exitPrice - Exit price in USD (optional, will fetch if not provided)
   */
  async exitPosition(mintAddress, exitPrice = null) {
    const position = this.activePositions.get(mintAddress);

    if (!position) {
      throw new Error(`No active position for ${mintAddress}`);
    }

    // Get current price if not provided
    if (!exitPrice) {
      const currentData = await this.fetchCurrentPrice(mintAddress);
      exitPrice = currentData?.price || position.currentPrice;
    }

    // Calculate final P&L with guards
    const solPrice = await this.getSolPriceUSD();
    let pnlPercent = 0;
    let pnlUSD = 0;
    let pnlSOL = 0;

    if (position.entryPrice && position.entryPrice > 0 && isFinite(position.entryPrice)) {
      pnlPercent = ((exitPrice - position.entryPrice) / position.entryPrice) * 100;
      pnlUSD = (exitPrice - position.entryPrice) * (position.amountUSD / position.entryPrice);
      pnlSOL = pnlUSD / solPrice;

      // Sanity check
      if (!isFinite(pnlPercent) || Math.abs(pnlPercent) > 999999) {
        logWarning(`⚠️ Invalid exit P/L for ${position.tokenName}: ${pnlPercent}%`);
        pnlPercent = 0;
        pnlUSD = 0;
        pnlSOL = 0;
      }
    }

    // Update position with exit data
    position.exitPrice = exitPrice;
    position.exitTime = Date.now();
    position.holdTimeMs = position.exitTime - position.entryTime;
    position.pnlPercent = pnlPercent;
    position.pnlUSD = pnlUSD;
    position.pnlSOL = pnlSOL;
    position.status = 'closed';

    // Record for learning system - THIS IS GOLD
    try {
      await this.recordTradeOutcome(position);
    } catch (error) {
      logWarning(`Failed to record trade outcome: ${error.message}`);
    }

    // Update database
    await this.updatePositionInDatabase(position);

    // Move to closed positions
    this.closedPositions.unshift(position);
    if (this.closedPositions.length > this.maxClosedCache) {
      this.closedPositions.pop();
    }

    // STOP real-time trade stream subscription
    tradeStreamSocket.unsubscribeFromToken(mintAddress);
    position.isStreaming = false;

    // Remove from active
    this.activePositions.delete(mintAddress);
    this.positionAlerts.delete(mintAddress);

    // Broadcast exit
    this.broadcastPositionUpdate(position, 'exited');

    // Log result
    const emoji = pnlPercent >= 0 ? '💰' : '📉';
    const sign = pnlPercent >= 0 ? '+' : '';
    logSuccess(`${emoji} Exited position: ${position.tokenName} ${sign}${pnlPercent.toFixed(1)}% (${sign}$${pnlUSD.toFixed(2)})`);

    // Stop global monitoring if no more active positions
    if (this.activePositions.size === 0) {
      this.stopMonitoring();
    }

    return position;
  }

  /**
   * Record trade outcome to learning system
   */
  async recordTradeOutcome(position) {
    // Create outcome record compatible with outcomeTracker
    const outcomeRecord = {
      alertId: position.id,
      mintAddress: position.mintAddress,
      tokenName: position.tokenName,
      alertedAt: position.entryTime,

      initial: {
        price: position.entryPrice,
        compositeScore: position.compositeScore
      },

      // Mark as user trade for special handling
      isUserTrade: true,
      entryPrice: position.entryPrice,
      exitPrice: position.exitPrice,
      holdTimeMs: position.holdTimeMs,

      // Outcomes at exit
      outcomes: {
        exit: {
          price: position.exitPrice,
          change: position.pnlPercent,
          checkedAt: position.exitTime
        }
      },

      // Final metrics
      maxGain: Math.max(0, position.pnlPercent),
      maxLoss: Math.min(0, position.pnlPercent),
      wasWinner: position.pnlPercent >= 20, // Lower threshold for user trades
      wasRug: position.pnlPercent <= -80,
      completed: true,

      // Trade data
      amountSOL: position.amountSOL,
      amountUSD: position.amountUSD,
      pnlUSD: position.pnlUSD,
      pnlSOL: position.pnlSOL
    };

    // Save to database
    try {
      await db.query(
        `INSERT INTO user_trades (
          id, mint_address, token_name, entry_time, exit_time,
          entry_price, exit_price, amount_sol, amount_usd,
          pnl_percent, pnl_usd, pnl_sol, hold_time_ms,
          meta_trend, composite_score, was_winner
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)`,
        [
          position.id,
          position.mintAddress,
          position.tokenName,
          position.entryTime,
          position.exitTime,
          position.entryPrice,
          position.exitPrice,
          position.amountSOL,
          position.amountUSD,
          position.pnlPercent,
          position.pnlUSD,
          position.pnlSOL,
          position.holdTimeMs,
          position.metaTrend,
          position.compositeScore,
          position.pnlPercent >= 20 ? 1 : 0
        ]
      );

      logInfo(`📊 Recorded user trade for learning: ${position.tokenName}`);
    } catch (error) {
      logWarning(`Could not save user trade to database: ${error.message}`);
    }
  }

  /**
   * Initialize trade stream connection (called on startup)
   */
  initializeTradeStream() {
    if (!tradeStreamSocket.isConnected) {
      tradeStreamSocket.connect();
      this.tradeStreamConnected = true;
      logSuccess('📡 Trade stream initialized for real-time position monitoring');
    }
  }

  /**
   * Start fallback monitoring (only used if WebSocket fails)
   * Real-time monitoring is done via trade stream WebSocket
   */
  startFallbackMonitoring() {
    if (this.fallbackInterval) return;

    logInfo('🔄 Starting fallback monitoring (30s intervals)');

    this.fallbackInterval = setInterval(async () => {
      // Only use fallback if trade stream is not connected
      if (!tradeStreamSocket.isConnected && this.activePositions.size > 0) {
        logWarning('📡 Trade stream down - using fallback polling');
        await this.fallbackUpdateAll();
      }
    }, this.FALLBACK_INTERVAL);
  }

  /**
   * Stop all monitoring
   */
  stopMonitoring() {
    // Unsubscribe from all trade streams
    for (const [mintAddress] of this.activePositions) {
      tradeStreamSocket.unsubscribeFromToken(mintAddress);
    }

    // Stop fallback interval
    if (this.fallbackInterval) {
      clearInterval(this.fallbackInterval);
      this.fallbackInterval = null;
    }

    logInfo('🛑 Position monitoring stopped');
  }

  /**
   * Fallback update for all positions (used when WebSocket is down)
   */
  async fallbackUpdateAll() {
    for (const [mintAddress, position] of this.activePositions) {
      try {
        const currentData = await this.fetchCurrentPrice(mintAddress);
        if (!currentData) continue;

        const solPrice = await this.getSolPriceUSD();
        position.currentPrice = currentData.price * solPrice;
        position.currentPriceSOL = currentData.price;
        position.lastUpdate = Date.now();
        position.holdTimeMs = Date.now() - position.entryTime;

        // Update P&L with guards
        if (position.entryPrice && position.entryPrice > 0 && isFinite(position.entryPrice)) {
          position.pnlPercent = ((position.currentPrice - position.entryPrice) / position.entryPrice) * 100;
          position.pnlUSD = (position.currentPrice - position.entryPrice) * (position.amountUSD / position.entryPrice);
          position.pnlSOL = position.pnlUSD / solPrice;

          // Sanity check
          if (!isFinite(position.pnlPercent) || Math.abs(position.pnlPercent) > 999999) {
            position.pnlPercent = 0;
            position.pnlUSD = 0;
            position.pnlSOL = 0;
          }
        }

        // Broadcast update
        this.broadcastPositionUpdate(position, 'updated');
      } catch (error) {
        logWarning(`Fallback update failed for ${mintAddress.substring(0, 8)}: ${error.message}`);
      }
    }
  }

  /**
   * Generate and store a position alert
   * @param {Object} position - Position object
   * @param {string} type - Alert type
   * @param {string} message - Alert message
   * @param {string} severity - 'info', 'warning', 'critical', 'positive'
   */
  generatePositionAlert(position, type, message, severity = 'info') {
    const alert = {
      type,
      severity,
      message,
      pnlPercent: position.pnlPercent,
      currentPrice: position.currentPrice,
      timestamp: Date.now()
    };

    position.alerts.unshift(alert); // Add to front

    // Keep only last 30 alerts
    if (position.alerts.length > 30) {
      position.alerts = position.alerts.slice(0, 30);
    }

    // Broadcast alert IMMEDIATELY
    this.broadcastPositionAlert(position, alert);

    // Log with appropriate emoji
    const logEmoji = severity === 'critical' ? '🚨' :
                     severity === 'warning' ? '⚠️' :
                     severity === 'positive' ? '✅' : 'ℹ️';
    logSuccess(`${logEmoji} ${message}`);

    return alert;
  }

  /**
   * Broadcast trade update to frontend
   */
  broadcastTradeUpdate(mintAddress, trade) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('trade_update', {
        mintAddress,
        trade: {
          type: trade.type,
          solAmount: trade.solAmount,
          price: trade.newPrice,
          timestamp: trade.timestamp
        },
        timestamp: Date.now()
      });
    }
  }

  /**
   * Broadcast sound alert to frontend
   */
  broadcastSound(type) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('play_sound', {
        type, // 'critical', 'warning', 'positive'
        timestamp: Date.now()
      });
    }
  }

  /**
   * Check and generate position-specific alerts (enhanced)
   */
  async checkPositionAlerts(position, previousPrice, previousVelocity) {
    const pnl = position.pnlPercent;

    // === PROFIT ALERTS ===
    if (pnl >= 30 && !position.alertsSent.profit30) {
      this.generatePositionAlert(position, 'profit_target',
        `💰 ${position.tokenName} UP 30%! Consider taking some profits`, 1);
      position.alertsSent.profit30 = true;
    }

    if (pnl >= 50 && !position.alertsSent.profit50) {
      this.generatePositionAlert(position, 'profit_target',
        `🎉 ${position.tokenName} UP 50%! Strong profit - secure gains?`, 2);
      position.alertsSent.profit50 = true;
    }

    if (pnl >= 100 && !position.alertsSent.profit100) {
      this.generatePositionAlert(position, 'profit_target',
        `🚀 ${position.tokenName} DOUBLED! +100% - trail your stop loss!`, 3);
      position.alertsSent.profit100 = true;
    }

    if (pnl >= 200 && !position.alertsSent.profit200) {
      this.generatePositionAlert(position, 'profit_target',
        `🌙 ${position.tokenName} 3X! +200% - take profits or ride to moon?`, 3);
      position.alertsSent.profit200 = true;
    }

    // === STOP LOSS ALERTS ===
    if (pnl <= -10 && !position.alertsSent.loss10) {
      this.generatePositionAlert(position, 'stop_loss_warning',
        `⚠️ ${position.tokenName} down 10% - consider stop loss`, 1);
      position.alertsSent.loss10 = true;
    }

    if (pnl <= -20 && !position.alertsSent.loss20) {
      this.generatePositionAlert(position, 'stop_loss_critical',
        `🚨 ${position.tokenName} DOWN 20%! Cut losses?`, 2);
      position.alertsSent.loss20 = true;
    }

    if (pnl <= -40 && !position.alertsSent.loss40) {
      this.generatePositionAlert(position, 'stop_loss_severe',
        `💀 ${position.tokenName} DOWN 40%! Exit immediately?`, 3);
      position.alertsSent.loss40 = true;
    }

    // === DRAWDOWN FROM HIGH ALERT ===
    if (position.drawdownPercent >= 30 && !position.alertsSent.drawdown30 && pnl > 0) {
      const highPnl = ((position.highPrice - position.entryPrice) / position.entryPrice) * 100;
      this.generatePositionAlert(position, 'drawdown',
        `📉 ${position.tokenName} down 30% from high! Was +${highPnl.toFixed(0)}%, now +${pnl.toFixed(0)}%`, 2);
      position.alertsSent.drawdown30 = true;
    }

    // === HOLDERS DROP ALERT ===
    if (position.holdersPeak > 0 && position.currentHolders > 0) {
      const holderDrop = ((position.holdersPeak - position.currentHolders) / position.holdersPeak) * 100;
      if (holderDrop >= 20 && !position.alertsSent.holdersDrop) {
        this.generatePositionAlert(position, 'holders_dropping',
          `🐋 ${position.tokenName} holders down ${holderDrop.toFixed(0)}% from peak (${position.currentHolders}/${position.holdersPeak})`, 2);
        position.alertsSent.holdersDrop = true;
      }
    }

    // === VELOCITY CRASH ALERT ===
    if (previousVelocity > 0 && position.currentVelocity > 0) {
      // Velocity crashed more than 60% in one update
      if (position.currentVelocity < previousVelocity * 0.4 && previousVelocity >= 3.0) {
        if (!position.alertsSent.velocityCrash) {
          this.generatePositionAlert(position, 'velocity_crash',
            `⚡ ${position.tokenName} velocity CRASHED! ${previousVelocity.toFixed(1)} → ${position.currentVelocity.toFixed(1)} tx/min`, 2);
          position.alertsSent.velocityCrash = true;
        }
      }
    }

    // === MOMENTUM DYING ALERT ===
    if (position.velocityTrend === 'dying' && !position.alertsSent.momentumDying) {
      if (position.entryVelocity > 2.0 && position.currentVelocity < 1.0) {
        this.generatePositionAlert(position, 'momentum_dying',
          `📉 ${position.tokenName} momentum dying! ${position.entryVelocity.toFixed(1)} → ${position.currentVelocity.toFixed(1)} tx/min`, 2);
        position.alertsSent.momentumDying = true;
      }
    }
  }

  /**
   * Fetch current price for a token
   */
  async fetchCurrentPrice(mintAddress) {
    try {
      const bondingData = await fetchBondingCurveData(mintAddress);

      if (!bondingData || !bondingData.exists) {
        return null;
      }

      const solPrice = await this.getSolPriceUSD();
      const priceUSD = (bondingData.currentPrice || 0) * solPrice;

      return {
        price: priceUSD,
        priceSOL: bondingData.currentPrice || 0,
        mcap: bondingData.marketCapSol || 0,
        holders: 0, // Would need separate call
        liquidity: bondingData.realSolReserves || 0,
        graduationProgress: bondingData.graduationProgress || 0
      };
    } catch (error) {
      logWarning(`Price fetch failed for ${mintAddress.substring(0, 8)}: ${error.message}`);
      return null;
    }
  }

  /**
   * Broadcast position update via WebSocket
   */
  broadcastPositionUpdate(position, action) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('position_update', {
        action,
        position: this.formatPositionForBroadcast(position),
        timestamp: Date.now()
      });
    }
  }

  /**
   * Broadcast position alert via WebSocket
   */
  broadcastPositionAlert(position, alert) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('position_alert', {
        mintAddress: position.mintAddress,
        tokenName: position.tokenName,
        alert,
        position: this.formatPositionForBroadcast(position),
        timestamp: Date.now()
      });
    }
  }

  /**
   * Format position for API/broadcast (REAL-TIME enhanced)
   */
  formatPositionForBroadcast(position) {
    // Calculate high P&L for display with guards
    let highPnl = 0;
    if (position.highPrice > 0 && position.entryPrice > 0 && isFinite(position.entryPrice)) {
      highPnl = ((position.highPrice - position.entryPrice) / position.entryPrice) * 100;
      // Sanity check
      if (!isFinite(highPnl) || Math.abs(highPnl) > 999999) {
        highPnl = 0;
      }
    }

    return {
      id: position.id,
      mintAddress: position.mintAddress,
      tokenName: position.tokenName,
      tokenSymbol: position.tokenSymbol,

      // Price data
      entryPrice: position.entryPrice,
      currentPrice: position.currentPrice,
      highPrice: position.highPrice,
      lowPrice: position.lowPrice,
      highPnl: highPnl,

      // Amount data
      amountSOL: position.amountSOL,
      amountUSD: position.amountUSD,

      // P&L
      pnlPercent: position.pnlPercent,
      pnlUSD: position.pnlUSD,
      pnlSOL: position.pnlSOL,

      // Drawdown
      drawdownPercent: position.drawdownPercent || 0,
      maxDrawdown: position.maxDrawdown || 0,

      // REAL-TIME trade tracking
      buyVolume: position.buyVolume || 0,
      sellVolume: position.sellVolume || 0,
      buyCount: position.buyCount || 0,
      sellCount: position.sellCount || 0,
      largestBuy: position.largestBuy || 0,
      largestSell: position.largestSell || 0,
      consecutiveSells: position.consecutiveSells || 0,
      lastTradeType: position.lastTradeType,
      lastTradeTime: position.lastTradeTime,
      recentTrades: (position.trades || []).slice(-5), // Last 5 trades

      // Velocity (calculated from trade frequency)
      currentVelocity: position.currentVelocity || 0,
      velocityTrend: position.velocityTrend || 'stable',

      // Market cap
      entryMcap: position.entryMcap || 0,
      currentMcap: position.currentMcap || 0,

      // Time data
      holdTimeMs: position.holdTimeMs,
      entryTime: position.entryTime,
      exitTime: position.exitTime,
      exitPrice: position.exitPrice,
      lastUpdate: position.lastUpdate,
      updateCount: position.updateCount || 0,

      // Meta data
      metaTrend: position.metaTrend,
      compositeScore: position.compositeScore,

      // Alerts - last 10 for display (newest first)
      alerts: (position.alerts || []).slice(0, 10),

      // Streaming status
      isStreaming: position.isStreaming || false,

      // Status
      status: position.status,

      // Position type (real = bought through app, tracked = manual)
      type: position.type || 'tracked'
    };
  }

  /**
   * Save position to database
   */
  async savePositionToDatabase(position) {
    try {
      await db.query(
        `INSERT INTO user_positions (
          id, mint_address, token_name, token_symbol,
          entry_price, entry_time, amount_sol, amount_usd,
          meta_trend, composite_score, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        ON CONFLICT (id) DO NOTHING`,
        [
          position.id,
          position.mintAddress,
          position.tokenName,
          position.tokenSymbol,
          position.entryPrice,
          position.entryTime,
          position.amountSOL,
          position.amountUSD,
          position.metaTrend,
          position.compositeScore,
          position.status
        ]
      );
    } catch (error) {
      logWarning(`Failed to save position to database: ${error.message}`);
    }
  }

  /**
   * Update position in database
   */
  async updatePositionInDatabase(position) {
    try {
      await db.query(
        `UPDATE user_positions SET
          current_price = $1,
          exit_price = $2,
          exit_time = $3,
          pnl_percent = $4,
          pnl_usd = $5,
          status = $6
        WHERE id = $7`,
        [
          position.currentPrice,
          position.exitPrice,
          position.exitTime,
          position.pnlPercent,
          position.pnlUSD,
          position.status,
          position.id
        ]
      );
    } catch (error) {
      logWarning(`Failed to update position in database: ${error.message}`);
    }
  }

  /**
   * Load active positions from database (on startup)
   */
  async loadFromDatabase() {
    try {
      const result = await db.query(
        `SELECT * FROM user_positions WHERE status = 'active' ORDER BY entry_time DESC`
      );

      if (result.rows.length > 0) {
        logInfo(`👤 Loading ${result.rows.length} active positions...`);

        for (const row of result.rows) {
          const position = {
            id: row.id,
            mintAddress: row.mint_address,
            tokenName: row.token_name,
            tokenSymbol: row.token_symbol,
            entryPrice: parseFloat(row.entry_price),
            entryTime: parseInt(row.entry_time),
            amountSOL: parseFloat(row.amount_sol),
            amountUSD: parseFloat(row.amount_usd),
            currentPrice: parseFloat(row.entry_price),
            highPrice: parseFloat(row.entry_price),
            lowPrice: parseFloat(row.entry_price),
            pnlPercent: 0,
            pnlUSD: 0,
            pnlSOL: 0,

            // Enhanced analytics (reset on load)
            entryMcap: 0,
            entryHolders: 0,
            currentMcap: 0,
            currentHolders: 0,
            holdersPeak: 0,
            holdersLow: 0,
            volumeIn: 0,
            volumeOut: 0,
            buyCount: 0,
            sellCount: 0,
            largestBuy: 0,
            largestSell: 0,
            buySellRatio: 0,
            entryVelocity: 0,
            currentVelocity: 0,
            previousVelocity: 0,
            velocityTrend: 'stable',
            velocityHistory: [],
            drawdownPercent: 0,
            maxDrawdown: 0,

            holdTimeMs: Date.now() - parseInt(row.entry_time),
            lastUpdate: Date.now(),
            updateCount: 0,

            alertsSent: {
              profit30: false,
              profit50: false,
              profit100: false,
              profit200: false,
              loss10: false,
              loss20: false,
              loss40: false,
              newHigh: false,
              drawdown30: false,
              holdersDrop: false,
              momentumDying: false,
              velocityCrash: false
            },
            alerts: [],
            metaTrend: row.meta_trend,
            compositeScore: parseInt(row.composite_score) || 0,
            status: 'active'
          };

          this.activePositions.set(position.mintAddress, position);
        }

        // Subscribe to REAL-TIME trade stream for each loaded position
        for (const [mintAddress, position] of this.activePositions) {
          this.subscribeToTradeStream(mintAddress, position.tokenName);
        }

        logSuccess(`🚀 Loaded ${this.activePositions.size} active positions with REAL-TIME streaming`);
      }
    } catch (error) {
      logWarning(`Could not load positions from database: ${error.message}`);
    }
  }

  /**
   * Load trade history from database
   */
  async loadTradeHistory(limit = 50) {
    try {
      const result = await db.query(
        `SELECT * FROM user_trades ORDER BY exit_time DESC LIMIT $1`,
        [limit]
      );

      return result.rows.map(row => ({
        id: row.id,
        mintAddress: row.mint_address,
        tokenName: row.token_name,
        entryTime: parseInt(row.entry_time),
        exitTime: parseInt(row.exit_time),
        entryPrice: parseFloat(row.entry_price),
        exitPrice: parseFloat(row.exit_price),
        amountSOL: parseFloat(row.amount_sol),
        amountUSD: parseFloat(row.amount_usd),
        pnlPercent: parseFloat(row.pnl_percent),
        pnlUSD: parseFloat(row.pnl_usd),
        pnlSOL: parseFloat(row.pnl_sol),
        holdTimeMs: parseInt(row.hold_time_ms),
        wasWinner: row.was_winner === 1
      }));
    } catch (error) {
      logWarning(`Could not load trade history: ${error.message}`);
      return [];
    }
  }

  /**
   * Get all active positions
   */
  getActivePositions() {
    return Array.from(this.activePositions.values())
      .map(p => this.formatPositionForBroadcast(p));
  }

  /**
   * Get position by mint address (formatted copy for display)
   */
  getPosition(mintAddress) {
    const position = this.activePositions.get(mintAddress);
    return position ? this.formatPositionForBroadcast(position) : null;
  }

  /**
   * Get RAW position by mint address (actual object reference for mutations)
   * Use this when you need to UPDATE the position (like takeProfitHits)
   */
  getRawPosition(mintAddress) {
    return this.activePositions.get(mintAddress) || null;
  }

  /**
   * Get trading statistics
   */
  getStats() {
    const active = Array.from(this.activePositions.values());
    const closed = this.closedPositions;

    const totalPnLUSD = active.reduce((sum, p) => sum + p.pnlUSD, 0);
    const winners = closed.filter(p => p.pnlPercent >= 0);
    const losers = closed.filter(p => p.pnlPercent < 0);

    return {
      activePositions: active.length,
      closedPositions: closed.length,
      totalPnLUSD: totalPnLUSD,
      totalPnLPercent: active.length > 0
        ? active.reduce((sum, p) => sum + p.pnlPercent, 0) / active.length
        : 0,
      winRate: closed.length > 0
        ? ((winners.length / closed.length) * 100).toFixed(1)
        : '0.0',
      totalWinners: winners.length,
      totalLosers: losers.length,
      isMonitoring: this.isMonitoring
    };
  }
}

// Export singleton instance
export const userPositionTracker = new UserPositionTracker();
export default userPositionTracker;
