/**
 * War Mode - Position Focus Mode
 *
 * Philosophy: When IN a trade, ONLY that trade matters.
 * 100% focus. Every trade = instant update. Rug detection. Coaching.
 *
 * SPEED OPTIMIZATION: Event-driven exit decisions
 * - Prices calculated instantly from WebSocket trade data
 * - Exit conditions checked on EVERY trade (not polling)
 * - Emits emergencyExit/takeProfit events for immediate execution
 *
 * Triggers: User clicks "I'm In This"
 * Exits: User clicks "Exit Position" or position is closed
 */

import { EventEmitter } from 'events';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import tradeStreamSocket from '../websocket/tradeStreamSocket.js';
import { heliusPriceService } from '../services/heliusPriceService.js';
import { trailingStopManager } from '../trading/trailingStopManager.js';
import { paperTradeNotifier } from '../notifications/paperTradeNotifier.js';
// NOTE: paperExecutor imported dynamically to avoid circular dependency

class WarMode extends EventEmitter {
  constructor() {
    super();  // Call EventEmitter constructor
    this.active = false;
    this.position = null;
    this.exitTriggered = false;  // Guard against duplicate exit triggers

    // Price refresh interval (Helius-based) - BACKUP only, WebSocket is primary
    this.priceRefreshInterval = null;
    this.PRICE_REFRESH_MS = 1000; // 1 second backup (WebSocket is primary)

    // Alert deduplication
    this.alertCooldowns = new Map();
    this.ALERT_COOLDOWN_MS = 10000; // 10 second cooldown per alert type

    // === SMART PROFIT PROTECTION CONFIG ===
    // SIMPLIFIED: One TP at +50%, then trailing stop protects remaining 40%
    this.profitProtection = {
      enabled: true,                    // Master switch
      autoArmThreshold: 40,             // Auto-arm trailing stop at +40% (just before first TP)
      tightenAtThreshold: 100,          // Tighten trail at +100%
      autoArmTrailPercent: 15,          // Trail by 15% (tighter protection)
      tightenedTrailPercent: 10,        // Tighten to 10% at higher profits
      hasAutoArmed: false,              // Track if we already auto-armed this position
      hasTightened: false               // Track if we already tightened
    };

    logInfo('War Mode initialized (with Helius price feed + Smart Profit Protection)');
  }

  /**
   * Activate War Mode for a position
   * @param {string} mintAddress - Token mint address
   * @param {Object} tokenData - Token data
   * @param {number} entryPrice - Entry price in USD (fallback if Helius fails)
   * @param {number} amount - Amount in SOL
   */
  async activate(mintAddress, tokenData, entryPrice, amount) {
    if (this.active) {
      logWarning('War Mode already active');
      return false;
    }

    console.log(`\n${'='.repeat(60)}`);
    console.log(`  WAR MODE ACTIVATED: ${tokenData.tokenName || 'Unknown'}`);
    console.log(`${'='.repeat(60)}\n`);

    // Reset profit protection state for new position
    this.resetProfitProtection();
    
    // Reset exit trigger guard
    this.exitTriggered = false;

    // === FETCH ACCURATE ENTRY PRICE FROM HELIUS ===
    console.log(`⚔️ Fetching accurate entry price from Helius...`);
    let heliusPrice = null;
    try {
      heliusPrice = await heliusPriceService.getTokenPrice(mintAddress);
      if (heliusPrice) {
        console.log(`⚔️ ✓ Helius price: $${heliusPrice.priceUSD.toFixed(10)} (${heliusPrice.priceSOL.toFixed(10)} SOL)`);
        console.log(`⚔️   Market Cap: $${heliusPrice.marketCapUSD.toFixed(2)} | Progress: ${heliusPrice.graduationProgress.toFixed(1)}%`);
        entryPrice = heliusPrice.priceUSD;
      } else {
        console.log(`⚔️ ⚠ Helius returned no data, using provided price: $${entryPrice}`);
      }
    } catch (err) {
      console.log(`⚔️ ⚠ Helius fetch failed: ${err.message}, using provided price: $${entryPrice}`);
    }

    console.log(`⚔️ Entry: $${entryPrice?.toFixed(10) || '?'} | Amount: ${amount} SOL`);

    this.active = true;
    this.position = {
      mintAddress,
      tokenName: tokenData.tokenName || tokenData.name || 'Unknown',
      tokenSymbol: tokenData.tokenSymbol || tokenData.symbol || '???',

      // Entry data
      entryPrice: entryPrice || 0,
      entryPriceSOL: heliusPrice?.priceSOL || 0,
      entryMcap: heliusPrice?.marketCapUSD || 0,
      entryTime: Date.now(),
      amount: amount || 0,

      // Current state (updated by Helius refresh)
      currentPrice: entryPrice || 0,
      currentPriceSOL: heliusPrice?.priceSOL || 0,
      currentMcap: heliusPrice?.marketCapUSD || 0,
      graduationProgress: heliusPrice?.graduationProgress || 0,
      pnlPercent: 0,
      pnlUSD: 0,

      // Trade tracking (from WebSocket - for activity detection)
      trades: [],
      buyVolume: 0,
      sellVolume: 0,
      buyCount: 0,
      sellCount: 0,
      consecutiveSells: 0,
      largestBuy: 0,
      largestSell: 0,

      // Peak tracking
      highestPrice: entryPrice || 0,
      lowestPrice: entryPrice || 0,
      highestPnl: 0,

      // Alerts
      alerts: [],

      // Price source tracking
      priceSource: heliusPrice ? 'helius' : 'fallback',
      lastPriceUpdate: Date.now(),

      // Coaching flags (prevent duplicate coaching)
      coached: {
        at30: false,
        at50: false,
        at100: false,
        at200: false,
        drawdown20: false,
        drawdown30: false,
        loss20: false,
        loss40: false,
        loss60: false
      }
    };

    // Subscribe to trade stream for ACTIVITY DETECTION (whale dumps, rapid sells, etc.)
    // NOTE: We DON'T use WebSocket prices - they're unreliable. Helius is the price source.
    console.log(`⚔️ Subscribing to trade stream for activity detection...`);
    console.log(`⚔️ Trade stream connected: ${tradeStreamSocket.isConnected}`);

    const subscribed = tradeStreamSocket.subscribeToToken(
      mintAddress,
      (trade) => {
        // Log trade activity but DON'T update price from here
        console.log(`⚔️ TRADE: ${trade.type} ${trade.solAmount?.toFixed(2) || '?'} SOL`);
        this.handleTradeEvent(trade);  // Renamed to clarify it's just for events
      },
      this.position.tokenName
    );

    if (subscribed) {
      console.log(`⚔️ ✓ Successfully subscribed to trade stream`);
    } else {
      console.error(`⚔️ ✗ FAILED to subscribe to trade stream!`);
    }

    // === START HELIUS PRICE REFRESH LOOP ===
    console.log(`⚔️ Starting Helius price refresh (every ${this.PRICE_REFRESH_MS}ms)...`);
    this.startPriceRefresh();

    // Broadcast activation to frontend
    this.broadcastActivation();

    // Send initial coaching message
    this.alert('COACH_ENTRY', `Entered ${this.position.tokenName}. Watching every trade. Let's get this bread.`, 'suggestion');

    return true;
  }

