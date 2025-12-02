/**
 * Trailing Stop Manager
 * Phase 4: Intelligent trailing stop system for position management
 *
 * Modes:
 * - MANUAL: Alerts only (user executes trades)
 * - AUTO: Automatic execution via Jupiter
 *
 * Features:
 * - Configurable activation threshold (e.g., start trailing after +20%)
 * - Adjustable trail percentage
 * - Momentum-aware stop tightening
 * - Position-specific configurations
 */

import { EventEmitter } from 'events';
import { tradeExecutor } from './tradeExecutor.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';

class TrailingStopManager extends EventEmitter {
  constructor() {
    super();

    // Active trailing stops: mintAddress → TrailingStop config
    this.positions = new Map();

    // Default settings - AGGRESSIVE for pump.fun
    this.defaults = {
      mode: 'AUTO',               // 'MANUAL' or 'AUTO' - AUTO executes immediately
      activationPercent: 0,       // Already activated when added by smart protection
      trailPercent: 15,           // Trail by 15% (matches smart protection)
      minimumTrailPercent: 8,     // Tighten to 8% on strong momentum
      momentumTightening: true,   // Enable momentum-based tightening
      partialSellPercent: 100,    // Sell 100% on trail hit (full exit to prevent rug)
      fullExitOnSecondHit: true   // Full exit on second trail hit
    };

    // Monitoring interval
    this.checkInterval = null;
    this.CHECK_INTERVAL_MS = 2000; // Check every 2 seconds
  }

  /**
   * Start monitoring positions
   */
  start() {
    if (this.checkInterval) return;

    this.checkInterval = setInterval(() => this.checkAllPositions(), this.CHECK_INTERVAL_MS);
    logSuccess('Trailing stop manager started');
  }

  /**
   * Stop monitoring
   */
  stop() {
    if (this.checkInterval) {
      clearInterval(this.checkInterval);
      this.checkInterval = null;
    }
    logInfo('Trailing stop manager stopped');
  }

  /**
   * Add a trailing stop for a position
   * @param {object} params - Position parameters
   */
  addPosition({
    mintAddress,
    tokenName,
    entryPrice,
    currentPrice,
    tokenAmount,
    mode = null,
    activationPercent = null,
    trailPercent = null
  }) {
    const config = {
      mintAddress,
      tokenName,
      entryPrice,
      highWaterMark: currentPrice,
      currentPrice,
      tokenAmount,
      remainingAmount: tokenAmount,

      // Settings (use provided or defaults)
      mode: mode || this.defaults.mode,
      activationPercent: activationPercent ?? this.defaults.activationPercent,
      trailPercent: trailPercent ?? this.defaults.trailPercent,
      currentTrailPercent: trailPercent ?? this.defaults.trailPercent,

      // State
      isActivated: false,
      trailPrice: 0,
      hitCount: 0,
      createdAt: Date.now(),
      lastUpdate: Date.now()
    };

    // Calculate initial gain and check if already activated
    const gainPercent = ((currentPrice - entryPrice) / entryPrice) * 100;
    if (gainPercent >= config.activationPercent) {
      config.isActivated = true;
      config.trailPrice = currentPrice * (1 - config.trailPercent / 100);
      logInfo(`Trailing stop activated immediately for ${tokenName} (already at +${gainPercent.toFixed(1)}%)`);
    }

    this.positions.set(mintAddress, config);
    logSuccess(`Trailing stop added for ${tokenName} (${config.mode} mode, ${config.activationPercent}% activation)`);

    // Emit event
    this.emit('position_added', config);

    // Start monitoring if not already running
    if (!this.checkInterval) {
      this.start();
    }

    return config;
  }

