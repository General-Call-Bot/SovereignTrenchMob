// metaTrendDetector.js - Self-learning trend detection system
// Monitors token stream, detects emerging patterns, creates dynamic themes

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';

// Configuration
const CONFIG = {
  ROLLING_WINDOW_SIZE: 100, // Last 100 tokens to analyze
  PATTERN_THRESHOLD: 5, // Need 5+ occurrences to create trend
  CONFIDENCE_THRESHOLD: 0.15, // 15%+ of window = strong trend
  TREND_EXPIRY_HOURS: 24, // Remove trends older than 24h
  ANALYSIS_INTERVAL_MS: 60000, // Analyze every minute
  MIN_TOKENS_FOR_ANALYSIS: 20 // Need at least 20 tokens
};

// Rolling window of recent tokens
const tokenWindow = [];

// Detected trends (dynamic themes)
const activeTrends = new Map();
// { trendId: { pattern, count, firstSeen, lastSeen, examples, confidence } }

// Pattern matching rules
const PATTERN_TYPES = {
  NAME_PREFIX: /^([A-Z]{3,})/i, // e.g., "SIGMA", "TRUMP", "PEPE"
  NAME_SUFFIX: /([A-Z]{2,})$/i, // e.g., "AI", "BOT", "COIN"
  NAME_CONTAINS: /([A-Z]{4,})/gi, // Any 4+ letter word
  DESCRIPTION_KEYWORDS: /\b([a-z]{4,})\b/gi, // Keywords in description
};

/**
 * Add token to rolling window and trigger analysis
 */
export function trackToken(tokenData) {
  const { name, symbol, description, theme, image_uri } = tokenData;
  
  // Add to window
  tokenWindow.push({
    name,
    symbol,
    description: description || '',
    theme,
    image_uri,
    timestamp: Date.now()
  });
  
  // Keep window size limited
  if (tokenWindow.length > CONFIG.ROLLING_WINDOW_SIZE) {
    tokenWindow.shift(); // Remove oldest
  }
  
  // Periodic full analysis
  if (tokenWindow.length >= CONFIG.MIN_TOKENS_FOR_ANALYSIS && 
      tokenWindow.length % 10 === 0) {
    analyzePatterns();
  }
}

/**
 * Analyze rolling window for emerging patterns
 */
function analyzePatterns() {
  logInfo('🔍 Analyzing meta trends...');
  
  const patterns = {
    prefixes: new Map(),
    suffixes: new Map(),
    keywords: new Map(),
    nameWords: new Map()
  };
  
  // Extract patterns from all tokens in window
  tokenWindow.forEach(token => {
    // Name prefix patterns (first 3-5 chars)
    const prefixMatch = token.name.match(PATTERN_TYPES.NAME_PREFIX);
    if (prefixMatch) {
      const prefix = prefixMatch[1].toUpperCase();
      if (prefix.length >= 3) {
        incrementPattern(patterns.prefixes, prefix, token);
      }
    }
    
    // Name suffix patterns (last 2-4 chars)
    const suffixMatch = token.name.match(PATTERN_TYPES.NAME_SUFFIX);
    if (suffixMatch) {
      const suffix = suffixMatch[1].toUpperCase();
      if (suffix.length >= 2) {
        incrementPattern(patterns.suffixes, suffix, token);
      }
    }
    
    // Extract all words from name
    const nameWords = token.name.match(/[A-Z][a-z]+/g) || [];
    nameWords.forEach(word => {
      if (word.length >= 4) {
        incrementPattern(patterns.nameWords, word.toUpperCase(), token);
      }
    });
    
    // Description keywords
    if (token.description) {
      const keywords = token.description.toLowerCase().match(PATTERN_TYPES.DESCRIPTION_KEYWORDS) || [];
      keywords.forEach(keyword => {
        if (keyword.length >= 4 && !isCommonWord(keyword)) {
          incrementPattern(patterns.keywords, keyword, token);
        }
      });
    }
  });
  
  // Detect significant trends
  detectTrends(patterns);
  
  // Clean up expired trends
  cleanupExpiredTrends();
  
  // Log active trends
  logActiveTrends();
}

/**
 * Increment pattern count and store example
 */
function incrementPattern(map, pattern, token) {
  if (!map.has(pattern)) {
    map.set(pattern, { count: 0, examples: [] });
  }
  const data = map.get(pattern);
  data.count++;
  if (data.examples.length < 5) {
    data.examples.push(token.name);
  }
}

/**
 * Detect significant trends from patterns
 */
