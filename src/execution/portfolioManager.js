// portfolioManager.js - Manages portfolio allocation and risk limits
// A minimal implementation to satisfy the import in index.js

import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import config from '../config.js';

/**
 * Portfolio manager class
 * Manages position sizing, risk limits, and portfolio allocation
 */
class PortfolioManager {
  constructor() {
    // Portfolio settings
    this.settings = {
      totalCapital: 100, // 100% allocation basis
      maxPositions: 5,
      maxMetaExposure: 40, // Maximum % to single meta trend
      maxPositionSize: 20, // Maximum % for any position
      riskLevel: 'standard', // conservative, standard, aggressive
    };
    
    // Account tracking
    this.accountStats = {
      allocatedCapital: 0,
      availableCapital: 100,
      openPositions: 0,
      totalPnL: 0,
      totalPnLPercent: 0,
    };
    
    // Portfolio tracking
    this.metaExposure = new Map(); // meta name -> % allocated
    this.positions = new Map(); // position ID -> position object
    
    // Initialize settings from config if available
    if (config.trading) {
      if (config.trading.maxPositions) {
        this.settings.maxPositions = config.trading.maxPositions;
      }
      
      if (config.trading.maxMetaExposure) {
        this.settings.maxMetaExposure = config.trading.maxMetaExposure;
      }
      
      if (config.trading.riskLevel) {
        this.settings.riskLevel = config.trading.riskLevel;
      }
    }
    
    logInfo('📊 Portfolio manager initialized');
    logInfo(`   Risk Level: ${this.settings.riskLevel}`);
    logInfo(`   Max Positions: ${this.settings.maxPositions}`);
    logInfo(`   Max Position Size: ${this.settings.maxPositionSize}%`);
    logInfo(`   Max Meta Exposure: ${this.settings.maxMetaExposure}%`);
  }

  /**
   * Add a position to the portfolio
   */
  addPosition(id, token, meta, amount) {
    const positionSize = amount || 5; // Default to 5% position size
    
    // Check risk limits
    const riskCheck = this.checkRiskLimits(meta, positionSize);
    if (!riskCheck.allowed) {
      logWarning(`⚠️ Position rejected: ${riskCheck.reason}`);
      return false;
    }
    
    // Add position to tracking
    this.positions.set(id, {
      id,
      token,
      meta,
      amount: positionSize,
      entryTime: Date.now(),
      pnl: 0,
      pnlPercent: 0,
    });
    
    // Update account stats
    this.accountStats.openPositions++;
    this.accountStats.allocatedCapital += positionSize;
    this.accountStats.availableCapital -= positionSize;
    
    // Update meta exposure
    const currentMetaExposure = this.metaExposure.get(meta) || 0;
    this.metaExposure.set(meta, currentMetaExposure + positionSize);
    
    logSuccess(`✅ Added position ${id} for ${token} (${positionSize}% allocation)`);
    return true;
  }

  /**
   * Remove a position from the portfolio
   */
  removePosition(id, pnlPercent = 0) {
    const position = this.positions.get(id);
    if (!position) {
      logWarning(`⚠️ Position ${id} not found`);
      return false;
    }
    
    // Update meta exposure
    const currentMetaExposure = this.metaExposure.get(position.meta) || 0;
    this.metaExposure.set(
      position.meta,
      Math.max(0, currentMetaExposure - position.amount)
    );
    
    // Update account stats
    this.accountStats.openPositions--;
    this.accountStats.allocatedCapital -= position.amount;
    this.accountStats.availableCapital += position.amount;
    
    // Record P&L
    const pnlMessage = pnlPercent > 0 
      ? `+${pnlPercent.toFixed(2)}% profit` 
      : `${pnlPercent.toFixed(2)}% loss`;
      
    logSuccess(`✅ Removed position ${id} with ${pnlMessage}`);
    
    // Remove position
    this.positions.delete(id);
    return true;
  }

  /**
   * Calculate available position size for a new trade
   */
  calculateAvailablePositionSize(meta = 'UNKNOWN') {
    // Check if we've reached max positions
    if (this.accountStats.openPositions >= this.settings.maxPositions) {
      return 0;
    }
    
    // Check available capital
    if (this.accountStats.availableCapital <= 0) {
      return 0;
    }
    
    // Calculate capital constraints
    const byMaxPosition = this.settings.maxPositionSize;
    const byAvailableCapital = this.accountStats.availableCapital;
    
    // Calculate meta exposure constraint
    const currentMetaExposure = this.metaExposure.get(meta) || 0;
    const byMetaExposure = this.settings.maxMetaExposure - currentMetaExposure;
    
    // Return the most restrictive constraint
    const availableSize = Math.min(byMaxPosition, byAvailableCapital, byMetaExposure);
    return Math.max(0, availableSize);
  }

