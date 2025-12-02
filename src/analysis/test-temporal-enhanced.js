// test-temporal-enhanced.js - Test script for enhanced temporal context features
// Demonstrates the system's understanding of temporal cycles and strategic timing

import * as temporalContext from './temporalContext.js';
import { logInfo, logSeparator, logSuccess, logWarning } from '../utils/logger.js';

/**
 * Test the enhanced temporalContext module with various dates
 */
async function testEnhancedTemporalContext() {
  logInfo('🧪 Testing Enhanced Temporal Context - Temporal Intelligence');
  logSeparator();
  
  // Test with different dates to demonstrate dynamic temporal awareness
  testHalloweenPeak();
  logSeparator();
  
  testPostHalloweenCrash();
  logSeparator();
  
  testChristmasPeak();
  logSeparator();
  
  testValentinesPeak();
  logSeparator();
  
  logSuccess('✅ Enhanced Temporal Context test complete!');
}

/**
 * Test Date 1: October 30, 2025 at 8 PM 
 * Should show: Halloween at peak intensity, optimal launch window, peak approaching warnings
 */
function testHalloweenPeak() {
  logInfo('🧪 Test Date 1: October 30, 2025 at 8 PM (Halloween Peak)');
  
  // Mock current date to test specific scenario
  const mockDate = new Date(2025, 9, 30, 20, 0, 0); // Oct 30, 2025, 8:00 PM
  
  // Test seasonal intensities
  testSeasonalIntensities(mockDate);
  
  // Test transition windows
  testTransitionWindows(mockDate);
  
  // Test launch timing quality
  testLaunchTimingQuality(mockDate);
  
  // Test upcoming cultural moments
  testUpcomingEvents(mockDate);
  
  // Test historical comparison
  testHistoricalComparison(mockDate);
}

/**
 * Test Date 2: November 1, 2025 at 10 AM
 * Should show: Halloween crash, poor launch window, Thanksgiving preparation window emerging
 */
function testPostHalloweenCrash() {
  logInfo('🧪 Test Date 2: November 1, 2025 at 10 AM (Post-Halloween)');
  
  // Mock current date to test specific scenario
  const mockDate = new Date(2025, 10, 1, 10, 0, 0); // Nov 1, 2025, 10:00 AM
  
  // Test seasonal intensities
  testSeasonalIntensities(mockDate);
  
  // Test transition windows
  testTransitionWindows(mockDate);
  
  // Test launch timing quality
  testLaunchTimingQuality(mockDate);
  
  // Test upcoming cultural moments
  testUpcomingEvents(mockDate);
  
  // Test historical comparison
  testHistoricalComparison(mockDate);
}

/**
 * Test Date 3: December 20, 2025 at 7 PM
 * Should show: Christmas peak building, optimal launch window, New Year's approaching
 */
function testChristmasPeak() {
  logInfo('🧪 Test Date 3: December 20, 2025 at 7 PM (Christmas Peak Building)');
  
  // Mock current date to test specific scenario
  const mockDate = new Date(2025, 11, 20, 19, 0, 0); // Dec 20, 2025, 7:00 PM
  
  // Test seasonal intensities
  testSeasonalIntensities(mockDate);
  
  // Test transition windows
  testTransitionWindows(mockDate);
  
  // Test launch timing quality
  testLaunchTimingQuality(mockDate);
  
  // Test upcoming cultural moments
  testUpcomingEvents(mockDate);
  
  // Test historical comparison
  testHistoricalComparison(mockDate);
}

/**
 * Test Date 4: February 13, 2025 at 3 PM
 * Should show: Valentine's peak approaching, good launch window
 */
function testValentinesPeak() {
  logInfo('🧪 Test Date 4: February 13, 2025 at 3 PM (Valentine\'s Peak Approaching)');
  
  // Mock current date to test specific scenario
  const mockDate = new Date(2025, 1, 13, 15, 0, 0); // Feb 13, 2025, 3:00 PM
  
  // Test seasonal intensities
  testSeasonalIntensities(mockDate);
  
  // Test transition windows
  testTransitionWindows(mockDate);
  
  // Test launch timing quality
  testLaunchTimingQuality(mockDate);
  
  // Test upcoming cultural moments
  testUpcomingEvents(mockDate);
  
  // Test historical comparison
  testHistoricalComparison(mockDate);
}

