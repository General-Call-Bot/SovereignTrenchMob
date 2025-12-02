// test-context-manager.js - Test script to demonstrate contextManager functionality
// This script creates sample token data and shows how the system's working memory operates

import contextManager from './contextManager.js';
import { logInfo, logSeparator, logSuccess } from '../utils/logger.js';

/**
 * Test the ContextManager with sample data
 */
async function testContextManager() {
  logInfo('🧪 Testing ContextManager - System Working Memory');
  logSeparator();
  
  // Create 20 sample tokens across different themes and time ranges
  const tokenData = generateSampleTokens();
  
  // Add tokens to context manager
  logInfo('📥 Adding sample tokens to context memory...');
  addSampleTokensToContext(tokenData);
  logSuccess('Added 20 sample tokens with varied themes and timestamps');
  logSeparator();
  
  // Test getting recent tokens
  testRecentTokens();
  logSeparator();
  
  // Test theme distribution
  testThemeDistribution();
  logSeparator();
  
  // Test theme performance
  testThemePerformance();
  logSeparator();
  
  // Test windowed statistics
  testWindowedStats();
  logSeparator();
  
  // Test market mood
  testMarketMood();
  logSeparator();
  
  // Test relevant context for decision making
  testRelevantContext();
  logSeparator();
  
  logSuccess('✅ Context Manager test complete!');
}

/**
 * Generate sample token data with varied themes and timestamps
 */
function generateSampleTokens() {
  // Themes to use in the sample data
  const themes = [
    'AI_BOTS', 'MEME', 'DEFI', 'GAMING', 'CELEBRITY', 
    'HALLOWEEN', 'CLANKER', 'NFT'
  ];
  
  // Generate timestamps from 6 hours ago to now
  const now = new Date();
  const sixHoursAgo = new Date(now - (6 * 60 * 60 * 1000));
  
  const tokens = [];
  
  // Create 20 tokens with varied data
  for (let i = 1; i <= 20; i++) {
    // Create timestamp distributed across the 6-hour window
    // With more tokens in recent time periods
    let timestamp;
    if (i <= 5) {
      // 5 older tokens (3-6 hours ago)
      const hoursAgo = 3 + (i % 3);
      timestamp = new Date(now - (hoursAgo * 60 * 60 * 1000));
    } else if (i <= 12) {
      // 7 tokens from 1-3 hours ago
      const hoursAgo = 1 + (i % 3);
      timestamp = new Date(now - (hoursAgo * 60 * 60 * 1000));
    } else {
      // 8 recent tokens (within last hour)
      const minutesAgo = 5 + ((i - 12) * 7);
      timestamp = new Date(now - (minutesAgo * 60 * 1000));
    }
    
    // Select theme - weight toward popular themes
    let theme;
    const themeRoll = Math.random();
    if (themeRoll < 0.3) {
      theme = 'AI_BOTS'; // 30% AI_BOTS
    } else if (themeRoll < 0.5) {
      theme = 'MEME'; // 20% MEME
    } else if (themeRoll < 0.65) {
      theme = 'GAMING'; // 15% GAMING
    } else {
      // 35% other themes
      theme = themes[Math.floor(Math.random() * themes.length)];
    }
    
    // Generate varying market heat (newer tokens tend to have higher heat)
    let marketHeat;
    if (i >= 15) {
      marketHeat = 60 + Math.floor(Math.random() * 40); // Recent tokens: 60-99
    } else if (i >= 10) {
      marketHeat = 40 + Math.floor(Math.random() * 40); // Mid tokens: 40-79
    } else {
      marketHeat = 20 + Math.floor(Math.random() * 40); // Old tokens: 20-59
    }
    
    // Generate social score
    const socialScore = 30 + Math.floor(Math.random() * 70); // 30-99
    
    // Create decision signal based on heat and social score
    let decisionSignal;
    const combinedScore = (marketHeat * 0.7) + (socialScore * 0.3);
    if (combinedScore >= 80) {
      decisionSignal = 'STRONG_BUY';
    } else if (combinedScore >= 60) {
      decisionSignal = 'BUY';
    } else if (combinedScore >= 40) {
      decisionSignal = 'WATCH';
    } else if (combinedScore >= 20) {
      decisionSignal = 'CAUTION';
    } else {
      decisionSignal = 'AVOID';
    }
    
    // Generate token data
    tokens.push({
      tokenData: {
        mintAddress: `SAMPLE${i.toString().padStart(5, '0')}`,
        name: `${theme}_Token_${i}`,
        symbol: `${theme.substring(0, 3)}${i}`,
        timestamp
      },
      analysisResults: {
        theme,
        subTheme: null,
        confidence: 0.5 + (Math.random() * 0.5), // 0.5-1.0
        reasoning: `Sample analysis for ${theme} token`,
        marketSignals: {
          marketHeat,
          uniqueBuyers: Math.floor(marketHeat / 2) + 1,
          transactionsPerMinute: (marketHeat / 20) + 0.1
        },
        socialScore,
        visionAnalysis: {
          visualTheme: theme,
          confidence: 0.7
        },
        signalLevel: decisionSignal
      }
    });
  }
  
  return tokens;
}

