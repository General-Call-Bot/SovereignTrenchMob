/**
 * Debug script to test PowerToast and identify issues
 */

import { Toast, isWinRTAvailable } from 'powertoast';
import { logInfo, logSuccess, logError } from './src/utils/logger.js';

async function debugPowerToast() {
  console.log('\n=== PowerToast Debug Test ===\n');

  // Check WinRT availability
  logInfo(`WinRT Available: ${isWinRTAvailable}`);

  if (!isWinRTAvailable) {
    logInfo('WinRT not available - will use PowerShell fallback');
  } else {
    logSuccess('WinRT is available - using native toasts');
  }

  console.log('\n--- Test 1: Simple Toast ---');
  try {
    const simpleToast = new Toast({
      title: 'Test Notification',
      message: 'This is a simple test',
      sound: 'Default'
    });

    logInfo('Showing simple toast...');
    await simpleToast.show();
    logSuccess('Simple toast shown successfully');

    // Wait for user to see it
    await sleep(3000);

  } catch (error) {
    logError(`Simple toast failed: ${error.message}`);
    console.error(error.stack);
  }

  console.log('\n--- Test 2: Toast with Buttons ---');
  try {
    const buttonToast = new Toast({
      title: 'Test with Buttons',
      message: 'This notification has action buttons',
      sound: 'Default',
      duration: 'long',
      actions: [
        {
          type: 'protocol',
          label: 'Open Google',
          arguments: 'https://google.com'
        },
        {
          type: 'protocol',
          label: 'Open GitHub',
          arguments: 'https://github.com'
        }
      ]
    });

    logInfo('Showing toast with buttons...');
    await buttonToast.show();
    logSuccess('Button toast shown successfully');

    await sleep(3000);

  } catch (error) {
    logError(`Button toast failed: ${error.message}`);
    console.error(error.stack);
  }

  console.log('\n--- Test 3: Force PowerShell Fallback ---');
  try {
    const psToast = new Toast({
      title: 'PowerShell Fallback Test',
      message: 'Testing PowerShell fallback',
      sound: 'Default'
    });

    logInfo('Showing toast with PowerShell fallback...');
    await psToast.show({ disableWinRT: true });
    logSuccess('PowerShell toast shown successfully');

  } catch (error) {
    logError(`PowerShell toast failed: ${error.message}`);
    console.error(error.stack);
  }

  console.log('\n=== Debug Test Complete ===\n');
  logInfo('Did you see any Windows notifications?');
  logInfo('If not, possible issues:');
  logInfo('  1. Windows notification settings may be blocking toasts');
  logInfo('  2. Focus Assist mode may be enabled');
  logInfo('  3. PowerShell execution policy may be restricted');
  logInfo('  4. NodeRT native modules not installed');
  logInfo('\nCheck Windows Settings > System > Notifications');
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

debugPowerToast().catch(error => {
  console.error('Debug test failed:', error);
  process.exit(1);
});