/**
 * Test seasonal intensities for a specific date
 */
function testSeasonalIntensities(mockDate) {
  const month = mockDate.getMonth();
  const day = mockDate.getDate();
  
  logInfo(`\n📊 SEASONAL INTENSITIES (${mockDate.toLocaleDateString()}):`);
  
  // Get all seasonal intensities
  const intensities = temporalContext.getSeasonalIntensities(month, day);
  
  // Find active seasons (intensity > 0.1)
  const activeSeasons = Object.entries(intensities)
    .filter(([_, intensity]) => intensity > 0.1)
    .sort((a, b) => b[1] - a[1]);
  
  if (activeSeasons.length === 0) {
    logInfo('  No active seasonal themes detected (all < 10% intensity)');
    return;
  }
  
  // Display active seasons
  activeSeasons.forEach(([theme, intensity]) => {
    const intensityPercent = (intensity * 100).toFixed(1);
    let intensityDesc = '';
    
    if (intensity >= 0.9) intensityDesc = 'MAXIMUM INTENSITY';
    else if (intensity >= 0.8) intensityDesc = 'VERY HIGH INTENSITY';
    else if (intensity >= 0.6) intensityDesc = 'HIGH INTENSITY';
    else if (intensity >= 0.4) intensityDesc = 'MODERATE INTENSITY';
    else if (intensity >= 0.2) intensityDesc = 'LOW INTENSITY';
    else intensityDesc = 'MINIMAL INTENSITY';
    
    logInfo(`  ${theme}: ${intensityPercent}% (${intensityDesc})`);
  });
  
  // Strategic interpretation
  const mainSeason = activeSeasons[0];
  if (mainSeason && mainSeason[1] >= 0.8) {
    logInfo(`  → INSIGHT: ${mainSeason[0]} is at PEAK SEASON - maximum theme relevance`);
  } else if (mainSeason && mainSeason[1] >= 0.6) {
    logInfo(`  → INSIGHT: ${mainSeason[0]} is HIGHLY ACTIVE - strong theme relevance`);
  } else if (mainSeason && mainSeason[1] >= 0.3) {
    logInfo(`  → INSIGHT: ${mainSeason[0]} is MODERATELY ACTIVE - notable theme relevance`);
  } else if (mainSeason) {
    logInfo(`  → INSIGHT: ${mainSeason[0]} has EMERGING RELEVANCE - early theme development`);
  }
}

/**
 * Test transition windows for a specific date
 */
function testTransitionWindows(mockDate) {
  // Save original Date implementation
  const OriginalDate = global.Date;
  
  try {
    // Mock Date to return our test date
    global.Date = class extends OriginalDate {
      constructor() {
        if (arguments.length === 0) {
          return new OriginalDate(mockDate.getTime());
        }
        return new OriginalDate(...arguments);
      }
    };
    global.Date.now = () => mockDate.getTime();
    
    logInfo(`\n🔄 TEMPORAL TRANSITIONS (${mockDate.toLocaleDateString()}):`);
    
    // Get transition windows
    const transitions = temporalContext.getTemporalTransitionWindow(mockDate.getMonth(), mockDate.getDate());
    
    if (transitions.length === 0) {
      logInfo('  No major temporal transitions detected');
      return;
    }
    
    // Display transitions
    transitions.forEach(transition => {
      const { event, hoursUntil, type, recommendation } = transition;
      
      let typeEmoji = '🔍';
      switch (type) {
        case 'PEAK_APPROACHING': typeEmoji = '⏫'; break;
        case 'PEAK_ACTIVE': typeEmoji = '🔝'; break;
        case 'PEAK_ENDING': typeEmoji = '⏬'; break;
        case 'PREPARATION_WINDOW': typeEmoji = '⏳'; break;
      }
      
      let hoursText = '';
      if (hoursUntil > 0) {
        if (hoursUntil >= 24) {
          const days = Math.floor(hoursUntil / 24);
          hoursText = `in ${days} day${days !== 1 ? 's' : ''}`;
        } else {
          hoursText = `in ${hoursUntil} hour${hoursUntil !== 1 ? 's' : ''}`;
        }
      } else {
        hoursText = 'ACTIVE NOW';
      }
      
      logInfo(`  ${typeEmoji} ${event} (${type}) - ${hoursText}`);
      logInfo(`    → ${recommendation}`);
    });
  } finally {
    // Restore original Date implementation
    global.Date = OriginalDate;
  }
}

