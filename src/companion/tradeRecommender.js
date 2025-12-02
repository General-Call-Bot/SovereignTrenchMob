import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { notificationManager } from '../notifications/notificationManager.js';

/**
 * Generate and track trade recommendations
 */

export class TradeRecommender {
  constructor() {
    this.activeRecommendations = new Map();
    this.recommendationHistory = [];
    this.nextRecommendationId = 1;
  }

  /**
   * Generate a trade recommendation for a high-scoring token
   */
  async generateRecommendation(tokenData, opportunityScore, currentPrice) {
    const rec = {
      id: this.nextRecommendationId++,
      timestamp: Date.now(),
      
      // Token details
      tokenName: tokenData.name,
      mintAddress: tokenData.mint_address,
      metaTrend: tokenData.metaTrend,
      trendStatus: tokenData.trendStatus,
      positionInTrend: tokenData.positionInTrend,
      
      // Opportunity assessment
      opportunityScore: opportunityScore.score,
      scoreGrade: opportunityScore.grade,
      scoreBreakdown: opportunityScore.breakdown,
      
      // Market data
      currentPrice,
      currentMarketCap: tokenData.marketCap,
      holderCount: tokenData.holderCount,
      buyerQuality: tokenData.buyerComposition?.quality,
      rotationCount: tokenData.rotationCount || 0,
      
      // Trade parameters
      recommendedAction: 'BUY',
      confidenceLevel: this.calculateConfidence(opportunityScore.score),
      suggestedPositionSize: this.calculatePositionSize(opportunityScore.score),
      
      // Risk management
      suggestedStopLoss: this.calculateStopLoss(currentPrice),
      suggestedTakeProfit: this.calculateTakeProfit(currentPrice, opportunityScore.score),
      
      // Reasoning
      reasons: this.generateReasons(tokenData, opportunityScore),
      risks: this.identifyRisks(tokenData, opportunityScore),
      
      // Status
      status: 'active' // active, executed, ignored, expired
    };
    
    this.activeRecommendations.set(rec.id, rec);
    
    // Send recommendation alert
    await this.sendRecommendationAlert(rec);
    
    logSuccess(`📢 TRADE RECOMMENDATION #${rec.id}: ${tokenData.name}`);
    this.logRecommendation(rec);
    
    // Auto-expire after 5 minutes
    setTimeout(() => this.expireRecommendation(rec.id), 300000);
    
    return rec;
  }

  /**
   * Calculate confidence level
   */
  calculateConfidence(score) {
    if (score >= 90) return 'VERY HIGH';
    if (score >= 80) return 'HIGH';
    if (score >= 70) return 'MODERATE';
    return 'LOW';
  }

  /**
   * Calculate suggested position size as percentage
   */
  calculatePositionSize(score) {
    // Higher scores get larger position sizes
    if (score >= 90) return 10; // 10% of portfolio
    if (score >= 85) return 7;  // 7%
    if (score >= 80) return 5;  // 5%
    if (score >= 75) return 3;  // 3%
    return 2; // 2% for scores 70-74
  }

  /**
   * Calculate stop loss (percentage below entry)
   */
  calculateStopLoss(entryPrice) {
    // Fixed 15% stop loss
    return entryPrice * 0.85;
  }

  /**
   * Calculate take profit target
   */
  calculateTakeProfit(entryPrice, score) {
    // Higher scores get higher targets
    if (score >= 90) return entryPrice * 2.0;  // 100% gain
    if (score >= 85) return entryPrice * 1.75; // 75% gain
    if (score >= 80) return entryPrice * 1.5;  // 50% gain
    return entryPrice * 1.3; // 30% gain for lower scores
  }

  /**
   * Generate reasoning for recommendation
   */
  generateReasons(tokenData, opportunityScore) {
    const reasons = [];
    
    // Score-based reasoning
    if (opportunityScore.score >= 85) {
      reasons.push('Exceptional opportunity score indicating multiple positive signals');
    }
    
    // Position-based reasoning
    if (tokenData.positionInTrend <= 3) {
      reasons.push('Very early position in trend - entering before crowd');
    } else if (tokenData.positionInTrend <= 5) {
      reasons.push('Early position in trend with room to run');
    }
    
    // Meta status reasoning
    if (tokenData.trendStatus === 'critical') {
      reasons.push('Part of CRITICAL meta trend with strong momentum');
    } else if (tokenData.trendStatus === 'hot') {
      reasons.push('Part of HOT meta trend attracting attention');
    }
    
    // Buyer quality reasoning
    if (tokenData.buyerComposition?.quality === 'excellent') {
      reasons.push('Excellent buyer quality - smart money is accumulating');
    } else if (tokenData.buyerComposition?.quality === 'good') {
      reasons.push('Good buyer quality - mostly retail with some smart money');
    }
    
    // Rotation reasoning
    if (tokenData.rotationCount >= 2) {
      reasons.push(`${tokenData.rotationCount} capital rotations detected - experienced traders repositioning`);
    }
    
    // Momentum reasoning
    if (opportunityScore.breakdown.momentum >= 25) {
      reasons.push('Strong market momentum - growing holders and market cap');
    }
    
    return reasons;
  }

