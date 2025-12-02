import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import db from '../database/connection.js';

/**
 * Track trading outcomes to learn what signals predict success
 */
export class TradeOutcomeTracker {
  constructor() {
    this.activePositions = new Map(); // mint -> position data
    this.historicalTrades = [];
  }

  /**
   * Record entering a position
   */
  async recordEntry(tokenData, opportunityScore, entryPrice, entryTime = Date.now()) {
    const position = {
      mintAddress: tokenData.mint_address,
      tokenName: tokenData.name,
      metaTrend: tokenData.metaTrend,
      trendStatus: tokenData.trendStatus,
      positionInTrend: tokenData.positionInTrend,
      
      // Entry data
      entryTime,
      entryPrice,
      
      // Signals at entry
      opportunityScore: opportunityScore.score,
      scoreBreakdown: opportunityScore.breakdown,
      momentumScore: tokenData.momentumScore,
      buyerQuality: tokenData.buyerComposition?.quality,
      botPercentage: tokenData.buyerComposition?.botPercentage,
      rotationCount: tokenData.rotationCount || 0,
      
      // Initial metrics
      entryMarketCap: tokenData.marketCap,
      entryHolderCount: tokenData.holderCount,
      
      // Outcome (to be filled when exiting)
      exitTime: null,
      exitPrice: null,
      profitLoss: null,
      profitLossPercent: null,
      holdTime: null,
      outcome: 'active' // active, win, loss, breakeven
    };
    
    this.activePositions.set(tokenData.mint_address, position);
    
    // Save to database for persistence
    await this.savePositionToDatabase(position);
    
    logSuccess(`📝 Recorded entry: ${tokenData.name} at $${entryPrice}`);
    
    return position;
  }

  /**
   * Record exiting a position
   */
  async recordExit(mintAddress, exitPrice, exitTime = Date.now()) {
    const position = this.activePositions.get(mintAddress);
    
    if (!position) {
      logWarning(`No active position found for ${mintAddress}`);
      return null;
    }
    
    // Calculate outcome
    const profitLoss = exitPrice - position.entryPrice;
    const profitLossPercent = ((exitPrice - position.entryPrice) / position.entryPrice) * 100;
    const holdTime = exitTime - position.entryTime;
    
    // Determine outcome category
    let outcome;
    if (profitLossPercent > 10) {
      outcome = 'big_win'; // >10% profit
    } else if (profitLossPercent > 2) {
      outcome = 'win'; // 2-10% profit
    } else if (profitLossPercent > -2) {
      outcome = 'breakeven'; // -2% to 2%
    } else if (profitLossPercent > -10) {
      outcome = 'loss'; // -2% to -10%
    } else {
      outcome = 'big_loss'; // <-10%
    }
    
    // Update position
    position.exitTime = exitTime;
    position.exitPrice = exitPrice;
    position.profitLoss = profitLoss;
    position.profitLossPercent = profitLossPercent;
    position.holdTime = holdTime;
    position.outcome = outcome;
    
    // Move to historical trades
    this.historicalTrades.push(position);
    this.activePositions.delete(mintAddress);
    
    // Update database
    await this.updatePositionOutcome(mintAddress, position);
    
    logSuccess(`💰 Recorded exit: ${position.tokenName} - ${outcome.toUpperCase()} (${profitLossPercent.toFixed(1)}%)`);
    
    return position;
  }

  /**
   * Analyze which signals predict successful trades
   */
  analyzeSignalPerformance() {
    if (this.historicalTrades.length < 10) {
      return null; // Need at least 10 trades for meaningful analysis
    }
    
    const wins = this.historicalTrades.filter(t => t.outcome === 'win' || t.outcome === 'big_win');
    const losses = this.historicalTrades.filter(t => t.outcome === 'loss' || t.outcome === 'big_loss');
    
    const analysis = {
      totalTrades: this.historicalTrades.length,
      winRate: (wins.length / this.historicalTrades.length) * 100,
      
      // Average scores for winners vs losers
      avgScoreWinners: this.average(wins.map(t => t.opportunityScore)),
      avgScoreLosers: this.average(losses.map(t => t.opportunityScore)),
      
      // Momentum score correlation
      avgMomentumWinners: this.average(wins.map(t => t.momentumScore)),
      avgMomentumLosers: this.average(losses.map(t => t.momentumScore)),
      
      // Position in trend correlation
      avgPositionWinners: this.average(wins.map(t => t.positionInTrend)),
      avgPositionLosers: this.average(losses.map(t => t.positionInTrend)),
      
      // Buyer quality correlation
      excellentBuyerWinRate: this.calculateWinRateForQuality('excellent'),
      goodBuyerWinRate: this.calculateWinRateForQuality('good'),
      mixedBuyerWinRate: this.calculateWinRateForQuality('mixed'),
      poorBuyerWinRate: this.calculateWinRateForQuality('poor'),
      
      // Meta performance
      bestPerformingMetas: this.getBestPerformingMetas(),
      worstPerformingMetas: this.getWorstPerformingMetas()
    };
    
    return analysis;
  }