  /**
   * Start the Helius price refresh loop
   */
  startPriceRefresh() {
    // Clear any existing interval
    if (this.priceRefreshInterval) {
      clearInterval(this.priceRefreshInterval);
    }

    // Refresh price every 2 seconds
    this.priceRefreshInterval = setInterval(async () => {
      if (!this.active || !this.position) return;

      try {
        const priceData = await heliusPriceService.getTokenPrice(this.position.mintAddress);

        if (priceData) {
          this.updatePriceFromHelius(priceData);
        }
      } catch (err) {
        console.log(`⚔️ Price refresh error: ${err.message}`);
      }
    }, this.PRICE_REFRESH_MS);
  }

  /**
   * Stop the price refresh loop
   */
  stopPriceRefresh() {
    if (this.priceRefreshInterval) {
      clearInterval(this.priceRefreshInterval);
      this.priceRefreshInterval = null;
    }
  }

  /**
   * Update position with new price data from Helius
   * @param {Object} priceData - Price data from Helius
   */
  async updatePriceFromHelius(priceData) {
    if (!this.active || !this.position) return;

    const pos = this.position;
    const oldPrice = pos.currentPrice;

    // Update price from Helius (the reliable source)
    pos.currentPrice = priceData.priceUSD;
    pos.currentPriceSOL = priceData.priceSOL;
    pos.currentMcap = priceData.marketCapUSD;
    pos.graduationProgress = priceData.graduationProgress;
    pos.priceSource = 'helius';
    pos.lastPriceUpdate = Date.now();

    // Calculate P&L with sanity checks
    if (pos.entryPrice > 0 && pos.currentPrice > 0) {
      const calculatedPnl = ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
      
      // SANITY CHECK: Cap P&L at reasonable bounds (-99% to +500%)
      // If outside this range, something is wrong with prices
      if (isFinite(calculatedPnl) && calculatedPnl >= -99 && calculatedPnl <= 500) {
        pos.pnlPercent = calculatedPnl;
        pos.pnlUSD = (pos.currentPrice - pos.entryPrice) * (pos.amount * 1e9 / pos.entryPriceSOL);
      } else {
        console.log(`⚠️ P&L calculation out of bounds: ${calculatedPnl?.toFixed(1)}% (entry: $${pos.entryPrice}, current: $${pos.currentPrice})`);
        // Keep previous P&L value, don't update with garbage
      }
    }

    // Track highs and lows
    if (pos.currentPrice > pos.highestPrice) {
      pos.highestPrice = pos.currentPrice;
      // SANITY CHECK: Only update highestPnl if P&L is reasonable (< 500%)
      if (isFinite(pos.pnlPercent) && pos.pnlPercent < 500) {
        pos.highestPnl = pos.pnlPercent;
      }
    }
    if (pos.currentPrice < pos.lowestPrice || pos.lowestPrice === 0) {
      pos.lowestPrice = pos.currentPrice;
    }

    // Check for major price movements
    if (oldPrice > 0) {
      const changePercent = ((pos.currentPrice - oldPrice) / oldPrice) * 100;

      // Alert on big drops (10%+ in one refresh)
      if (changePercent <= -10) {
        this.alert('PRICE_DROP', `Price dropped ${Math.abs(changePercent).toFixed(1)}% in ${this.PRICE_REFRESH_MS / 1000}s!`, 'warning');
      }

      // Alert on big pumps (15%+ in one refresh)
      if (changePercent >= 15) {
        this.alert('PRICE_PUMP', `Price pumped ${changePercent.toFixed(1)}%!`, 'positive');
      }
    }

    // Check coaching triggers
    this.checkCoaching();

    // === SYNC TO PAPER EXECUTOR ===
    // CRITICAL: Keep paperExecutor in sync so dashboard shows correct P&L
    // Using dynamic import to avoid circular dependency
    if (pos.mintAddress) {
      try {
        const { paperExecutor } = await import('../trading/paperExecutor.js');
        if (paperExecutor) {
          paperExecutor.updatePositionPrice(
            pos.mintAddress,
            pos.currentPrice,  // USD price
            priceData.priceSOL || (pos.currentPrice / (heliusPriceService.solPriceUSD || 200)),  // SOL price
            {
              velocity: pos.sellVelocity || 0,
              holders: pos.holdersCount || 0
            }
          );
        }
      } catch (syncError) {
        // Don't let sync errors break War Mode
        if (Math.random() < 0.01) { // Log 1% of errors to avoid spam
          logWarning(`War Mode sync to paperExecutor failed: ${syncError.message}`);
        }
      }
    }

    // === CHECK FOR EMERGENCY EXIT ON PRICE UPDATE ===
    this.checkPriceBasedExit(pos);

    // === SMART PROFIT PROTECTION: AUTO-ARM TRAILING STOP ===
    if (this.profitProtection.enabled && pos.pnlPercent > 0) {
      this.checkSmartProfitProtection(pos);
    }

    // === FEED PRICE TO TRAILING STOP MANAGER ===
    if (pos.mintAddress) {
      const trailResult = trailingStopManager.updatePrice(
        pos.mintAddress,
        priceData.priceUSD,
        { velocity: pos.sellVelocity || 0 }
      );

      // If trail was hit, emit exit event
      if (trailResult?.position && trailResult.position.hitCount > 0) {
        // Check if we just hit the trail (hitCount increased)
        const position = trailResult.position;
        if (position.currentPrice <= position.trailPrice && position.isActivated) {
          this.emit('trailingStopHit', {
            mintAddress: pos.mintAddress,
            tokenName: pos.tokenName,
            trailPrice: position.trailPrice,
            currentPrice: priceData.priceUSD,
            pnlPercent: pos.pnlPercent,
            hitCount: position.hitCount
          });
        }
      }
    }

    // Broadcast update to frontend
    this.broadcastUpdate();
  }

