// themeDiscovery.js - Discovers new trending themes from AI suggestions
// Analyzes patterns and suggests new theme categories automatically

import { analyzeSuggestedThemes, getThemeConfidenceStats, getDecisionHistory } from './enhancedAIDetector.js';
import { logInfo, logSuccess } from '../utils/logger.js';

/**
 * Generate a theme discovery report
 * Shows suggested new themes and quality metrics
 */
export function generateThemeDiscoveryReport() {
  console.log('\n═══════════════════════════════════════════════════════════════');
  console.log('🔍 THEME DISCOVERY REPORT');
  console.log('═══════════════════════════════════════════════════════════════\n');
  
  // Get suggested new themes
  const suggestions = analyzeSuggestedThemes();
  
  if (suggestions.length > 0) {
    console.log('📊 SUGGESTED NEW THEMES (appearing 5+ times):\n');
    suggestions.forEach(({ theme, count }) => {
      console.log(`  🎯 ${theme}: ${count} tokens`);
    });
    console.log('');
  } else {
    console.log('  No new theme suggestions yet (need more data)\n');
  }
  
  // Get theme quality metrics
  const stats = getThemeConfidenceStats();
  
  if (stats.length > 0) {
    console.log('📈 THEME DETECTION QUALITY (by avg confidence):\n');
    stats.slice(0, 10).forEach(({ theme, avgConfidence, sampleSize }) => {
      const quality = avgConfidence >= 0.8 ? '✅' : avgConfidence >= 0.6 ? '⚠️' : '❌';
      console.log(`  ${quality} ${theme.padEnd(15)} ${avgConfidence} (${sampleSize} samples)`);
    });
    console.log('');
  }
  
  // Get recent decisions summary
  const recentDecisions = getDecisionHistory(20);
  const themeDistribution = recentDecisions.reduce((acc, d) => {
    acc[d.theme] = (acc[d.theme] || 0) + 1;
    return acc;
  }, {});
  
  console.log('📉 LAST 20 CATEGORIZATIONS:\n');
  Object.entries(themeDistribution)
    .sort(([_, a], [__, b]) => b - a)
    .forEach(([theme, count]) => {
      const bar = '█'.repeat(Math.ceil(count / 2));
      console.log(`  ${theme.padEnd(12)} ${bar} ${count}`);
    });
  
  console.log('\n═══════════════════════════════════════════════════════════════\n');
}

/**
 * Get trending themes analysis
 */
export function getTrendingThemes(timeWindowMinutes = 60) {
  const cutoffTime = new Date(Date.now() - timeWindowMinutes * 60 * 1000);
  const recentDecisions = getDecisionHistory(1000)
    .filter(d => d.timestamp >= cutoffTime);
  
  const distribution = recentDecisions.reduce((acc, d) => {
    if (!acc[d.theme]) {
      acc[d.theme] = {
        count: 0,
        totalConfidence: 0,
        examples: []
      };
    }
    acc[d.theme].count += 1;
    acc[d.theme].totalConfidence += d.confidence;
    if (acc[d.theme].examples.length < 3) {
      acc[d.theme].examples.push(d.tokenName);
    }
    return acc;
  }, {});
  
  return Object.entries(distribution)
    .map(([theme, data]) => ({
      theme,
      count: data.count,
      avgConfidence: (data.totalConfidence / data.count).toFixed(2),
      examples: data.examples
    }))
    .sort((a, b) => b.count - a.count);
}

/**
 * Export learning data for external analysis
 */
export function exportLearningData() {
  return {
    suggestedThemes: analyzeSuggestedThemes(),
    confidenceStats: getThemeConfidenceStats(),
    recentDecisions: getDecisionHistory(100),
    trending: getTrendingThemes(60)
  };
}
