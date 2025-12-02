/**
 * Test the old node-notifier method that was working
 */

import notifier from 'node-notifier';
import { logInfo, logSuccess } from './src/utils/logger.js';

console.log('\n=== Testing node-notifier (old working method) ===\n');

logInfo('Sending node-notifier toast...');

notifier.notify({
  title: 'node-notifier Test',
  message: 'Testing if node-notifier still works',
  sound: true,
  wait: false,
  timeout: 10,
  appID: 'Pump Trend Analyzer'
});

logSuccess('Notification sent via node-notifier');

console.log('\nDid you see the notification?');
console.log('If YES: node-notifier works, PowerToast has an issue');
console.log('If NO: Windows notifications are blocked for all methods\n');