  /**
   * Handle incoming trade from WebSocket
   * NOW: Calculate price and check exits immediately (EVENT-DRIVEN)
   * @param {Object} trade - Trade event data from pump.fun
   */
  handleTradeEvent(trade) {
    if (!this.active || !this.position) return;

    const pos = this.position;
    const now = Date.now();

    // === CALCULATE PRICE FROM TRADE DATA ===
    // Trade data includes: solAmount, tokenAmount, type (buy/sell)
    // Price = SOL / tokens
    if (trade.solAmount && trade.tokenAmount && trade.tokenAmount > 0) {
      const tradePriceSOL = trade.solAmount / trade.tokenAmount;
      const tradePriceUSD = tradePriceSOL * this.getSolPrice();

      // Update position price IMMEDIATELY (don't wait for Helius)
      const oldPrice = pos.currentPrice;
      pos.currentPrice = tradePriceUSD;
      pos.currentPriceSOL = tradePriceSOL;
      pos.priceSource = 'websocket_trade';
      pos.lastPriceUpdate = now;

      // Recalculate P&L
      if (pos.entryPrice > 0) {
        pos.pnlPercent = ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
        if (pos.entryPriceSOL > 0) {
          pos.pnlUSD = (pos.currentPrice - pos.entryPrice) * (pos.amount / pos.entryPriceSOL);
        }
      }

      // Track highs/lows
      if (pos.currentPrice > pos.highestPrice) {
        pos.highestPrice = pos.currentPrice;
        if (pos.pnlPercent > pos.highestPnl) {
          pos.highestPnl = pos.pnlPercent;
        }
      }
      if (pos.currentPrice < pos.lowestPrice) {
        pos.lowestPrice = pos.currentPrice;
      }

      // Log significant price changes
      if (oldPrice > 0) {
        const priceChange = ((pos.currentPrice - oldPrice) / oldPrice) * 100;
        if (Math.abs(priceChange) > 1) {
          console.log(`⚔️ PRICE: ${pos.currentPrice.toFixed(10)} (${priceChange >= 0 ? '+' : ''}${priceChange.toFixed(1)}%) P&L: ${pos.pnlPercent >= 0 ? '+' : ''}${pos.pnlPercent.toFixed(1)}%`);
        }
      }
    }

    // === TRACK TRADE ACTIVITY ===
    pos.trades.push({
      type: trade.type,
      solAmount: trade.solAmount || 0,
      tokenAmount: trade.tokenAmount || 0,
      timestamp: now,
      signature: trade.signature
    });

    // Keep only last 100 trades
    if (pos.trades.length > 100) {
      pos.trades.shift();
    }

    // Update volume/counts
    if (trade.type === 'buy') {
      pos.buyVolume += trade.solAmount || 0;
      pos.buyCount++;
      pos.consecutiveSells = 0;
      if (trade.solAmount > pos.largestBuy) {
        pos.largestBuy = trade.solAmount;
      }
      // Whale buy alert (3+ SOL)
      if (trade.solAmount >= 3) {
        this.alert('WHALE_BUY', `Whale bought ${trade.solAmount.toFixed(2)} SOL`, 'positive');
      }
    } else if (trade.type === 'sell') {
      pos.sellVolume += trade.solAmount || 0;
      pos.sellCount++;
      pos.consecutiveSells++;
      if (trade.solAmount > pos.largestSell) {
        pos.largestSell = trade.solAmount;
      }
      // Whale dump alert (5+ SOL)
      if (trade.solAmount >= 5) {
        this.alert('WHALE_DUMP', `WHALE SOLD ${trade.solAmount.toFixed(2)} SOL!`, 'critical');
      }
    }

    // === SMART PROFIT PROTECTION (from WebSocket trade) ===
    if (this.profitProtection.enabled && pos.pnlPercent > 0) {
      this.checkSmartProfitProtection(pos);
    }

    // === FEED PRICE TO TRAILING STOP (from WebSocket trade) ===
    if (pos.mintAddress && pos.currentPrice > 0) {
      const trailResult = trailingStopManager.updatePrice(
        pos.mintAddress,
        pos.currentPrice,
        { velocity: pos.sellVelocity || 0 }
      );

      // If trailing stop was just hit, emit event
      if (trailResult?.position?.isActivated &&
          trailResult.position.currentPrice <= trailResult.position.trailPrice) {
        this.emit('trailingStopHit', {
          mintAddress: pos.mintAddress,
          tokenName: pos.tokenName,
          trailPrice: trailResult.position.trailPrice,
          currentPrice: pos.currentPrice,
          pnlPercent: pos.pnlPercent,
          hitCount: trailResult.position.hitCount
        });
      }
    }

    // === CHECK EXIT CONDITIONS IMMEDIATELY ===
    this.checkImmediateExit(trade);

    // Broadcast update to frontend
    this.broadcastPositionUpdate();
  }