  /**
   * Update position with new price data
   * @param {string} mintAddress - Token mint address
   * @param {number} currentPrice - Current token price
   * @param {object} momentum - Optional momentum data for tightening
   */
  updatePrice(mintAddress, currentPrice, momentum = null) {
    const position = this.positions.get(mintAddress);
    if (!position) return null;

    position.currentPrice = currentPrice;
    position.lastUpdate = Date.now();

    const gainPercent = ((currentPrice - position.entryPrice) / position.entryPrice) * 100;

    // Check for activation
    if (!position.isActivated && gainPercent >= position.activationPercent) {
      position.isActivated = true;
      position.highWaterMark = currentPrice;
      position.trailPrice = currentPrice * (1 - position.trailPercent / 100);

      logSuccess(`Trailing stop ACTIVATED for ${position.tokenName} at +${gainPercent.toFixed(1)}%`);

      this.emit('trail_activated', {
        ...position,
        gainPercent
      });

      // Alert via WebSocket
      dashboardWebSocket.broadcastPositionAlert({
        tokenName: position.tokenName,
        type: 'trail_activated',
        plPercent: gainPercent,
        message: `Trailing stop activated at +${gainPercent.toFixed(1)}%`
      });
    }

    // Update trailing stop if activated
    if (position.isActivated) {
      // Update high water mark
      if (currentPrice > position.highWaterMark) {
        position.highWaterMark = currentPrice;

        // Apply momentum tightening if enabled
        let effectiveTrailPercent = position.trailPercent;
        if (this.defaults.momentumTightening && momentum) {
          effectiveTrailPercent = this.calculateDynamicTrail(position, momentum, gainPercent);
        }

        position.currentTrailPercent = effectiveTrailPercent;
        position.trailPrice = currentPrice * (1 - effectiveTrailPercent / 100);

        logInfo(`${position.tokenName}: New high ${currentPrice.toFixed(8)}, trail at ${position.trailPrice.toFixed(8)} (${effectiveTrailPercent.toFixed(1)}%)`);
      }

      // Check if trail price hit
      if (currentPrice <= position.trailPrice) {
        return this.handleTrailHit(position);
      }
    }

    return {
      position,
      gainPercent,
      activated: position.isActivated,
      trailPrice: position.trailPrice
    };
  }

  /**
   * Calculate dynamic trail percent based on momentum
   */
  calculateDynamicTrail(position, momentum, gainPercent) {
    let trail = position.trailPercent;

    // Tighten on strong upward momentum
    if (momentum.velocity > 0.5) {
      trail = Math.max(this.defaults.minimumTrailPercent, trail * 0.8);
    }

    // Tighten more at higher gains (protect profits)
    if (gainPercent > 100) {
      trail = Math.max(this.defaults.minimumTrailPercent, trail * 0.7);
    } else if (gainPercent > 50) {
      trail = Math.max(this.defaults.minimumTrailPercent, trail * 0.85);
    }

    // Widen slightly on negative momentum (give room)
    if (momentum.velocity < -0.3) {
      trail = Math.min(position.trailPercent * 1.2, 20);
    }

    return trail;
  }

  /**
   * Handle when trail price is hit
   */
  async handleTrailHit(position) {
    position.hitCount++;
    const currentGain = ((position.currentPrice - position.entryPrice) / position.entryPrice) * 100;

    logWarning(`TRAIL HIT for ${position.tokenName} at +${currentGain.toFixed(1)}% (hit #${position.hitCount})`);

    // Emit event
    this.emit('trail_hit', {
      ...position,
      gainPercent: currentGain,
      hitNumber: position.hitCount
    });

    // Alert via WebSocket
    dashboardWebSocket.broadcastPositionAlert({
      tokenName: position.tokenName,
      type: 'trail_hit',
      plPercent: currentGain,
      message: `Trailing stop hit at +${currentGain.toFixed(1)}% (hit #${position.hitCount})`
    });

    // Execute based on mode
    if (position.mode === 'AUTO') {
      return this.executeAutoSell(position);
    } else {
      // MANUAL mode - just alert
      return {
        action: 'ALERT',
        position,
        message: `Manual mode: Consider selling ${position.tokenName} at +${currentGain.toFixed(1)}%`
      };
    }
  }

