// contextManager.js - System's working memory and context awareness
// Maintains rolling token history, calculates time-windowed statistics, and tracks market patterns

import { logInfo, logWarning, logError } from '../utils/logger.js';

/**
 * ContextManager maintains the system's working memory and provides contextual awareness
 * for more intelligent and strategic decision making. It tracks recent tokens, calculates
 * time-windowed statistics, monitors theme performance, and synthesizes market mood.
 * 
 * This is the foundation of the system's "consciousness" - its ability to understand
 * patterns that span beyond individual tokens and make decisions informed by recent history.
 */
class ContextManager {
  constructor() {
    // Rolling window of the most recent 100 tokens with analysis
    this.tokenBuffer = [];
    
    // Maximum size of the rolling window
    this.maxBufferSize = 100;
    
    // Theme performance tracking
    this.themePerformance = new Map();
    
    // Initialize market mood state
    this.currentMarketMood = {
      activityLevel: 'unknown',
      themeDiversity: 0,
      qualityTrend: 'neutral',
      interpretation: 'initializing'
    };
    
    // Track when the manager was last updated
    this.lastUpdateTime = new Date();
    
    // Counter for tokens processed
    this.tokensProcessed = 0;
    
    logInfo('🧠 Context Manager initialized - System working memory active');
  }
  
  /**
   * Add a token with its analysis to the rolling window
   * @param {Object} tokenData - Basic token data (mint, name, symbol, timestamp)
   * @param {Object} analysisResults - Complete analysis results for the token
   */
  addToken(tokenData, analysisResults) {
    if (!tokenData || !tokenData.mintAddress || !tokenData.timestamp) {
      logWarning('Invalid token data provided to ContextManager');
      return;
    }
    
    // Use current timestamp if none provided
    const timestamp = tokenData.timestamp || new Date();
    
    // Create normalized token entry
    const tokenEntry = {
      token: {
        mintAddress: tokenData.mintAddress,
        name: tokenData.name || 'unknown',
        symbol: tokenData.symbol || 'UNKNOWN',
        timestamp: timestamp instanceof Date ? timestamp : new Date(timestamp)
      },
      analysis: {
        theme: analysisResults?.theme || 'UNKNOWN',
        subTheme: analysisResults?.subTheme || null,
        confidence: analysisResults?.confidence || 0,
        reasoning: analysisResults?.reasoning || '',
        marketSignals: analysisResults?.marketSignals || {},
        socialScore: analysisResults?.socialScore || 0,
        visionAnalysis: analysisResults?.visionAnalysis || null,
        decisionSignal: analysisResults?.signalLevel || null
      }
    };
    
    // Add to buffer, keeping only the most recent maxBufferSize tokens
    this.tokenBuffer.unshift(tokenEntry);
    
    if (this.tokenBuffer.length > this.maxBufferSize) {
      this.tokenBuffer.pop();
    }
    
    // Update theme performance tracking
    this.updateThemePerformance(tokenEntry);
    
    // Update market mood every 5 tokens
    this.tokensProcessed++;
    if (this.tokensProcessed % 5 === 0) {
      this.updateMarketMood();
    }
    
    this.lastUpdateTime = new Date();
  }
  
  /**
   * Get tokens from the rolling window within a specific time window
   * @param {number} timeWindowMinutes - Time window in minutes (default: 60)
   * @returns {Array} Filtered tokens within the time window
   */
  getRecentTokens(timeWindowMinutes = 60) {
    const cutoffTime = new Date(Date.now() - (timeWindowMinutes * 60 * 1000));
    
    return this.tokenBuffer.filter(entry => 
      entry.token.timestamp >= cutoffTime
    );
  }
  
  /**
   * Get theme distribution (count of each theme) within a specific time window
   * @param {number} timeWindowMinutes - Time window in minutes (default: 60)
   * @returns {Object} Map of theme names to counts
   */
  getThemeDistribution(timeWindowMinutes = 60) {
    const recentTokens = this.getRecentTokens(timeWindowMinutes);
    const distribution = {};
    
    recentTokens.forEach(entry => {
      const theme = entry.analysis.theme;
      distribution[theme] = (distribution[theme] || 0) + 1;
    });
    
    return distribution;
  }
  