  /**
   * Check if we should exit IMMEDIATELY based on this trade
   * GROK STRATEGY: Aggressive trailing + mercy kill + dynamic tightening
   */
  checkImmediateExit(trade) {
    if (!this.active || !this.position) return;

    const pos = this.position;
    const pnl = pos.pnlPercent;
    const now = Date.now();
    const holdTimeSeconds = (now - pos.entryTime) / 1000;

    // === 1. HARD STOP LOSS: -13% (tightened from -20%) ===
    if (pnl <= -13) {
      console.log(`🛑 STOP LOSS: ${pnl.toFixed(1)}% - exiting NOW`);
      this.triggerEmergencyExit('stop_loss', `Hard stop at ${pnl.toFixed(1)}%`);
      return;
    }

    // === 2. 90-SECOND MERCY KILL ===
    // If not profitable at 90s, token is dead - exit immediately
    if (holdTimeSeconds >= 90) {
      if (pnl <= 0) {
        console.log(`⏱️ MERCY KILL: ${pnl.toFixed(1)}% at 90s - token is dead`);
        this.triggerEmergencyExit('mercy_kill_90s', `Flat/red at 90s: ${pnl.toFixed(1)}%`);
        return;
      }
      if (pnl <= 5) {
        console.log(`⏱️ MERCY KILL: Only +${pnl.toFixed(1)}% at 90s - likely dead cat bounce`);
        this.triggerEmergencyExit('mercy_kill_90s', `Weak +${pnl.toFixed(1)}% at 90s`);
        return;
      }
      // 3-minute extended mercy kill: if not +20%, exit
      if (holdTimeSeconds >= 180 && pnl < 20) {
        console.log(`⏱️ MERCY KILL: Only +${pnl.toFixed(1)}% at 3min - no moon`);
        this.triggerEmergencyExit('mercy_kill_3min', `Still only +${pnl.toFixed(1)}% at 3min`);
        return;
      }
    }

    // === 3. WHALE DUMP DURING DRAWDOWN ===
    if (trade.type === 'sell' && trade.solAmount > 5 && pos.highestPnl > 10 && pnl < pos.highestPnl * 0.5) {
      console.log(`🐋 WHALE DUMP: ${trade.solAmount.toFixed(2)} SOL during drawdown - exiting`);
      this.triggerEmergencyExit('whale_dump', `${trade.solAmount.toFixed(2)} SOL dump`);
      return;
    }

    // === 4. CONSECUTIVE SELLS (rug pattern) ===
    if (pos.consecutiveSells >= 8) {
      console.log(`🚨 RUG PATTERN: ${pos.consecutiveSells} consecutive sells`);
      this.triggerEmergencyExit('consecutive_sells', `${pos.consecutiveSells} sells in a row`);
      return;
    }

    // === 5. AGGRESSIVE TRAILING STOP WITH DYNAMIC TIGHTENING ===
    // Initialize trailing state
    if (!pos.trailingActivated) pos.trailingActivated = false;
    if (!pos.trailDistance) pos.trailDistance = 0.15; // 15% default

    // Activate trailing at +25%
    if (pnl >= 25 && !pos.trailingActivated) {
      pos.trailingActivated = true;
      pos.trailDistance = 0.15; // 15% trail
      console.log(`📈 TRAILING ACTIVATED at +${pnl.toFixed(1)}% (15% trail)`);
    }

    // Dynamic trail tightening (Grok's recommendation)
    if (pos.trailingActivated) {
      // Tighten trail as profits grow
      if (pnl >= 300) {
        pos.trailDistance = 0.06; // 6% at +300%
      } else if (pnl >= 200) {
        pos.trailDistance = 0.06; // 6% at +200%
      } else if (pnl >= 150) {
        pos.trailDistance = 0.08; // 8% at +150%
      } else if (pnl >= 100) {
        pos.trailDistance = 0.08; // 8% at +100%
      } else if (pnl >= 50) {
        pos.trailDistance = 0.10; // 10% at +50%
      }

      // Calculate trail price (% below highest price)
      const trailTrigger = pos.highestPnl * (1 - pos.trailDistance);
      
      // Check if we've dropped below trail
      if (pnl <= trailTrigger && pos.highestPnl > 25) {
        const gaveBack = pos.highestPnl - pnl;
        console.log(`📉 TRAILING STOP HIT: Peak +${pos.highestPnl.toFixed(1)}%, now +${pnl.toFixed(1)}% (gave back ${gaveBack.toFixed(1)}%)`);
        this.triggerEmergencyExit('trailing_stop', `Trail hit: peak +${pos.highestPnl.toFixed(1)}%, exit +${pnl.toFixed(1)}%`);
        return;
      }
    }

    // === 6. VELOCITY FADE / BOREDOM EXIT ===
    // DISABLED - Was causing premature exits during healthy consolidations
    // Trailing stop handles profit protection, mercy kill handles dead tokens
    // See Grem trade analysis: velocity fade exited at +50%, token went to +550%
    /*
    if (holdTimeSeconds >= 30 && pnl >= 10) {
      const recentTrades = pos.trades?.filter(t => (now - t.timestamp) < 30000) || [];
      const recentTradeCount = recentTrades.length;
      
      const firstWindowTrades = pos.trades?.filter(t => 
        (t.timestamp - pos.entryTime) < 30000
      ) || [];
      const baselineVelocity = firstWindowTrades.length;
      
      // Velocity dropped to <25% of baseline
      if (baselineVelocity >= 3 && recentTradeCount <= Math.max(1, baselineVelocity * 0.25)) {
        console.log(`😴 BOREDOM EXIT: Velocity ${baselineVelocity}→${recentTradeCount} at +${pnl.toFixed(1)}%`);
        this.triggerEmergencyExit('velocity_fade', `Momentum died at +${pnl.toFixed(1)}%`);
        return;
      }
      
      // No trades in 15s while up
      const veryRecentTrades = pos.trades?.filter(t => (now - t.timestamp) < 15000) || [];
      if (veryRecentTrades.length === 0 && pnl >= 15 && holdTimeSeconds >= 45) {
        console.log(`😴 BOREDOM EXIT: Dead for 15s at +${pnl.toFixed(1)}%`);
        this.triggerEmergencyExit('stagnant', `No activity at +${pnl.toFixed(1)}%`);
        return;
      }
    }
    */
  }