  /**
   * Identify potential risks
   */
  identifyRisks(tokenData, opportunityScore) {
    const risks = [];
    
    // Position risks
    if (tokenData.positionInTrend >= 8) {
      risks.push('Late entry - trend may be exhausting');
    }
    
    // Buyer quality risks
    if (tokenData.buyerComposition?.botPercentage > 30) {
      risks.push(`${tokenData.buyerComposition.botPercentage}% bot activity - some manipulation risk`);
    }
    
    // Momentum risks
    if (opportunityScore.breakdown.momentum < 20) {
      risks.push('Moderate momentum - may need time to develop');
    }
    
    // Meta status risks
    if (tokenData.trendStatus === 'emerging') {
      risks.push('Emerging meta - pattern not yet confirmed as hot');
    }
    
    // General risk
    risks.push('Standard meme coin risks - high volatility, potential rug');
    
    return risks;
  }

  /**
   * Send recommendation alert
   */
  async sendRecommendationAlert(rec) {
    const message = this.formatRecommendationMessage(rec);
    
    await notificationManager.sendTelegram(message, { priority: 'high' });
    await notificationManager.sendDiscord(message, { color: 0x00ff00 });
    await notificationManager.sendDesktop(
      `Trade Recommendation #${rec.id}`,
      `${rec.recommendedAction} ${rec.tokenName} - ${rec.confidenceLevel} confidence`
    );
  }

  /**
   * Format recommendation message
   */
  formatRecommendationMessage(rec) {
    let msg = `📢 TRADE RECOMMENDATION #${rec.id}\n\n`;
    msg += `${rec.recommendedAction}: ${rec.tokenName}\n`;
    msg += `Confidence: ${rec.confidenceLevel}\n\n`;
    
    msg += `📊 Opportunity Score: ${rec.opportunityScore}/100 (${rec.scoreGrade})\n`;
    msg += `Meta: ${rec.metaTrend || 'N/A'} (${rec.trendStatus || 'N/A'})\n`;
    msg += `Position: #${rec.positionInTrend || 'N/A'} in trend\n\n`;
    
    msg += `💰 Trade Parameters:\n`;
    msg += `Entry: $${rec.currentPrice}\n`;
    msg += `Position Size: ${rec.suggestedPositionSize}% of portfolio\n`;
    msg += `Stop Loss: $${rec.suggestedStopLoss.toFixed(6)}\n`;
    msg += `Take Profit: $${rec.suggestedTakeProfit.toFixed(6)}\n\n`;
    
    msg += `✅ Reasons:\n`;
    rec.reasons.forEach(r => msg += `  • ${r}\n`);
    
    msg += `\n⚠️  Risks:\n`;
    rec.risks.forEach(r => msg += `  • ${r}\n`);
    
    if (rec.mintAddress) {
      msg += `\n🔗 pump.fun/${rec.mintAddress}`;
    }
    
    return msg;
  }

  /**
   * Log recommendation to console
   */
  logRecommendation(rec) {
    logInfo(`  Action: ${rec.recommendedAction}`);
    logInfo(`  Confidence: ${rec.confidenceLevel}`);
    logInfo(`  Score: ${rec.opportunityScore}/100`);
    logInfo(`  Position Size: ${rec.suggestedPositionSize}%`);
    logInfo(`  Entry: $${rec.currentPrice}`);
    logInfo(`  Stop: $${rec.suggestedStopLoss.toFixed(6)}`);
    logInfo(`  Target: $${rec.suggestedTakeProfit.toFixed(6)}`);
  }

  /**
   * Mark recommendation as executed
   */
  async executeRecommendation(recommendationId) {
    const rec = this.activeRecommendations.get(recommendationId);
    if (!rec) return false;
    
    rec.status = 'executed';
    rec.executedAt = Date.now();
    
    this.recommendationHistory.push(rec);
    this.activeRecommendations.delete(recommendationId);
    
    logSuccess(`✅ Recommendation #${recommendationId} marked as EXECUTED`);
    return true;
  }

  /**
   * Expire old recommendation
   */
  expireRecommendation(recommendationId) {
    const rec = this.activeRecommendations.get(recommendationId);
    if (!rec || rec.status !== 'active') return;
    
    rec.status = 'expired';
    this.recommendationHistory.push(rec);
    this.activeRecommendations.delete(recommendationId);
    
    logWarning(`⏰ Recommendation #${recommendationId} EXPIRED`);
  }

  /**
   * Get active recommendations
   */
  getActiveRecommendations() {
    return Array.from(this.activeRecommendations.values());
  }
  
  /**
   * Get a recommendation by ID
   */
  getRecommendationById(id) {
    return this.activeRecommendations.get(id) || 
           this.recommendationHistory.find(rec => rec.id === id);
  }
}

export const tradeRecommender = new TradeRecommender();
export default tradeRecommender;
