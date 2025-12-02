import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { tradeExecutionWorkflow } from './tradeExecutionWorkflow.js';
import config from '../config.js';

/**
 * Manages the overall portfolio of positions and risk exposure
 */
export class PortfolioManager {
  constructor() {
    // Portfolio settings
    this.settings = {
      totalCapital: 100, // 100% allocation basis (percentages of total portfolio)
      maxPositions: 5, // Maximum concurrent positions
      maxMetaExposure: 40, // Maximum percentage allocation to a single meta trend
      maxPositionSize: 20, // Maximum size for any single position
      riskLevel: 'standard', // conservative, standard, aggressive
    };
    
    // Account tracking
    this.accountStats = {
      allocatedCapital: 0, // % of capital allocated
      availableCapital: 100, // % of capital available
      openPositions: 0, // Number of open positions
      totalPnL: 0, // Overall P&L
      totalPnLPercent: 0, // Overall P&L as percentage
    };
    
    // Exposure tracking
    this.metaExposure = new Map(); // meta name -> % allocated
    this.positionMap = new Map(); // workflow ID -> position stats
    
    // Trade statistics
    this.tradeStats = {
      totalTrades: 0,
      wins: 0,
      losses: 0,
      bestTrade: 0, // best % gain
      worstTrade: 0, // worst % loss
      winRate: 0,
      avgWin: 0,
      avgLoss: 0,
      profitFactor: 0, // sum of wins / sum of losses
    };
  }

  /**
   * Update portfolio stats based on active workflows
   */
  updatePortfolioStats() {
    // Reset stats for recalculation
    this.accountStats.allocatedCapital = 0;
    this.accountStats.openPositions = 0;
    this.accountStats.totalPnL = 0;
    this.metaExposure.clear();
    this.positionMap.clear();
    
    let totalPositionValue = 0;
    let totalInitialValue = 0;
    
    // Process each active workflow
    const activeWorkflows = tradeExecutionWorkflow.getAllWorkflows()
      .filter(wf => wf.entryComplete && !wf.exitComplete);
      
    for (const workflow of activeWorkflows) {
      // Only count positions with entry completed
      if (!workflow.entryComplete) continue;
      
      this.accountStats.openPositions++;
      const positionValue = workflow.positionSize;
      this.accountStats.allocatedCapital += positionValue;
      this.positionMap.set(workflow.id, {
        id: workflow.id,
        tokenName: workflow.tokenName,
        meta: workflow.metaTrend,
        allocation: positionValue,
        currentPnL: workflow.currentPnL,
        currentPnLPercent: workflow.currentPnLPercent,
      });
      
      // Track meta exposure
      const metaName = workflow.metaTrend || 'UNCATEGORIZED';
      const currentMetaExposure = this.metaExposure.get(metaName) || 0;
      this.metaExposure.set(metaName, currentMetaExposure + positionValue);
      
      // Add to P&L calculations
      if (workflow.entryPrice && workflow.currentPrice) {
        const initialValue = workflow.positionSize;
        const currentValue = initialValue * (1 + workflow.currentPnLPercent / 100);
        
        totalPositionValue += currentValue;
        totalInitialValue += initialValue;
      }
    }
    
    // Update available capital
    this.accountStats.availableCapital = 100 - this.accountStats.allocatedCapital;
    
    // Calculate total P&L
    if (totalInitialValue > 0) {
      this.accountStats.totalPnL = totalPositionValue - totalInitialValue;
      this.accountStats.totalPnLPercent = ((totalPositionValue / totalInitialValue) - 1) * 100;
    }
    
    return this.accountStats;
  }