  /**
   * Execute automatic sell in AUTO mode
   */
  async executeAutoSell(position) {
    try {
      const isFirstHit = position.hitCount === 1;
      const percentToSell = isFirstHit && this.defaults.partialSellPercent < 100
        ? this.defaults.partialSellPercent
        : 100;

      const amountToSell = position.remainingAmount * (percentToSell / 100);

      logInfo(`AUTO executing ${percentToSell}% sell of ${position.tokenName}`);

      // Execute via trade executor
      const result = await tradeExecutor.sell(position.mintAddress, amountToSell, {
        slippageBps: 150 // Slightly higher slippage for fast execution
      });

      if (result.success) {
        position.remainingAmount -= amountToSell;

        logSuccess(`AUTO SELL executed: ${percentToSell}% of ${position.tokenName}`);

        this.emit('auto_sell', {
          ...position,
          percentSold: percentToSell,
          txSignature: result.signature
        });

        // Remove position if fully sold
        if (position.remainingAmount <= 0 || percentToSell === 100) {
          this.removePosition(position.mintAddress);
        } else if (this.defaults.fullExitOnSecondHit && position.hitCount >= 2) {
          // Full exit on second hit
          logInfo('Second hit - executing full exit');
          return this.executeAutoSell(position);
        }

        return {
          action: 'SOLD',
          percentSold: percentToSell,
          signature: result.signature,
          remaining: position.remainingAmount
        };
      } else {
        logError(`AUTO SELL failed: ${result.error}`);
        return {
          action: 'FAILED',
          error: result.error
        };
      }
    } catch (error) {
      logError(`Auto sell error: ${error.message}`);
      return {
        action: 'ERROR',
        error: error.message
      };
    }
  }

  /**
   * Remove a position from tracking
   */
  removePosition(mintAddress) {
    const position = this.positions.get(mintAddress);
    if (position) {
      this.positions.delete(mintAddress);
      logInfo(`Trailing stop removed for ${position.tokenName}`);

      this.emit('position_removed', position);

      // Stop monitoring if no positions left
      if (this.positions.size === 0) {
        this.stop();
      }
    }
  }

  /**
   * Update position configuration
   */
  updateConfig(mintAddress, updates) {
    const position = this.positions.get(mintAddress);
    if (!position) return null;

    // Updatable fields
    const allowed = ['mode', 'activationPercent', 'trailPercent', 'tokenAmount'];
    for (const [key, value] of Object.entries(updates)) {
      if (allowed.includes(key)) {
        position[key] = value;
      }
    }

    // Recalculate trail price if active
    if (position.isActivated && updates.trailPercent) {
      position.trailPrice = position.highWaterMark * (1 - position.trailPercent / 100);
    }

    position.lastUpdate = Date.now();
    logInfo(`Updated trailing stop config for ${position.tokenName}`);

    return position;
  }

  /**
   * Check all positions for trail hits
   */
  checkAllPositions() {
    // This method is called periodically
    // Price updates come from external sources via updatePrice()
    // Just emit status for debugging
    if (this.positions.size > 0) {
      const active = Array.from(this.positions.values()).filter(p => p.isActivated);
      // Silent check - logging would be too noisy
    }
  }

  /**
   * Get position status
   */
  getPosition(mintAddress) {
    const position = this.positions.get(mintAddress);
    if (!position) return null;

    const gainPercent = ((position.currentPrice - position.entryPrice) / position.entryPrice) * 100;
    const distanceToTrail = position.isActivated
      ? ((position.currentPrice - position.trailPrice) / position.currentPrice) * 100
      : null;

    return {
      ...position,
      gainPercent,
      distanceToTrail
    };
  }

  /**
   * Get all positions
   */
  getAllPositions() {
    return Array.from(this.positions.values()).map(p => this.getPosition(p.mintAddress));
  }

  /**
   * Get stats
   */
  getStats() {
    const positions = Array.from(this.positions.values());
    const activated = positions.filter(p => p.isActivated);
    const autoMode = positions.filter(p => p.mode === 'AUTO');

    return {
      totalPositions: positions.length,
      activatedCount: activated.length,
      autoModeCount: autoMode.length,
      manualModeCount: positions.length - autoMode.length,
      isRunning: this.checkInterval !== null
    };
  }

  /**
   * Set default mode for new positions
   */
  setDefaultMode(mode) {
    if (!['MANUAL', 'AUTO'].includes(mode)) {
      throw new Error('Mode must be MANUAL or AUTO');
    }
    this.defaults.mode = mode;
    logInfo(`Default trailing stop mode set to ${mode}`);
  }

  /**
   * Update default settings
   */
  updateDefaults(settings) {
    Object.assign(this.defaults, settings);
    logInfo('Default trailing stop settings updated');
    return this.defaults;
  }
}

// Singleton instance
export const trailingStopManager = new TrailingStopManager();
export default trailingStopManager;