/**
 * Add sample tokens to the context manager
 */
function addSampleTokensToContext(tokens) {
  // Add tokens to context manager
  tokens.forEach(token => {
    contextManager.addToken(token.tokenData, token.analysisResults);
  });
}

/**
 * Test retrieving recent tokens
 */
function testRecentTokens() {
  logInfo('🧪 Testing getRecentTokens method');
  
  // Get tokens from last 15 minutes
  const lastFifteenMin = contextManager.getRecentTokens(15);
  logInfo(`Tokens in last 15 minutes: ${lastFifteenMin.length}`);
  
  // Get tokens from last hour
  const lastHour = contextManager.getRecentTokens(60);
  logInfo(`Tokens in last hour: ${lastHour.length}`);
  
  // Get tokens from last six hours
  const lastSixHours = contextManager.getRecentTokens(360);
  logInfo(`Tokens in last six hours: ${lastSixHours.length}`);
  
  // Show the first token from each window
  if (lastFifteenMin.length > 0) {
    logInfo(`Sample 15min token: ${lastFifteenMin[0].token.name} (${formatDate(lastFifteenMin[0].token.timestamp)})`);
  }
  
  if (lastHour.length > 0) {
    logInfo(`Sample 1h token: ${lastHour[0].token.name} (${formatDate(lastHour[0].token.timestamp)})`);
  }
  
  if (lastSixHours.length > 0) {
    logInfo(`Sample 6h token: ${lastSixHours[0].token.name} (${formatDate(lastSixHours[0].token.timestamp)})`);
  }
}

/**
 * Test theme distribution functionality
 */
function testThemeDistribution() {
  logInfo('🧪 Testing getThemeDistribution method');
  
  // Get theme distributions for different time windows
  const fifteenMinDistribution = contextManager.getThemeDistribution(15);
  const hourDistribution = contextManager.getThemeDistribution(60);
  const sixHourDistribution = contextManager.getThemeDistribution(360);
  
  // Display theme distributions
  logInfo('Theme distribution (last 15 minutes):');
  logDistribution(fifteenMinDistribution);
  
  logInfo('Theme distribution (last hour):');
  logDistribution(hourDistribution);
  
  logInfo('Theme distribution (last six hours):');
  logDistribution(sixHourDistribution);
}

/**
 * Test theme performance metrics
 */
function testThemePerformance() {
  logInfo('🧪 Testing getThemePerformance method');
  
  // Test performance for common themes
  const aiPerformance = contextManager.getThemePerformance('AI_BOTS');
  const memePerformance = contextManager.getThemePerformance('MEME');
  const gamingPerformance = contextManager.getThemePerformance('GAMING');
  
  if (aiPerformance) {
    logInfo('AI_BOTS Theme Performance:');
    logInfo(`  Count: ${aiPerformance.count}`);
    logInfo(`  Avg Confidence: ${aiPerformance.avgConfidence.toFixed(2)}`);
    logInfo(`  Avg Market Heat: ${aiPerformance.avgMarketHeat.toFixed(2)}`);
    logInfo(`  Recent Frequency: ${aiPerformance.recentFrequency.toFixed(2)} tokens/hour`);
  }
  
  if (memePerformance) {
    logInfo('MEME Theme Performance:');
    logInfo(`  Count: ${memePerformance.count}`);
    logInfo(`  Avg Confidence: ${memePerformance.avgConfidence.toFixed(2)}`);
    logInfo(`  Avg Market Heat: ${memePerformance.avgMarketHeat.toFixed(2)}`);
    logInfo(`  Recent Frequency: ${memePerformance.recentFrequency.toFixed(2)} tokens/hour`);
  }
  
  if (gamingPerformance) {
    logInfo('GAMING Theme Performance:');
    logInfo(`  Count: ${gamingPerformance.count}`);
    logInfo(`  Avg Confidence: ${gamingPerformance.avgConfidence.toFixed(2)}`);
    logInfo(`  Avg Market Heat: ${gamingPerformance.avgMarketHeat.toFixed(2)}`);
    logInfo(`  Recent Frequency: ${gamingPerformance.recentFrequency.toFixed(2)} tokens/hour`);
  }
}