function detectTrends(patterns) {
  const allPatterns = [
    ...Array.from(patterns.prefixes.entries()).map(([k, v]) => ({ type: 'PREFIX', pattern: k, ...v })),
    ...Array.from(patterns.suffixes.entries()).map(([k, v]) => ({ type: 'SUFFIX', pattern: k, ...v })),
    ...Array.from(patterns.nameWords.entries()).map(([k, v]) => ({ type: 'WORD', pattern: k, ...v })),
    ...Array.from(patterns.keywords.entries()).map(([k, v]) => ({ type: 'KEYWORD', pattern: k, ...v }))
  ];
  
  // Filter for significant patterns
  allPatterns.forEach(({ type, pattern, count, examples }) => {
    const confidence = count / tokenWindow.length;
    
    // Check if this is a new trend
    if (count >= CONFIG.PATTERN_THRESHOLD && confidence >= CONFIG.CONFIDENCE_THRESHOLD) {
      const trendId = `${type}_${pattern}`;
      
      if (!activeTrends.has(trendId)) {
        // NEW TREND DETECTED!
        activeTrends.set(trendId, {
          type,
          pattern,
          count,
          confidence,
          firstSeen: Date.now(),
          lastSeen: Date.now(),
          examples: examples.slice(0, 5),
          themeName: generateThemeName(type, pattern)
        });
        
        logSuccess(`🔥 NEW META TREND: "${pattern}" (${type}) - ${count} tokens (${(confidence * 100).toFixed(1)}%)`);
        logInfo(`   Examples: ${examples.slice(0, 3).join(', ')}`);
      } else {
        // UPDATE EXISTING TREND
        const trend = activeTrends.get(trendId);
        trend.count = count;
        trend.confidence = confidence;
        trend.lastSeen = Date.now();
      }
    }
  });
}

/**
 * Generate theme name from pattern
 */
function generateThemeName(type, pattern) {
  switch (type) {
    case 'PREFIX':
      return `${pattern}_META`;
    case 'SUFFIX':
      return `${pattern}_TREND`;
    case 'WORD':
      return `${pattern}_WAVE`;
    case 'KEYWORD':
      return `${pattern.toUpperCase()}_MOVEMENT`;
    default:
      return `${pattern}_TREND`;
  }
}

/**
 * Check if pattern matches any active trend
 */
export function matchActiveTrend(tokenName, tokenDescription = '') {
  const matches = [];
  
  activeTrends.forEach((trend, trendId) => {
    const { type, pattern, themeName, confidence } = trend;
    
    let isMatch = false;
    
    switch (type) {
      case 'PREFIX':
        isMatch = tokenName.toUpperCase().startsWith(pattern);
        break;
      case 'SUFFIX':
        isMatch = tokenName.toUpperCase().endsWith(pattern);
        break;
      case 'WORD':
        isMatch = tokenName.toUpperCase().includes(pattern);
        break;
      case 'KEYWORD':
        isMatch = tokenDescription.toLowerCase().includes(pattern.toLowerCase());
        break;
    }
    
    if (isMatch) {
      matches.push({
        themeName,
        confidence: confidence * 100, // Convert to percentage
        trendType: type,
        pattern
      });
    }
  });
  
  // Return highest confidence match
  if (matches.length > 0) {
    matches.sort((a, b) => b.confidence - a.confidence);
    return matches[0];
  }
  
  return null;
}

/**
 * Clean up expired trends
 */
function cleanupExpiredTrends() {
  const now = Date.now();
  const expiryMs = CONFIG.TREND_EXPIRY_HOURS * 60 * 60 * 1000;
  
  activeTrends.forEach((trend, trendId) => {
    const age = now - trend.lastSeen;
    if (age > expiryMs) {
      logWarning(`⏰ Trend expired: "${trend.pattern}" (${trend.type}) - lasted ${(age / 3600000).toFixed(1)}h`);
      activeTrends.delete(trendId);
    }
  });
}

/**
 * Log active trends
 */
function logActiveTrends() {
  if (activeTrends.size === 0) {
    logInfo('📊 No active meta trends detected yet');
    return;
  }
  
  logInfo(`📊 Active meta trends: ${activeTrends.size}`);
  activeTrends.forEach((trend, trendId) => {
    const age = Math.floor((Date.now() - trend.firstSeen) / 60000); // minutes
    logInfo(`   • ${trend.themeName}: ${trend.count} tokens (${(trend.confidence * 100).toFixed(1)}%) - ${age}m old`);
  });
}

/**
 * Common words to filter out (not interesting patterns)
 */
function isCommonWord(word) {
  const commonWords = [
    'the', 'this', 'that', 'with', 'from', 'have', 'been', 'were',
    'will', 'just', 'about', 'only', 'very', 'when', 'your', 'their',
    'what', 'which', 'would', 'could', 'should', 'make', 'like', 'time',
    'into', 'than', 'them', 'some', 'other', 'such', 'take', 'more'
  ];
  return commonWords.includes(word.toLowerCase());
}

/**
 * Get trend statistics for dashboard
 */
export function getTrendStats() {
  const trends = Array.from(activeTrends.values()).map(trend => ({
    pattern: trend.pattern,
    theme: trend.themeName,
    count: trend.count,
    confidence: (trend.confidence * 100).toFixed(1) + '%',
    age: Math.floor((Date.now() - trend.firstSeen) / 60000) + 'm',
    examples: trend.examples
  }));
  
  return {
    totalTrends: activeTrends.size,
    windowSize: tokenWindow.length,
    trends: trends.sort((a, b) => b.count - a.count)
  };
}

/**
 * Start periodic analysis
 */
export function startTrendDetection() {
  logSuccess('🧠 Meta trend detector started');
  
  // Analyze patterns every minute
  setInterval(() => {
    if (tokenWindow.length >= CONFIG.MIN_TOKENS_FOR_ANALYSIS) {
      analyzePatterns();
    }
  }, CONFIG.ANALYSIS_INTERVAL_MS);
}

export default {
  trackToken,
  matchActiveTrend,
  getTrendStats,
  startTrendDetection
};