  /**
   * Trigger an emergency exit (fast path)
   * Emits event for autonomousTrader to handle
   */
  triggerEmergencyExit(trigger, reason) {
    if (!this.active || !this.position) return;
    
    // GUARD: Prevent duplicate exit triggers
    if (this.exitTriggered) {
      console.log(`⚠️ Exit already triggered, ignoring duplicate: ${trigger}`);
      return;
    }
    this.exitTriggered = true;

    const pos = this.position;

    // Broadcast alert
    this.alert('EMERGENCY_EXIT', `🚨 ${trigger.toUpperCase()}: ${reason}`, 'critical');

    // Emit event for autonomous trader to handle
    this.emit('emergencyExit', {
      mintAddress: pos.mintAddress,
      tokenName: pos.tokenName,
      trigger,
      reason,
      pnlPercent: pos.pnlPercent,
      currentPrice: pos.currentPrice
    });
    
    // Deactivate war mode immediately to prevent further triggers
    this.deactivate();
  }

  /**
   * Trigger a take profit exit
   * Emits event for autonomousTrader to handle
   */
  triggerTakeProfit(trigger, reason) {
    if (!this.active || !this.position) return;
    
    // GUARD: Prevent duplicate exit triggers for full exits
    // (partial sells like TP50 should not set this flag)
    if (trigger === 'target_hit' && this.exitTriggered) {
      console.log(`⚠️ Exit already triggered, ignoring: ${trigger}`);
      return;
    }

    const pos = this.position;

    // Broadcast alert
    this.alert('TAKE_PROFIT', `💰 ${reason}`, 'positive');

    // Emit event for autonomous trader to handle
    this.emit('takeProfit', {
      mintAddress: pos.mintAddress,
      tokenName: pos.tokenName,
      trigger,
      reason,
      pnlPercent: pos.pnlPercent,
      currentPrice: pos.currentPrice
    });
  }

  /**
   * Get current SOL price
   */
  getSolPrice() {
    return heliusPriceService?.solPriceUSD || 140;
  }