/**
 * Test windowed statistics
 */
function testWindowedStats() {
  logInfo('🧪 Testing getWindowedStats method');
  
  // Get stats for different time windows
  const fifteenMinStats = contextManager.getWindowedStats(15);
  const hourStats = contextManager.getWindowedStats(60);
  const sixHourStats = contextManager.getWindowedStats(360);
  
  // Display windowed statistics
  logInfo('Statistics (last 15 minutes):');
  logInfo(`  Total Tokens: ${fifteenMinStats.totalTokens}`);
  logInfo(`  Unique Themes: ${fifteenMinStats.uniqueThemes}`);
  logInfo(`  Avg Market Heat: ${fifteenMinStats.avgMarketHeat.toFixed(2)}`);
  logInfo(`  Avg Social Score: ${fifteenMinStats.avgSocialScore.toFixed(2)}`);
  logInfo(`  Activity Level: ${fifteenMinStats.activityLevel}`);
  logInfo(`  Tokens Per Minute: ${fifteenMinStats.tokensPerMinute.toFixed(2)}`);
  
  if (fifteenMinStats.topThemes.length > 0) {
    logInfo('  Top Themes:');
    fifteenMinStats.topThemes.forEach(theme => {
      logInfo(`    ${theme.theme}: ${theme.count} tokens`);
    });
  }
  
  // Hour stats summary
  logInfo('Statistics (last hour):');
  logInfo(`  Total Tokens: ${hourStats.totalTokens}`);
  logInfo(`  Unique Themes: ${hourStats.uniqueThemes}`);
  logInfo(`  Avg Market Heat: ${hourStats.avgMarketHeat.toFixed(2)}`);
  
  // Six hour stats summary
  logInfo('Statistics (last six hours):');
  logInfo(`  Total Tokens: ${sixHourStats.totalTokens}`);
  logInfo(`  Unique Themes: ${sixHourStats.uniqueThemes}`);
  logInfo(`  Avg Market Heat: ${sixHourStats.avgMarketHeat.toFixed(2)}`);
}

/**
 * Test market mood functionality
 */
function testMarketMood() {
  logInfo('🧪 Testing getMarketMood method');
  
  const mood = contextManager.getMarketMood();
  
  logInfo('Current Market Mood:');
  logInfo(`  Activity Level: ${mood.activityLevel}`);
  logInfo(`  Theme Diversity: ${mood.themeDiversity.toFixed(2)}`);
  logInfo(`  Quality Trend: ${mood.qualityTrend}`);
  logInfo(`  Interpretation: ${mood.interpretation}`);
}

/**
 * Test relevant context functionality
 */
function testRelevantContext() {
  logInfo('🧪 Testing getRelevantContext method');
  
  // Test with an AI_BOTS token
  const aiToken = {
    mintAddress: 'SAMPLENEWAI',
    name: 'AI_SuperBot',
    theme: 'AI_BOTS'
  };
  
  const aiContext = contextManager.getRelevantContext(aiToken);
  
  logInfo('Relevant Context for an AI_BOTS token:');
  logInfo(`  Theme: ${aiContext.token.theme}`);
  logInfo(`  Similar Tokens: ${aiContext.themeContext.similarTokens.length}`);
  
  if (aiContext.themeContext.performance) {
    logInfo(`  Theme Avg Market Heat: ${aiContext.themeContext.performance.avgMarketHeat.toFixed(2)}`);
  }
  
  logInfo(`  Market Mood: ${aiContext.marketContext.mood.interpretation}`);
  
  logInfo('  Market Insights:');
  aiContext.insightSummary.forEach(insight => {
    logInfo(`    - ${insight}`);
  });
  
  // Also test with a different theme
  const memeToken = {
    mintAddress: 'SAMPLENEWMEME',
    name: 'MemeLord',
    theme: 'MEME'
  };
  
  const memeContext = contextManager.getRelevantContext(memeToken);
  
  logInfo('Relevant Context for a MEME token:');
  logInfo(`  Market Insights:`);
  memeContext.insightSummary.forEach(insight => {
    logInfo(`    - ${insight}`);
  });
}

/**
 * Helper: Log theme distribution in a readable format
 */
function logDistribution(distribution) {
  // Convert to array and sort by count
  const sortedThemes = Object.entries(distribution)
    .map(([theme, count]) => ({ theme, count }))
    .sort((a, b) => b.count - a.count);
  
  sortedThemes.forEach(({ theme, count }) => {
    logInfo(`  ${theme}: ${count} tokens`);
  });
}

/**
 * Helper: Format date to readable string
 */
function formatDate(date) {
  return date.toLocaleTimeString();
}

// Run the test
testContextManager();