  /**
   * Get recommended threshold adjustments based on performance
   */
  getThresholdRecommendations() {
    const analysis = this.analyzeSignalPerformance();
    if (!analysis) return null;
    
    const recommendations = [];
    
    // If high-scoring opportunities aren't performing, lower threshold
    if (analysis.avgScoreWinners < 75 && analysis.winRate > 50) {
      recommendations.push({
        type: 'opportunity_score_threshold',
        current: 75,
        recommended: Math.max(60, Math.floor(analysis.avgScoreWinners - 5)),
        reason: `Winners average ${analysis.avgScoreWinners.toFixed(1)}, consider lowering threshold`
      });
    }
    
    // If early positions perform much better, emphasize position scoring
    if (analysis.avgPositionWinners < 4 && analysis.avgPositionLosers > 6) {
      recommendations.push({
        type: 'position_weight',
        reason: 'Early positions (1-3) significantly outperform late entries'
      });
    }
    
    // If buyer quality shows strong correlation, increase its weight
    if (analysis.excellentBuyerWinRate > analysis.poorBuyerWinRate + 30) {
      recommendations.push({
        type: 'buyer_quality_weight',
        reason: `Excellent buyer quality has ${analysis.excellentBuyerWinRate.toFixed(1)}% win rate vs ${analysis.poorBuyerWinRate.toFixed(1)}% for poor`
      });
    }
    
    return recommendations;
  }

  // Helper methods
  average(arr) {
    if (arr.length === 0) return 0;
    return arr.reduce((sum, val) => sum + val, 0) / arr.length;
  }

  calculateWinRateForQuality(quality) {
    const tradesWithQuality = this.historicalTrades.filter(t => t.buyerQuality === quality);
    if (tradesWithQuality.length === 0) return 0;
    
    const wins = tradesWithQuality.filter(t => t.outcome === 'win' || t.outcome === 'big_win');
    return (wins.length / tradesWithQuality.length) * 100;
  }

  getBestPerformingMetas() {
    const metaPerformance = new Map();
    
    for (const trade of this.historicalTrades) {
      if (!trade.metaTrend) continue;
      
      if (!metaPerformance.has(trade.metaTrend)) {
        metaPerformance.set(trade.metaTrend, { wins: 0, total: 0 });
      }
      
      const stats = metaPerformance.get(trade.metaTrend);
      stats.total++;
      if (trade.outcome === 'win' || trade.outcome === 'big_win') {
        stats.wins++;
      }
    }
    
    return Array.from(metaPerformance.entries())
      .map(([meta, stats]) => ({
        meta,
        winRate: (stats.wins / stats.total) * 100,
        sampleSize: stats.total
      }))
      .filter(m => m.sampleSize >= 3) // At least 3 trades
      .sort((a, b) => b.winRate - a.winRate)
      .slice(0, 5);
  }

  getWorstPerformingMetas() {
    // Similar to getBestPerformingMetas but sorted ascending
    const metaPerformance = new Map();
    
    for (const trade of this.historicalTrades) {
      if (!trade.metaTrend) continue;
      
      if (!metaPerformance.has(trade.metaTrend)) {
        metaPerformance.set(trade.metaTrend, { wins: 0, total: 0 });
      }
      
      const stats = metaPerformance.get(trade.metaTrend);
      stats.total++;
      if (trade.outcome === 'win' || trade.outcome === 'big_win') {
        stats.wins++;
      }
    }
    
    return Array.from(metaPerformance.entries())
      .map(([meta, stats]) => ({
        meta,
        winRate: (stats.wins / stats.total) * 100,
        sampleSize: stats.total
      }))
      .filter(m => m.sampleSize >= 3)
      .sort((a, b) => a.winRate - b.winRate)
      .slice(0, 5);
  }

  async savePositionToDatabase(position) {
    // Save to trades table for persistence
    try {
      await db.query(
        `INSERT INTO trades (
          mint_address, token_name, meta_trend, trend_status, position_in_trend,
          entry_time, entry_price, opportunity_score, momentum_score,
          buyer_quality, bot_percentage, rotation_count,
          entry_market_cap, entry_holder_count, outcome
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
        [
          position.mintAddress, position.tokenName, position.metaTrend,
          position.trendStatus, position.positionInTrend, position.entryTime,
          position.entryPrice, position.opportunityScore, position.momentumScore,
          position.buyerQuality, position.botPercentage, position.rotationCount,
          position.entryMarketCap, position.entryHolderCount, position.outcome
        ]
      );
    } catch (error) {
      logWarning(`Failed to save position to database: ${error.message}`);
    }
  }

  async updatePositionOutcome(mintAddress, position) {
    try {
      await db.query(
        `UPDATE trades SET
          exit_time = $1, exit_price = $2, profit_loss = $3,
          profit_loss_percent = $4, hold_time = $5, outcome = $6
        WHERE mint_address = $7`,
        [
          position.exitTime, position.exitPrice, position.profitLoss,
          position.profitLossPercent, position.holdTime, position.outcome,
          mintAddress
        ]
      );
    } catch (error) {
      logWarning(`Failed to update position outcome: ${error.message}`);
    }
  }
}

export const tradeOutcomeTracker = new TradeOutcomeTracker();
export default tradeOutcomeTracker;