  /**
   * Get performance metrics for a specific theme
   * @param {string} themeName - Name of the theme to get metrics for
   * @returns {Object|null} Theme performance metrics or null if theme not found
   */
  getThemePerformance(themeName) {
    if (!themeName) return null;
    
    // Get performance data from the map
    const performance = this.themePerformance.get(themeName);
    
    if (!performance) {
      return null;
    }
    
    return {
      themeName: performance.themeName,
      count: performance.count,
      avgConfidence: performance.avgConfidence,
      avgMarketHeat: performance.avgMarketHeat,
      lastSeen: performance.lastSeen,
      successRate: performance.successRate,
      // Add derived metric - recent frequency per hour
      recentFrequency: this.calculateThemeFrequency(themeName, 60)
    };
  }
  
  /**
   * Get current market mood and activity indicators
   * @returns {Object} Market mood data
   */
  getMarketMood() {
    return this.currentMarketMood;
  }
  
  /**
   * Get comprehensive statistics for a specific time window
   * @param {number} timeWindowMinutes - Time window in minutes (15, 60, or 360)
   * @returns {Object} Statistics for the time window
   */
  getWindowedStats(timeWindowMinutes = 60) {
    // Normalize time window to one of our standard windows
    const windowMinutes = [15, 60, 360].includes(timeWindowMinutes) ? 
      timeWindowMinutes : 60;
    
    const tokensInWindow = this.getRecentTokens(windowMinutes);
    
    // If no tokens in window, return empty stats
    if (tokensInWindow.length === 0) {
      return {
        timeWindowMinutes: windowMinutes,
        totalTokens: 0,
        uniqueThemes: 0,
        avgMarketHeat: 0,
        avgSocialScore: 0,
        themeDistribution: {},
        topThemes: [],
        qualityIndicators: {
          highQualityPercent: 0,
          lowQualityPercent: 0
        },
        activityLevel: 'none'
      };
    }
    
    // Calculate theme distribution
    const themeDistribution = {};
    let totalMarketHeat = 0;
    let totalSocialScore = 0;
    let highQualityCount = 0;
    
    tokensInWindow.forEach(entry => {
      // Track theme counts
      const theme = entry.analysis.theme;
      themeDistribution[theme] = (themeDistribution[theme] || 0) + 1;
      
      // Sum metrics for averaging
      const marketHeat = entry.analysis.marketSignals?.marketHeat || 0;
      const socialScore = entry.analysis.socialScore || 0;
      
      totalMarketHeat += marketHeat;
      totalSocialScore += socialScore;
      
      // Count high quality tokens (good heat and social)
      if (marketHeat > 60 && socialScore > 50) {
        highQualityCount++;
      }
    });
    
    // Calculate averages
    const avgMarketHeat = totalMarketHeat / tokensInWindow.length;
    const avgSocialScore = totalSocialScore / tokensInWindow.length;
    
    // Sort themes by frequency
    const topThemes = Object.keys(themeDistribution)
      .map(theme => ({ theme, count: themeDistribution[theme] }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
    
    // Quality indicators
    const highQualityPercent = (highQualityCount / tokensInWindow.length) * 100;
    const lowQualityPercent = 100 - highQualityPercent;
    
    // Determine activity level based on tokens per minute
    const tokensPerMinute = tokensInWindow.length / windowMinutes;
    let activityLevel = 'low';
    
    if (tokensPerMinute >= 0.5) activityLevel = 'high';
    else if (tokensPerMinute >= 0.2) activityLevel = 'medium';
    
    return {
      timeWindowMinutes: windowMinutes,
      totalTokens: tokensInWindow.length,
      uniqueThemes: Object.keys(themeDistribution).length,
      avgMarketHeat,
      avgSocialScore,
      themeDistribution,
      topThemes,
      qualityIndicators: {
        highQualityPercent,
        lowQualityPercent
      },
      activityLevel,
      tokensPerMinute
    };
  }
  
  /**
   * Get relevant context for decision-making about a specific token
   * This is the main method other modules will call to access the system's working memory
   * @param {Object} tokenData - Token to get context for (including theme if known)
   * @returns {Object} Comprehensive context object
   */
  getRelevantContext(tokenData) {
    if (!tokenData) {
      return { error: 'No token data provided' };
    }
    
    const themeName = tokenData.theme || 'UNKNOWN';
    const now = new Date();
    
    // Get statistics for different time windows
    const lastFifteenMinStats = this.getWindowedStats(15);
    const lastHourStats = this.getWindowedStats(60);
    const lastSixHoursStats = this.getWindowedStats(360);
    
    // Get theme-specific performance
    const themePerformance = this.getThemePerformance(themeName);
    
    // Find similar recent tokens (same theme)
    const similarTokens = this.tokenBuffer
      .filter(entry => entry.analysis.theme === themeName)
      .slice(0, 5); // Get up to 5 most recent similar tokens
    
    // Find recently successful tokens (STRONG_BUY or BUY signals)
    const successfulTokens = this.tokenBuffer
      .filter(entry => 
        entry.analysis.decisionSignal === 'STRONG_BUY' ||
        entry.analysis.decisionSignal === 'BUY'
      )
      .slice(0, 3); // Get up to 3 most recent successful tokens
    
    // Calculate relative theme popularity (compared to average)
    const themeCount = lastHourStats.themeDistribution[themeName] || 0;
    const avgThemeCount = lastHourStats.totalTokens / 
      (lastHourStats.uniqueThemes || 1);
    const relativePopularity = themeCount / avgThemeCount;
    
    // Get current market mood
    const marketMood = this.getMarketMood();
    
    // Construct comprehensive context object
    return {
      token: {
        mintAddress: tokenData.mintAddress,
        name: tokenData.name,
        theme: themeName
      },
      
      timeWindows: {
        fifteenMin: lastFifteenMinStats,
        hour: lastHourStats,
        sixHours: lastSixHoursStats
      },
      
      themeContext: {
        performance: themePerformance,
        relativePopularity,
        recentFrequency: themeCount,
        similarTokens: similarTokens.map(entry => ({
          name: entry.token.name,
          marketHeat: entry.analysis.marketSignals?.marketHeat || 0,
          confidence: entry.analysis.confidence,
          timestamp: entry.token.timestamp
        }))
      },
      
      marketContext: {
        mood: marketMood,
        trendingThemes: lastHourStats.topThemes,
        successfulTokens: successfulTokens.map(entry => ({
          name: entry.token.name,
          theme: entry.analysis.theme,
          signal: entry.analysis.decisionSignal,
          marketHeat: entry.analysis.marketSignals?.marketHeat || 0
        }))
      },
      
      insightSummary: this.generateInsights(tokenData, themePerformance, marketMood)
    };
  }
  
  /**
   * Update theme performance tracking with a new token
   * @private
   * @param {Object} tokenEntry - Token entry to update performance with
   */
  updateThemePerformance(tokenEntry) {
    const { theme, confidence, marketSignals } = tokenEntry.analysis;
    const marketHeat = marketSignals?.marketHeat || 0;
    const timestamp = tokenEntry.token.timestamp;
    
    // Skip updating if theme is missing
    if (!theme || theme === 'UNKNOWN') return;
    
    // Get existing performance data or create new entry
    let performance = this.themePerformance.get(theme);
    
    if (!performance) {
      performance = {
        themeName: theme,
        count: 0,
        totalConfidence: 0,
        avgConfidence: 0,
        totalMarketHeat: 0,
        avgMarketHeat: 0,
        lastSeen: timestamp,
        successRate: null
      };
    }
    
    // Update performance metrics
    performance.count++;
    performance.totalConfidence += confidence;
    performance.avgConfidence = performance.totalConfidence / performance.count;
    performance.totalMarketHeat += marketHeat;
    performance.avgMarketHeat = performance.totalMarketHeat / performance.count;
    performance.lastSeen = timestamp;
    
    // Store updated performance
    this.themePerformance.set(theme, performance);
  }
  
  /**
   * Calculate theme frequency in a time window (tokens per hour)
   * @private
   * @param {string} themeName - Theme to calculate frequency for
   * @param {number} timeWindowMinutes - Time window in minutes
   * @returns {number} Tokens per hour frequency
   */
  calculateThemeFrequency(themeName, timeWindowMinutes = 60) {
    const recentTokens = this.getRecentTokens(timeWindowMinutes);
    
    // Count tokens with this theme
    const themeCount = recentTokens.filter(
      entry => entry.analysis.theme === themeName
    ).length;
    
    // Convert to per-hour frequency
    return (themeCount / timeWindowMinutes) * 60;
  }
  
  /**
   * Update market mood based on recent activity
   * @private
   */
  updateMarketMood() {
    // Get stats for different time windows
    const fifteenMinStats = this.getWindowedStats(15);
    const hourStats = this.getWindowedStats(60);
    
    // Determine activity level based on tokens per minute
    let activityLevel = 'low';
    const tokensPerMinute = fifteenMinStats.totalTokens / 15;
    
    if (tokensPerMinute >= 0.5) activityLevel = 'high';
    else if (tokensPerMinute >= 0.2) activityLevel = 'medium';
    
    // Calculate theme diversity (0-1)
    // Higher = more diverse themes, lower = dominated by few themes
    const themeDiversity = fifteenMinStats.uniqueThemes / 
      (fifteenMinStats.totalTokens || 1);
    
    const diversityScore = Math.min(1, themeDiversity * 2);
    
    // Determine quality trend
    const qualityTrend = fifteenMinStats.qualityIndicators.highQualityPercent >
      hourStats.qualityIndicators.highQualityPercent ? 'improving' : 'declining';
    
    // Generate mood interpretation string
    let interpretation = `${activityLevel}_activity`;
    
    if (diversityScore > 0.7) {
      interpretation += '_diverse_themes';
    } else if (diversityScore < 0.3 && fifteenMinStats.totalTokens > 5) {
      interpretation += '_concentrated';
      
      // Add trending theme if one dominates
      if (fifteenMinStats.topThemes.length > 0 && 
          fifteenMinStats.topThemes[0].count > fifteenMinStats.totalTokens * 0.4) {
        interpretation += `_${fifteenMinStats.topThemes[0].theme}`;
      }
    }
    
    if (qualityTrend === 'improving' && fifteenMinStats.qualityIndicators.highQualityPercent > 50) {
      interpretation += '_high_quality';
    }
    
    // Update market mood
    this.currentMarketMood = {
      activityLevel,
      themeDiversity: diversityScore,
      qualityTrend,
      interpretation,
      lastUpdated: new Date()
    };
  }
  
  /**
   * Generate insights about a token based on context
   * @private
   * @param {Object} tokenData - Token to generate insights for
   * @param {Object} themePerformance - Theme performance metrics
   * @param {Object} marketMood - Current market mood
   * @returns {Array} Array of insight strings
   */
  generateInsights(tokenData, themePerformance, marketMood) {
    const insights = [];
    const themeName = tokenData.theme || 'UNKNOWN';
    
    // Theme frequency insights
    if (themePerformance) {
      if (themePerformance.recentFrequency > 3) {
        insights.push(`${themeName} is a high-frequency theme (${themePerformance.recentFrequency.toFixed(1)} tokens/hour)`);
      } else if (themePerformance.recentFrequency > 1) {
        insights.push(`${themeName} is an active theme (${themePerformance.recentFrequency.toFixed(1)} tokens/hour)`);
      }
      
      if (themePerformance.avgMarketHeat > 70) {
        insights.push(`${themeName} tokens show strong market response (avg heat: ${themePerformance.avgMarketHeat.toFixed(0)})`);
      }
    }
    
    // Market mood insights
    if (marketMood.activityLevel === 'high') {
      insights.push('Market activity is high - many new tokens launching');
    } else if (marketMood.activityLevel === 'low') {
      insights.push('Market activity is low - fewer tokens than usual');
    }
    
    if (marketMood.themeDiversity < 0.3) {
      insights.push('Low theme diversity - market concentrated on few themes');
    } else if (marketMood.themeDiversity > 0.7) {
      insights.push('High theme diversity - many different themes active');
    }
    
    // Add insight about position in current market context
    if (insights.length === 0) {
      insights.push('Limited historical context available for this token');
    }
    
    return insights;
  }
}

// Create singleton instance to be imported by other modules
const contextManager = new ContextManager();

export default contextManager;