  /**
   * Calculate trade statistics
   */
  calculateTradeStats() {
    // Get all completed workflows
    const completedWorkflows = tradeExecutionWorkflow.getAllWorkflows()
      .filter(wf => wf.entryComplete && wf.exitComplete);
    
    this.tradeStats.totalTrades = completedWorkflows.length;
    
    if (this.tradeStats.totalTrades === 0) {
      return this.tradeStats;
    }
    
    // Calculate win/loss stats
    const wins = completedWorkflows.filter(wf => wf.currentPnLPercent > 0);
    const losses = completedWorkflows.filter(wf => wf.currentPnLPercent <= 0);
    
    this.tradeStats.wins = wins.length;
    this.tradeStats.losses = losses.length;
    this.tradeStats.winRate = (wins.length / completedWorkflows.length) * 100;
    
    // Find best and worst trades
    this.tradeStats.bestTrade = Math.max(...completedWorkflows.map(wf => wf.currentPnLPercent));
    this.tradeStats.worstTrade = Math.min(...completedWorkflows.map(wf => wf.currentPnLPercent));
    
    // Calculate averages
    if (wins.length > 0) {
      this.tradeStats.avgWin = wins.reduce((sum, wf) => sum + wf.currentPnLPercent, 0) / wins.length;
    }
    
    if (losses.length > 0) {
      this.tradeStats.avgLoss = Math.abs(
        losses.reduce((sum, wf) => sum + wf.currentPnLPercent, 0) / losses.length
      );
    }
    
    // Calculate profit factor
    const totalWins = wins.reduce((sum, wf) => sum + wf.currentPnL, 0);
    const totalLosses = Math.abs(losses.reduce((sum, wf) => sum + wf.currentPnL, 0));
    
    if (totalLosses > 0) {
      this.tradeStats.profitFactor = totalWins / totalLosses;
    }
    
    return this.tradeStats;
  }

  /**
   * Calculate available position size for a new trade
   */
  calculateAvailablePositionSize(metaTrend) {
    this.updatePortfolioStats();
    
    // Check if we've reached max positions
    if (this.accountStats.openPositions >= this.settings.maxPositions) {
      logWarning('⚠️ Cannot open new position - maximum number of positions reached');
      return 0;
    }
    
    // Check available capital
    if (this.accountStats.availableCapital <= 0) {
      logWarning('⚠️ Cannot open new position - no available capital');
      return 0;
    }
    
    // Calculate capital constraints
    const byMaxPosition = this.settings.maxPositionSize;
    const byAvailableCapital = this.accountStats.availableCapital;
    
    // Calculate meta exposure constraint
    const currentMetaExposure = this.metaExposure.get(metaTrend) || 0;
    const byMetaExposure = this.settings.maxMetaExposure - currentMetaExposure;
    
    // Return the most restrictive constraint
    const availableSize = Math.min(byMaxPosition, byAvailableCapital, byMetaExposure);
    
    return Math.max(0, availableSize);
  }

  /**
   * Check if adding a new position would exceed risk limits
   */
  checkRiskLimits(metaTrend, positionSize) {
    this.updatePortfolioStats();
    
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
    const currentMetaExposure = this.metaExposure.get(metaTrend) || 0;
    const newMetaExposure = currentMetaExposure + positionSize;
    
    if (newMetaExposure > this.settings.maxMetaExposure) {
      return {
        allowed: false,
        reason: `Would exceed maximum exposure to ${metaTrend} meta (${currentMetaExposure.toFixed(1)}% + ${positionSize.toFixed(1)}% > ${this.settings.maxMetaExposure}%)`
      };
    }
    
    return {
      allowed: true
    };
  }

  /**
   * Get recommended portfolio allocation for a new position
   */
  getRecommendedAllocation(opportunityScore, metaTrend) {
    const baseAllocation = this.getBaseAllocationByScore(opportunityScore);
    const availableSize = this.calculateAvailablePositionSize(metaTrend);
    const riskMultiplier = this.getRiskMultiplier();
    
    let recommendedSize = baseAllocation * riskMultiplier;
    
    // Cap at available size
    recommendedSize = Math.min(recommendedSize, availableSize);
    
    return {
      recommendedSize,
      availableSize,
      baseAllocation,
      riskMultiplier,
      maxPositionSize: this.settings.maxPositionSize,
      maxMetaExposure: this.settings.maxMetaExposure,
      riskLevel: this.settings.riskLevel
    };
  }

  /**
   * Get base allocation percentage by opportunity score
   */
  getBaseAllocationByScore(score) {
    if (score >= 90) return 10; // 10% for 90+
    if (score >= 85) return 8;  // 8% for 85-89
    if (score >= 80) return 6;  // 6% for 80-84
    if (score >= 75) return 4;  // 4% for 75-79
    return 2;                   // 2% for <75
  }

