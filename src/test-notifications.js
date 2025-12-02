import { notificationManager } from './notifications/notificationManager.js';
import { logInfo, logSuccess, logError } from './utils/logger.js';

/**
 * Test script for verifying notification functionality
 * 
 * Usage: node src/test-notifications.js
 */

// Simple notification test that sends to all configured channels
async function testAllChannels() {
  logInfo('🔔 Running basic notification test...');
  
  try {
    await notificationManager.testNotifications();
    logSuccess('✅ Basic test completed');
  } catch (error) {
    logError('Failed to run basic test:', error);
  }
}

// Test a high-value opportunity notification
async function testHighValueOpportunity() {
  logInfo('🔔 Testing high-value opportunity notification...');
  
  try {
    // Mock token data
    const tokenData = {
      name: 'TEST_TOKEN',
      symbol: 'TEST',
      mint_address: 'test123456789',
      metaTrend: 'TESTING',
      trendStatus: 'critical',
      positionInTrend: 2,
      buyerComposition: {
        quality: 'excellent',
        botPercentage: '5.0',
        smartMoneyCount: 4,
        retailCount: 12
      }
    };
    
    // Mock opportunity score
    const opportunityScore = {
      score: 88,
      grade: 'A+ (Exceptional)',
      breakdown: {
        momentum: '30.5',
        metaTrend: 25,
        position: 15,
        buyerQuality: 25,
        rotationBonus: 6
      }
    };
    
    await notificationManager.alertHighValueOpportunity(tokenData, opportunityScore);
    logSuccess('✅ High-value opportunity test completed');
  } catch (error) {
    logError('Failed to test high-value opportunity:', error);
  }
}

// Test meta trend notifications
async function testMetaTrendNotifications() {
  logInfo('🔔 Testing meta trend notifications...');
  
  try {
    // Test critical meta
    await notificationManager.alertCriticalMeta('TEST_META', 10, 'critical');
    logSuccess('✅ Critical meta test completed');
    
    // Wait a moment to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 1000));
    
    // Test hot meta
    await notificationManager.alertHotMeta('ANOTHER_META', 6);
    logSuccess('✅ Hot meta test completed');
  } catch (error) {
    logError('Failed to test meta trend notifications:', error);
  }
}

// Main function to run all tests
async function runTests() {
  logInfo('🧪 Starting notification system tests');
  
  // Run all tests in sequence
  await testAllChannels();
  
  // Wait a moment between tests
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  await testHighValueOpportunity();
  
  // Wait a moment between tests
  await new Promise(resolve => setTimeout(resolve, 2000));
  
  await testMetaTrendNotifications();
  
  logSuccess('✅ All notification tests completed');
}

// Run tests
runTests()
  .then(() => {
    process.exit(0);
  })
  .catch(error => {
    logError('Test suite failed:', error);
    process.exit(1);
  });