  /**
   * Check if adding a new position would exceed risk limits
   */
  checkRiskLimits(meta = 'UNKNOWN', positionSize = 5) {
    // Check if we've reached max positions
    if (this.accountStats.openPositions >= this.settings.maxPositions) {
      return {
        allowed: false,
        reason: `Maximum ${this.settings.maxPositions} positions reached`
      };
    }
    
    // Check if we have enough available capital
    if (positionSize > this.accountStats.availableCapital) {
      return {
        allowed: false,
        reason: `Not enough available capital (${this.accountStats.availableCapital.toFixed(1)}% available)`
      };
    }
    
    // Check if position exceeds maximum size
    if (positionSize > this.settings.maxPositionSize) {
      return {
        allowed: false,
        reason: `Position size ${positionSize}% exceeds maximum ${this.settings.maxPositionSize}%`
      };
    }
    
    // Check meta exposure
    const currentMetaExposure = this.metaExposure.get(meta) || 0;
    const newMetaExposure = currentMetaExposure + positionSize;
    
    if (newMetaExposure > this.settings.maxMetaExposure) {
      return {
        allowed: false,
        reason: `Would exceed maximum exposure to ${meta} meta (${newMetaExposure.toFixed(1)}% > ${this.settings.maxMetaExposure}%)`
      };
    }
    
    return {
      allowed: true
    };
  }

  /**
   * Get recommended portfolio allocation for a new position
   */
  getRecommendedAllocation(opportunityScore = 75, meta = 'UNKNOWN') {
    // Get base allocation by score
    let baseAllocation = 2; // Default
    
    // Adjust based on opportunity score
    if (opportunityScore >= 90) baseAllocation = 10;
    else if (opportunityScore >= 85) baseAllocation = 8;
    else if (opportunityScore >= 80) baseAllocation = 6;
    else if (opportunityScore >= 75) baseAllocation = 4;
    
    // Adjust based on risk level
    let riskMultiplier = 1.0; // Standard
    if (this.settings.riskLevel === 'conservative') riskMultiplier = 0.75;
    if (this.settings.riskLevel === 'aggressive') riskMultiplier = 1.5;
    
    // Calculate recommended size
    let recommendedSize = baseAllocation * riskMultiplier;
    
    // Check available size
    const availableSize = this.calculateAvailablePositionSize(meta);
    recommendedSize = Math.min(recommendedSize, availableSize);
    
    return {
      recommendedSize,
      availableSize,
      baseAllocation,
      riskMultiplier
    };
  }

  /**
   * Update portfolio settings
   */
  updateSettings(newSettings = {}) {
    // Update only provided settings
    if (newSettings.maxPositions) {
      this.settings.maxPositions = newSettings.maxPositions;
    }
    
    if (newSettings.maxMetaExposure) {
      this.settings.maxMetaExposure = newSettings.maxMetaExposure;
    }
    
    if (newSettings.maxPositionSize) {
      this.settings.maxPositionSize = newSettings.maxPositionSize;
    }
    
    if (newSettings.riskLevel) {
      this.settings.riskLevel = newSettings.riskLevel;
    }
    
    logInfo(`📊 Portfolio settings updated - Risk Level: ${this.settings.riskLevel}`);
    return this.settings;
  }

  /**
   * Get portfolio summary
   */
  getPortfolioSummary() {
    return {
      // Account stats
      allocatedCapital: this.accountStats.allocatedCapital,
      availableCapital: this.accountStats.availableCapital,
      openPositions: this.accountStats.openPositions,
      totalPnL: this.accountStats.totalPnL,
      totalPnLPercent: this.accountStats.totalPnLPercent,
      
      // Settings
      maxPositions: this.settings.maxPositions,
      maxPositionSize: this.settings.maxPositionSize,
      maxMetaExposure: this.settings.maxMetaExposure,
      riskLevel: this.settings.riskLevel,
      
      // Meta exposure
      metaExposure: Array.from(this.metaExposure.entries()).map(([meta, exposure]) => ({
        meta,
        exposure
      })),
      
      // Active positions
      positions: Array.from(this.positions.values())
    };
  }
}

// Export the portfolio manager interface expected by index.js
export const portfolioManager = new PortfolioManager();
export default portfolioManager;