  /**
   * Get risk multiplier based on risk level setting
   */
  getRiskMultiplier() {
    switch (this.settings.riskLevel) {
      case 'conservative': return 0.75;
      case 'aggressive': return 1.5;
      default: return 1.0; // standard
    }
  }

  /**
   * Update portfolio risk settings
   */
  updateSettings(newSettings) {
    // Update only provided settings
    this.settings = {
      ...this.settings,
      ...newSettings
    };
    
    logInfo(`📊 Portfolio settings updated - Risk Level: ${this.settings.riskLevel}`);
    logInfo(`   Max Positions: ${this.settings.maxPositions}`);
    logInfo(`   Max Position Size: ${this.settings.maxPositionSize}%`);
    logInfo(`   Max Meta Exposure: ${this.settings.maxMetaExposure}%`);
    
    return this.settings;
  }

  /**
   * Get position recommendations for rebalancing
   */
  getRebalancingRecommendations() {
    this.updatePortfolioStats();
    
    const recommendations = [];
    
    // Check for overexposed metas
    for (const [meta, exposure] of this.metaExposure.entries()) {
      if (exposure > this.settings.maxMetaExposure) {
        const overexposure = exposure - this.settings.maxMetaExposure;
        recommendations.push({
          type: 'reduce_meta_exposure',
          meta,
          currentExposure: exposure,
          targetExposure: this.settings.maxMetaExposure,
          overexposure,
          message: `Consider reducing ${meta} exposure by ${overexposure.toFixed(1)}%`
        });
      }
    }
    
    // Check for overall portfolio allocation
    if (this.accountStats.allocatedCapital > 80 && this.accountStats.allocatedCapital < 90) {
      recommendations.push({
        type: 'high_allocation',
        currentAllocation: this.accountStats.allocatedCapital,
        message: `Portfolio allocation at ${this.accountStats.allocatedCapital.toFixed(1)}% - consider taking profits on underperforming positions`
      });
    } else if (this.accountStats.allocatedCapital >= 90) {
      recommendations.push({
        type: 'very_high_allocation',
        currentAllocation: this.accountStats.allocatedCapital,
        message: `ALERT: Portfolio allocation at ${this.accountStats.allocatedCapital.toFixed(1)}% - strongly recommended to reduce exposure`
      });
    }
    
    // Identify underperforming positions
    const positions = Array.from(this.positionMap.values());
    const underperformers = positions.filter(pos => 
      pos.currentPnLPercent < -10 || // 10% loss
      (pos.currentPnLPercent < 0 && this.getWorkflowHoldTime(pos.id) > 60 * 60 * 1000) // losing + held for over 1 hour
    );
    
    for (const position of underperformers) {
      recommendations.push({
        type: 'underperforming_position',
        position,
        holdTime: this.formatHoldTime(this.getWorkflowHoldTime(position.id)),
        message: `Consider closing ${position.tokenName} position (${position.currentPnLPercent.toFixed(1)}%, held for ${this.formatHoldTime(this.getWorkflowHoldTime(position.id))})`
      });
    }
    
    return recommendations;
  }

  /**
   * Get hold time for a workflow
   */
  getWorkflowHoldTime(workflowId) {
    const workflow = tradeExecutionWorkflow.getWorkflowById(workflowId);
    if (!workflow || !workflow.entryTime) return 0;
    
    return Date.now() - workflow.entryTime;
  }

  /**
   * Format hold time from milliseconds to readable duration
   */
  formatHoldTime(ms) {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m`;
    return `${seconds}s`;
  }

  /**
   * Get portfolio summary report
   */
  getPortfolioSummary() {
    this.updatePortfolioStats();
    this.calculateTradeStats();
    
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
      positions: Array.from(this.positionMap.values()),
      
      // Trade stats
      tradeStats: this.tradeStats,
      
      // Recommendations
      recommendations: this.getRebalancingRecommendations()
    };
  }
}

export const portfolioManager = new PortfolioManager();
export default portfolioManager;
