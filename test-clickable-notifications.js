/**
 * Test script for enhanced clickable notifications
 * Demonstrates SnoreToast capabilities with action buttons and URLs
 */

import notificationManager from './src/notifications/notificationManager.js';
import { logInfo, logSuccess } from './src/utils/logger.js';

async function testClickableNotifications() {
  console.log('\n=== 🧪 Testing PowerToast Notifications with Action Buttons ===\n');

  // Test token data - real token from your example
  const testMint = 'E9adEshu3Rsh15RiJ9FS31dtBCCbpDASLkPbf69gTkJH';

  logInfo('📝 Testing PowerToast with clickable buttons...\n');
  logInfo('🎯 Each notification will have two action buttons:');
  logInfo('   • "Open Axiom" - Opens Axiom Pro chart');
  logInfo('   • "Pump.fun" - Opens Pump.fun page\n');

  // Test 1: Price Spike Alert
  logInfo('1️⃣ Testing PRICE SPIKE alert...');
  await notificationManager.sendDesktop(
    'PRICE SPIKE',
    'TestCoin +25.3% in 10s',
    {
      mintAddress: testMint,
      useButtons: true
    }
  );
  logSuccess('   ✅ Price spike notification sent\n');
  await sleep(3000);

  // Test 2: Volume Surge Alert
  logInfo('2️⃣ Testing VOLUME SURGE alert...');
  await notificationManager.sendDesktop(
    'VOLUME SURGE',
    'TestCoin: 8.5 SOL added (3x average)',
    {
      mintAddress: testMint,
      useButtons: true
    }
  );
  logSuccess('   ✅ Volume surge notification sent\n');
  await sleep(3000);

  // Test 3: Graduation Proximity
  logInfo('3️⃣ Testing GRADUATION PROXIMITY alert...');
  await notificationManager.sendDesktop(
    'NEAR GRADUATION',
    'TestCoin needs only 1.2 SOL (98.6% complete)',
    {
      mintAddress: testMint,
      useButtons: true
    }
  );
  logSuccess('   ✅ Graduation proximity notification sent\n');
  await sleep(3000);

  // Test 4: Whale Launch
  logInfo('4️⃣ Testing WHALE LAUNCH alert...');
  await notificationManager.sendDesktop(
    'WHALE LAUNCH',
    'TestCoin: 7.5 SOL initial buy',
    {
      mintAddress: testMint,
      useButtons: true
    }
  );
  logSuccess('   ✅ Whale launch notification sent\n');
  await sleep(3000);

  // Test 5: High-Value Opportunity
  logInfo('5️⃣ Testing HIGH-VALUE OPPORTUNITY alert...');
  await notificationManager.sendDesktop(
    'High-Value Opportunity (87/100)',
    'TestCoin - SANTA\nMeta: Christmas (Critical)',
    {
      mintAddress: testMint,
      useButtons: true
    }
  );
  logSuccess('   ✅ High-value opportunity notification sent\n');

  console.log('\n📋 Test Summary:\n');
  logInfo('✅ All notification types tested successfully!');
  logInfo('\n💡 What you should see:');
  logInfo('   • 5 Windows toast notifications with sound');
  logInfo('   • Each notification has TWO clickable action buttons');
  logInfo('   • "Open Axiom" button opens Axiom Pro chart');
  logInfo('   • "Pump.fun" button opens Pump.fun page');
  logInfo('   • NO auto-opening tabs (prevents tab spam!)');
  logInfo('   • YOU control when tabs open by clicking buttons');
  logInfo('\n🔗 Button Destinations:');
  logInfo('   • Axiom Pro: https://axiom.trade/meme/[mint]?chain=sol');
  logInfo('   • Pump.fun: https://pump.fun/[mint]');
  logInfo('\n⚙️ How It Works:');
  logInfo('   • PowerToast creates native Windows 10/11 toasts');
  logInfo('   • Action buttons use protocol activation (direct URL open)');
  logInfo('   • Click whichever button you want - or ignore the notification');
  logInfo('   • Solves the "tab spam" problem during fast market moves');

  console.log('\n✅ Test complete!\n');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// Run tests
testClickableNotifications().catch(error => {
  console.error('❌ Test failed:', error);
  process.exit(1);
});