  /**
   * Check for exit conditions based on price update (Helius refresh)
   * This catches crashes even when no trades are coming through
   */
  checkPriceBasedExit(pos) {
    if (!this.active || !pos) return;
    
    const pnl = pos.pnlPercent;
    
    // SANITY CHECK: Skip if P&L is obviously wrong (> 1000% or NaN)
    if (!isFinite(pnl) || Math.abs(pnl) > 1000) {
      console.log(`⚠️ Skipping price exit check - P&L looks wrong: ${pnl}%`);
      return;
    }
    
    // SANITY CHECK: Skip if highestPnl is obviously wrong
    if (!isFinite(pos.highestPnl) || pos.highestPnl > 1000) {
      console.log(`⚠️ Skipping price exit check - highestPnl looks wrong: ${pos.highestPnl}%`);
      return;
    }
    
    // 1. CRASH: Exit at -20% (LOOSENED from -10%)
    if (pnl <= -20) {
      console.log(`🚨 PRICE EXIT: Crash at ${pnl.toFixed(1)}%`);
      this.triggerEmergencyExit('price_crash', `P&L dropped to ${pnl.toFixed(1)}%`);
      return;
    }
    
    // 2. DRAWDOWN FROM PEAK: Was up 30%+, now lost 50%+ of gains (LOOSENED)
    if (pos.highestPnl >= 30 && pnl < pos.highestPnl * 0.5) {
      console.log(`🚨 PRICE EXIT: Drawdown - was +${pos.highestPnl.toFixed(1)}%, now +${pnl.toFixed(1)}%`);
      this.triggerEmergencyExit('price_drawdown', `Lost 50%+ of gains from +${pos.highestPnl.toFixed(1)}%`);
      return;
    }
    
    // 3. GAVE BACK ALL GAINS: Was up 25%+, now below -5% (LOOSENED)
    if (pos.highestPnl >= 25 && pnl <= -5) {
      console.log(`🚨 PRICE EXIT: All gains gone - was +${pos.highestPnl.toFixed(1)}%, now ${pnl.toFixed(1)}%`);
      this.triggerEmergencyExit('gains_evaporated', `Gave back all gains from +${pos.highestPnl.toFixed(1)}%`);
      return;
    }
  }