/**
 * Test launch timing quality for a specific date
 */
function testLaunchTimingQuality(mockDate) {
  const hour = mockDate.getHours();
  const dayOfWeek = mockDate.toLocaleDateString('en-US', { weekday: 'long' });
  
  logInfo(`\n⏰ LAUNCH TIMING QUALITY (${mockDate.toLocaleDateString()} ${mockDate.toLocaleTimeString()}):`);
  
  // Get launch timing quality
  const timing = temporalContext.getLaunchTimingQuality(hour, dayOfWeek);
  
  // Display quality
  let qualityEmoji = '⚠️';
  switch (timing.quality) {
    case 'OPTIMAL': qualityEmoji = '🌟'; break;
    case 'GOOD': qualityEmoji = '✅'; break;
    case 'MODERATE': qualityEmoji = '➖'; break;
    case 'POOR': qualityEmoji = '⚠️'; break;
    case 'BAD': qualityEmoji = '❌'; break;
  }
  
  logInfo(`  ${qualityEmoji} Launch Quality: ${timing.quality}`);
  logInfo(`  Reason: ${timing.reasoning}`);
  logInfo(`  Next optimal window: ${timing.nextOptimalWindow}`);
  
  // Strategic advice
  if (timing.quality === 'OPTIMAL' || timing.quality === 'GOOD') {
    logInfo(`  → INSIGHT: NOW is a good time to launch tokens - high engagement expected`);
  } else {
    logInfo(`  → INSIGHT: Consider waiting until ${timing.nextOptimalWindow} for better launch results`);
  }
}

/**
 * Test upcoming events for a specific date
 */
function testUpcomingEvents(mockDate) {
  // Save original Date implementation
  const OriginalDate = global.Date;
  
  try {
    // Mock Date to return our test date
    global.Date = class extends OriginalDate {
      constructor() {
        if (arguments.length === 0) {
          return new OriginalDate(mockDate.getTime());
        }
        return new OriginalDate(...arguments);
      }
    };
    global.Date.now = () => mockDate.getTime();
    
    logInfo(`\n📅 UPCOMING CULTURAL MOMENTS (from ${mockDate.toLocaleDateString()}):`);
    
    // Get upcoming events (next 30 days)
    const events = temporalContext.getUpcomingCulturalMoments(mockDate, 30);
    
    if (events.length === 0) {
      logInfo('  No major cultural events in the next 30 days');
      return;
    }
    
    // Display events
    events.forEach(event => {
      const { name, daysUntil, preparationRecommendation } = event;
      
      logInfo(`  ${name} - in ${daysUntil} day${daysUntil !== 1 ? 's' : ''}`);
      logInfo(`    → ${preparationRecommendation}`);
    });
  } finally {
    // Restore original Date implementation
    global.Date = OriginalDate;
  }
}

/**
 * Test historical comparison for a specific date
 */
function testHistoricalComparison(mockDate) {
  const month = mockDate.getMonth();
  const day = mockDate.getDate();
  
  logInfo(`\n📜 HISTORICAL CONTEXT (${mockDate.toLocaleDateString()}):`);
  
  // Get historical comparison
  const history = temporalContext.getHistoricalComparison(month, day);
  
  if (!history.available) {
    logInfo('  No specific historical data available for this date');
    return;
  }
  
  // Display historical context
  logInfo(`  ${history.summary}`);
}

// Run the test
testEnhancedTemporalContext();
