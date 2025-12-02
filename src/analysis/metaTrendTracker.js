import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { notificationManager } from '../notifications/notificationManager.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import config from '../config.js';

/**
 * Tracks active meta trends and their evolution over time
 * Manages trend lifecycle: emerging -> hot -> cooling -> dead
 */

class MetaTrendTracker {
  constructor() {
    this.activeTrends = new Map(); // trend name -> trend data
    this.trendHistory = []; // Historical record of trends for analysis
    this.cleanupInterval = null;
  }

  /**
   * Start the trend tracker with periodic cleanup
   */
  start() {
    // Cleanup trend history every 10 minutes
    this.cleanupInterval = setInterval(() => {
      this.cleanupTrendHistory();
    }, 10 * 60 * 1000);

    logInfo('📈 Meta Trend Tracker started with periodic cleanup');
  }

  /**
   * Stop the trend tracker
   */
  stop() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    logInfo('📈 Meta Trend Tracker stopped');
  }

  /**
   * Clean up old trend history entries to prevent memory growth
   * Keeps max 100 entries and removes entries older than 24 hours
   */
  cleanupTrendHistory() {
    const MAX_TREND_HISTORY = 100;
    const MAX_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours
    const now = Date.now();
    const beforeCount = this.trendHistory.length;

    // Remove old entries
    this.trendHistory = this.trendHistory.filter(trend => {
      const age = now - (trend.endedAt || trend.startedAt);
      return age < MAX_AGE_MS;
    });

    // Cap total size
    if (this.trendHistory.length > MAX_TREND_HISTORY) {
      this.trendHistory = this.trendHistory.slice(-MAX_TREND_HISTORY);
    }

    const removed = beforeCount - this.trendHistory.length;
    if (removed > 0) {
      logInfo(`🧹 Cleaned ${removed} old trend history entries (now: ${this.trendHistory.length})`);
    }
  }
  
  /**
   * Update trends based on pattern detection results
   * Creates new trends, updates existing ones, marks dead ones
   */
  updateTrends(detectedPatterns) {
    if (!detectedPatterns || !detectedPatterns.patterns) {
      return;
    }
    
    const currentTime = Date.now();
    const detectedNames = new Set();
    
    // Process each detected pattern
    for (const pattern of detectedPatterns.patterns) {
      detectedNames.add(pattern.name);
      
      if (this.activeTrends.has(pattern.name)) {
        // Update existing trend
        const trend = this.activeTrends.get(pattern.name);
        const previousStatus = trend.status;
        
        trend.tokenCount = pattern.tokenCount;
        trend.lastSeen = currentTime;
        trend.exampleTokens = pattern.exampleTokens;
        trend.confidence = pattern.confidence;
        
        // Update status based on token count and recency
        trend.status = this.calculateTrendStatus(trend);
        
        // Broadcast status change if it changed
        if (previousStatus !== trend.status) {
          dashboardWebSocket.broadcastMetaStatusChange(
            pattern.name, 
            previousStatus, 
            trend.status
          );
        }
        
        logInfo(`🔄 Updated trend: ${pattern.name} (${pattern.tokenCount} tokens, ${trend.status})`);
        
      } else {
        // Create new trend
        const newTrend = {
          name: pattern.name,
          description: pattern.description,
          startedAt: currentTime,
          lastSeen: currentTime,
          tokenCount: pattern.tokenCount,
          exampleTokens: pattern.exampleTokens,
          confidence: pattern.confidence,
          status: 'emerging',
          tokensMatched: [] // Will track individual tokens that match this trend
        };
        
        newTrend.status = this.calculateTrendStatus(newTrend);
        
        this.activeTrends.set(pattern.name, newTrend);
        
        logSuccess(`✨ NEW META DETECTED: ${pattern.name}`);
        logSuccess(`   📊 ${pattern.tokenCount} tokens - ${pattern.description}`);
        logSuccess(`   🎯 Status: ${newTrend.status.toUpperCase()}`);
        
        // Send notifications for hot/critical new metas
        if (newTrend.status === 'critical') {
          notificationManager.alertCriticalMeta(pattern.name, pattern.tokenCount, newTrend.status);
        } else if (newTrend.status === 'hot') {
          notificationManager.alertHotMeta(pattern.name, pattern.tokenCount);
        }
        
        // Broadcast to dashboard
        dashboardWebSocket.broadcastMetaDetected({
          name: pattern.name,
          status: newTrend.status,
          tokensMatched: newTrend.tokensMatched,
          description: pattern.description
        });
      }
    }
    
    // Mark trends as cooling/dead if they weren't detected in this cycle
    for (const [trendName, trend] of this.activeTrends.entries()) {
      if (!detectedNames.has(trendName)) {
        const minutesSinceLastSeen = (currentTime - trend.lastSeen) / 60000;
        const previousStatus = trend.status;
        
        if (minutesSinceLastSeen > 20) {
          // Trend is dead - hasn't been seen in 20+ minutes
          trend.status = 'dead';
          trend.endedAt = currentTime;
          
          // Broadcast status change to dashboard
          dashboardWebSocket.broadcastMetaStatusChange(trendName, previousStatus, 'dead');
          
          // Move to history and remove from active
          this.trendHistory.push(trend);
          this.activeTrends.delete(trendName);
          
          logWarning(`💀 Meta trend ended: ${trendName} (lasted ${Math.round((trend.endedAt - trend.startedAt) / 60000)} minutes)`);
          
        } else if (minutesSinceLastSeen > 10) {
          // Trend is cooling
          trend.status = 'cooling';
          
          // Broadcast status change if it changed
          if (previousStatus !== 'cooling') {
            dashboardWebSocket.broadcastMetaStatusChange(trendName, previousStatus, 'cooling');
          }
          
          logInfo(`❄️  Meta trend cooling: ${trendName}`);
        }
      }
    }
  }
  
  /**
   * Calculate trend status based on token count and age
   */
  calculateTrendStatus(trend) {
    if (trend.tokenCount >= 8) {
      return 'critical'; // Very hot meta - 8+ tokens
    } else if (trend.tokenCount >= 5) {
      return 'hot'; // Strong meta - 5-7 tokens
    } else if (trend.tokenCount >= 3) {
      return 'emerging'; // Just forming - 3-4 tokens
    } else {
      return 'weak'; // Not enough confirmation yet
    }
  }
  
  /**
   * Record that a new token matches an active trend
   */
  recordTokenMatch(trendName, tokenData) {
    if (this.activeTrends.has(trendName)) {
      const trend = this.activeTrends.get(trendName);
      
      const tokenMatch = {
        name: tokenData.name,
        mintAddress: tokenData.mint_address,
        timestamp: Date.now()
      };
      
      // Add token to matched list
      trend.tokensMatched.push(tokenMatch);
      
      // Keep only last 20 matched tokens
      if (trend.tokensMatched.length > 20) {
        trend.tokensMatched = trend.tokensMatched.slice(-20);
      }
      
      // Broadcast token match to dashboard
      dashboardWebSocket.broadcastTokenFiltered(tokenData, 'trend_match');
      
      return true;
    }
    return false;
  }
  
  /**
   * Get all active trends
   */
  getActiveTrends() {
    return Array.from(this.activeTrends.values());
  }
  
  /**
   * Get trends by status
   */
  getTrendsByStatus(status) {
    return Array.from(this.activeTrends.values())
      .filter(trend => trend.status === status);
  }
  
  /**
   * Check if a token matches any active trend
   */
  findMatchingTrend(tokenName, tokenDescription) {
    const searchText = `${tokenName} ${tokenDescription || ''}`.toLowerCase();
    
    for (const trend of this.activeTrends.values()) {
      // Check if token mentions trend name or example tokens
      const trendKeywords = [
        trend.name.toLowerCase(),
        ...trend.exampleTokens.map(t => t.toLowerCase().replace(/[^a-z0-9\s]/g, ''))
      ];
      
      for (const keyword of trendKeywords) {
        if (keyword.length > 3 && searchText.includes(keyword)) {
          return trend;
        }
      }
    }
    
    return null;
  }
  
  /**
   * Get summary of current market trends
   */
  getTrendSummary() {
    const trends = this.getActiveTrends();
    
    return {
      totalActive: trends.length,
      critical: trends.filter(t => t.status === 'critical').length,
      hot: trends.filter(t => t.status === 'hot').length,
      emerging: trends.filter(t => t.status === 'emerging').length,
      cooling: trends.filter(t => t.status === 'cooling').length,
      trends: trends.map(t => ({
        name: t.name,
        status: t.status,
        tokenCount: t.tokenCount,
        ageMinutes: Math.round((Date.now() - t.startedAt) / 60000)
      }))
    };
  }
}

// Export singleton instance
const metaTrendTracker = new MetaTrendTracker();
export default metaTrendTracker;