  /**
   * Broadcast position update to frontend
   */
  broadcastPositionUpdate() {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('war_mode_update', {
        position: this.getPositionSummary(),
        timestamp: Date.now()
      });
    }
  }

  /**
   * Check and trigger coaching messages at key P&L levels
   */
  checkCoaching() {
    const pos = this.position;
    const pnl = pos.pnlPercent;
    const drawdown = pos.highestPnl > 0 ? pos.highestPnl - pnl : 0;

    // === PROFIT COACHING ===

    if (pnl >= 30 && !pos.coached.at30) {
      this.alert('COACH_PROFIT', `Up ${pnl.toFixed(0)}%! Consider selling 50% to secure initial.`, 'suggestion');
      pos.coached.at30 = true;
    }

    if (pnl >= 50 && !pos.coached.at50) {
      this.alert('COACH_PROFIT', `Up ${pnl.toFixed(0)}%! Take profits. Let a moon bag ride.`, 'suggestion');
      pos.coached.at50 = true;
    }

    if (pnl >= 100 && !pos.coached.at100) {
      this.alert('COACH_PROFIT', `DOUBLED! Take most profits. 10-20% moon bag max.`, 'positive');
      pos.coached.at100 = true;
    }

    if (pnl >= 200 && !pos.coached.at200) {
      this.alert('COACH_PROFIT', `3X! Incredible run. Secure the bag!`, 'positive');
      pos.coached.at200 = true;
    }

    // === DRAWDOWN COACHING ===

    if (pos.highestPnl > 20 && drawdown >= 20 && !pos.coached.drawdown20) {
      this.alert('COACH_DRAWDOWN', `Gave back ${drawdown.toFixed(0)}% from peak. Lock in gains?`, 'warning');
      pos.coached.drawdown20 = true;
    }

    if (pos.highestPnl > 30 && drawdown >= 30 && !pos.coached.drawdown30) {
      this.alert('COACH_DRAWDOWN', `Down ${drawdown.toFixed(0)}% from peak! Protect profits.`, 'warning');
      pos.coached.drawdown30 = true;
    }

    // === LOSS COACHING ===

    if (pnl <= -20 && !pos.coached.loss20) {
      this.alert('COACH_LOSS', `Down ${Math.abs(pnl).toFixed(0)}%. Cut loss or diamond hand?`, 'warning');
      pos.coached.loss20 = true;
    }

    if (pnl <= -40 && !pos.coached.loss40) {
      this.alert('COACH_LOSS', `Down ${Math.abs(pnl).toFixed(0)}%! Consider exiting.`, 'critical');
      pos.coached.loss40 = true;
    }

    if (pnl <= -60 && !pos.coached.loss60) {
      this.alert('COACH_LOSS', `Down ${Math.abs(pnl).toFixed(0)}%! EXIT NOW or accept total loss.`, 'critical');
      pos.coached.loss60 = true;
    }
  }

  /**
   * Generate and broadcast an alert
   * @param {string} type - Alert type
   * @param {string} message - Alert message
   * @param {string} severity - 'critical' | 'warning' | 'positive' | 'suggestion'
   */
  alert(type, message, severity) {
    // Check cooldown
    const cooldownKey = `${type}_${severity}`;
    const lastAlert = this.alertCooldowns.get(cooldownKey);
    if (lastAlert && Date.now() - lastAlert < this.ALERT_COOLDOWN_MS) {
      return; // Skip - too soon
    }
    this.alertCooldowns.set(cooldownKey, Date.now());

    const alert = {
      type,
      message,
      severity,
      timestamp: Date.now()
    };

    // Add to position alerts
    this.position.alerts.unshift(alert);
    if (this.position.alerts.length > 30) {
      this.position.alerts = this.position.alerts.slice(0, 30);
    }

    // Log to console with appropriate styling
    const emoji = {
      critical: '🚨',
      warning: '⚠️',
      positive: '💚',
      suggestion: '💡'
    }[severity] || '📢';

    console.log(`WAR [${severity.toUpperCase()}] ${emoji} ${message}`);

    // Broadcast to frontend
    this.broadcastAlert(alert);
  }

  /**
   * Deactivate War Mode
   * @param {number} exitPrice - Exit price (optional, will fetch from Helius if not provided)
   */
  async deactivate(exitPrice = null) {
    if (!this.active) {
      logWarning('War Mode not active');
      return false;
    }

    // === STOP PRICE REFRESH LOOP ===
    this.stopPriceRefresh();

    // If no exit price provided, fetch final price from Helius
    if (!exitPrice) {
      console.log('⚔️ Fetching final exit price from Helius...');
      try {
        const finalPrice = await heliusPriceService.getTokenPrice(this.position.mintAddress);
        if (finalPrice) {
          exitPrice = finalPrice.priceUSD;
          console.log(`⚔️ ✓ Final Helius price: $${exitPrice.toFixed(10)}`);
        }
      } catch (err) {
        console.log(`⚔️ ⚠ Could not fetch final price: ${err.message}`);
      }
    }

    // Calculate final P&L using exit price
    console.log('P/L DEBUG:', {
      entryPrice: this.position.entryPrice,
      exitPriceParam: exitPrice,
      currentPrice: this.position.currentPrice,
      priceSource: this.position.priceSource
    });

    if (exitPrice && this.position.entryPrice > 0) {
      this.position.currentPrice = exitPrice;
      this.position.pnlPercent = ((exitPrice - this.position.entryPrice) / this.position.entryPrice) * 100;
    }

    console.log(`\n${'='.repeat(60)}`);
    console.log(`  WAR MODE DEACTIVATED`);
    console.log(`  Entry: $${this.position.entryPrice?.toFixed(10) || '?'}`);
    console.log(`  Exit: $${this.position.currentPrice?.toFixed(10) || '?'}`);
    console.log(`  P/L: ${this.position.pnlPercent >= 0 ? '+' : ''}${this.position.pnlPercent.toFixed(1)}%`);
    console.log(`  Duration: ${Math.round((Date.now() - this.position.entryTime) / 1000)}s`);
    console.log(`  Price Source: ${this.position.priceSource || 'unknown'}`);
    console.log(`${'='.repeat(60)}\n`);

    // Unsubscribe from trade stream
    tradeStreamSocket.unsubscribeFromToken(this.position.mintAddress);

    // Build exit data for learning system
    const exitData = {
      mintAddress: this.position.mintAddress,
      tokenName: this.position.tokenName,
      entryPrice: this.position.entryPrice,
      exitPrice: this.position.currentPrice,
      pnlPercent: this.position.pnlPercent,
      entryTime: this.position.entryTime,
      exitTime: Date.now(),
      holdTimeMs: Date.now() - this.position.entryTime,
      buyCount: this.position.buyCount,
      sellCount: this.position.sellCount,
      consecutiveSellsAtExit: this.position.consecutiveSells,
      highestPnl: this.position.highestPnl
    };

    // Broadcast deactivation
    this.broadcastDeactivation(exitData);

    // Reset state
    this.active = false;
    this.position = null;
    this.alertCooldowns.clear();

    return exitData;
  }

  /**
   * Get current position summary
   */
  getPositionSummary() {
    if (!this.position) return null;

    const p = this.position;
    return {
      mintAddress: p.mintAddress,
      tokenName: p.tokenName,
      tokenSymbol: p.tokenSymbol,

      // Price data (from Helius)
      entryPrice: p.entryPrice,
      entryPriceSOL: p.entryPriceSOL,
      currentPrice: p.currentPrice,
      currentPriceSOL: p.currentPriceSOL,
      priceSource: p.priceSource,
      lastPriceUpdate: p.lastPriceUpdate,

      // Market data
      entryMcap: p.entryMcap,
      currentMcap: p.currentMcap,
      graduationProgress: p.graduationProgress,

      // P&L
      pnlPercent: p.pnlPercent,
      pnlUSD: p.pnlUSD,
      highestPnl: p.highestPnl,
      highestPrice: p.highestPrice,
      lowestPrice: p.lowestPrice,

      // Activity tracking
      buyVolume: p.buyVolume,
      sellVolume: p.sellVolume,
      buyCount: p.buyCount,
      sellCount: p.sellCount,
      consecutiveSells: p.consecutiveSells,
      largestBuy: p.largestBuy,
      largestSell: p.largestSell,

      // Time
      entryTime: p.entryTime,
      holdTime: Date.now() - p.entryTime,

      // Alerts
      alerts: p.alerts.slice(0, 10)
    };
  }

  /**
   * Check if War Mode is active
   */
  isActive() {
    return this.active;
  }

  // === Broadcast helpers ===

  broadcastActivation() {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('war_mode_activated', {
        position: this.getPositionSummary(),
        timestamp: Date.now()
      });
    }
  }

  broadcastUpdate() {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('war_mode_update', {
        position: this.getPositionSummary(),
        timestamp: Date.now()
      });
    }
  }

  broadcastAlert(alert) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('war_mode_alert', {
        alert,
        position: this.getPositionSummary(),
        timestamp: Date.now()
      });

      // Also trigger sound for critical/warning
      if (alert.severity === 'critical') {
        dashboardWebSocket.broadcast('play_sound', { type: 'critical' });
      } else if (alert.severity === 'warning') {
        dashboardWebSocket.broadcast('play_sound', { type: 'warning' });
      }
    }
  }

  broadcastDeactivation(exitData) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('war_mode_deactivated', {
        exitData,
        timestamp: Date.now()
      });
    }
  }

  // === SMART PROFIT PROTECTION ===

  /**
   * Check if we should auto-arm or tighten trailing stop based on profit level
   * This protects gains automatically without user intervention
   */
  checkSmartProfitProtection(pos) {
    const pp = this.profitProtection;
    const pnl = pos.pnlPercent;

    // Check if trailing stop is already armed for this position
    const existingTrail = trailingStopManager.getPosition(pos.mintAddress);

    // LEVEL 1: Auto-arm at threshold (e.g., +50%)
    if (!pp.hasAutoArmed && pnl >= pp.autoArmThreshold) {
      if (!existingTrail) {
        // ARM THE TRAILING STOP
        trailingStopManager.addPosition({
          mintAddress: pos.mintAddress,
          tokenName: pos.tokenName,
          entryPrice: pos.entryPrice,
          currentPrice: pos.currentPrice,
          tokenAmount: pos.amount || 0,
          mode: 'AUTO',  // Auto-execute when trail is hit
          activationPercent: 0,  // Already activated (we're already in profit)
          trailPercent: pp.autoArmTrailPercent
        });

        pp.hasAutoArmed = true;

        this.alert('PROFIT_PROTECTED', 
          `🛡️ AUTO-ARMED trailing stop at +${pnl.toFixed(0)}% (${pp.autoArmTrailPercent}% trail)`,
          'positive'
        );

        logSuccess(`🛡️ SMART PROTECTION: Auto-armed trailing stop for ${pos.tokenName} at +${pnl.toFixed(1)}%`);

        // Discord notification
        paperTradeNotifier.alertProtection({
          mintAddress: pos.mintAddress,
          tokenName: pos.tokenName,
          pnlPercent: pnl,
          trailPercent: pp.autoArmTrailPercent,
          type: 'ARMED'
        });

        // Broadcast to dashboard
        if (dashboardWebSocket) {
          dashboardWebSocket.broadcast('trailing_stop_armed', {
            mintAddress: pos.mintAddress,
            tokenName: pos.tokenName,
            pnlPercent: pnl,
            trailPercent: pp.autoArmTrailPercent,
            autoArmed: true,
            timestamp: Date.now()
          });
        }
      } else {
        pp.hasAutoArmed = true; // Mark as armed if already exists
      }
    }

    // LEVEL 2: Tighten trail at higher profit (e.g., +100%)
    if (pp.hasAutoArmed && !pp.hasTightened && pnl >= pp.tightenAtThreshold) {
      const trail = trailingStopManager.getPosition(pos.mintAddress);
      if (trail) {
        // Tighten the trailing stop
        trailingStopManager.updateConfig(pos.mintAddress, {
          trailPercent: pp.tightenedTrailPercent
        });

        pp.hasTightened = true;

        this.alert('TRAIL_TIGHTENED',
          `🔒 Trailing stop TIGHTENED at +${pnl.toFixed(0)}% (now ${pp.tightenedTrailPercent}% trail)`,
          'positive'
        );

        logSuccess(`🔒 SMART PROTECTION: Tightened trail for ${pos.tokenName} to ${pp.tightenedTrailPercent}% at +${pnl.toFixed(1)}%`);

        // Discord notification
        paperTradeNotifier.alertProtection({
          mintAddress: pos.mintAddress,
          tokenName: pos.tokenName,
          pnlPercent: pnl,
          trailPercent: pp.tightenedTrailPercent,
          oldTrailPercent: pp.autoArmTrailPercent,
          type: 'TIGHTENED'
        });

        // Broadcast to dashboard
        if (dashboardWebSocket) {
          dashboardWebSocket.broadcast('trailing_stop_tightened', {
            mintAddress: pos.mintAddress,
            tokenName: pos.tokenName,
            pnlPercent: pnl,
            oldTrailPercent: pp.autoArmTrailPercent,
            newTrailPercent: pp.tightenedTrailPercent,
            timestamp: Date.now()
          });
        }
      }
    }
  }

  /**
   * Reset profit protection state (call when entering new position)
   */
  resetProfitProtection() {
    this.profitProtection.hasAutoArmed = false;
    this.profitProtection.hasTightened = false;
  }

  /**
   * Update profit protection config
   */
  updateProfitProtectionConfig(config) {
    Object.assign(this.profitProtection, config);
    logInfo(`🛡️ Profit protection config updated: auto-arm at +${this.profitProtection.autoArmThreshold}%`);
  }

  /**
   * Get profit protection status
   */
  getProfitProtectionStatus() {
    return {
      ...this.profitProtection,
      currentPnl: this.position?.pnlPercent || 0
    };
  }
}

// Export singleton instance
const warMode = new WarMode();
export { warMode };
export default warMode;
