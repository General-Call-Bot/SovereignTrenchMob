/**
 * PowerToast Manager - Native Windows 10/11 notifications with action buttons
 * Provides clickable buttons to open Axiom, Pump.fun, or copy URL to clipboard
 * Solves the "tab spam" problem by giving users control over when tabs open
 */

import { Toast } from 'powertoast';
import clipboardy from 'clipboardy';
import { logSuccess, logWarning, logError } from '../utils/logger.js';
import { exec } from 'child_process';

/**
 * Send Windows toast notification with action buttons
 * @param {Object} options - Notification options
 * @param {string} options.title - Notification title
 * @param {string} options.message - Notification body text
 * @param {string} options.mintAddress - Token mint address for building URLs
 * @param {Object} options.urls - URL collection (axiom, pumpfun, dexscreener)
 * @returns {Promise<boolean>} Success status
 */
export async function sendToastWithButtons(options) {
  const { title, message, mintAddress, urls } = options;

  if (!mintAddress) {
    logWarning('PowerToast requires mintAddress to build action buttons');
    return false;
  }

  // Build URLs if not provided
  const axiomUrl = urls?.axiom || `https://axiom.trade/meme/${mintAddress}?chain=sol`;
  const pumpUrl = urls?.pumpfun || `https://pump.fun/${mintAddress}`;
  const dexscreenerUrl = urls?.dexscreener || `https://dexscreener.com/solana/${mintAddress}`;

  try {
    // PowerToast configuration with action buttons
    const toastOptions = {
      title: title,
      message: message,
      icon: undefined, // Can add icon path later
      sound: 'Default',
      duration: 'long', // Show for longer since user needs to read and click

      // Action buttons - these appear directly on the notification
      actions: [
        {
          type: 'protocol', // Opens URL via Windows protocol handler
          label: 'Open Axiom',
          arguments: axiomUrl
        },
        {
          type: 'protocol',
          label: 'Pump.fun',
          arguments: pumpUrl
        }
      ]
    };

    // Create and show the toast
    const toast = new Toast(toastOptions);
    await toast.show();

    logSuccess(`✅ PowerToast notification sent: ${title}`);
    logSuccess(`   🔗 Axiom: ${axiomUrl}`);
    logSuccess(`   🔗 Pump: ${pumpUrl}`);

    return true;

  } catch (error) {
    logError(`PowerToast failed: ${error.message}`);
    return false;
  }
}

/**
 * Send simple toast without buttons (fallback or non-token alerts)
 * @param {Object} options
 * @param {string} options.title
 * @param {string} options.message
 */
export async function sendSimpleToast(options) {
  const { title, message } = options;

  try {
    const toast = new Toast({
      title: title,
      message: message,
      sound: 'Default',
      duration: 'short'
    });

    await toast.show();

    logSuccess(`✅ PowerToast notification sent: ${title}`);
    return true;

  } catch (error) {
    logError(`PowerToast failed: ${error.message}`);
    return false;
  }
}

/**
 * Copy URL to clipboard (helper function for manual copy)
 * @param {string} url - URL to copy
 */
export async function copyUrlToClipboard(url) {
  try {
    await clipboardy.write(url);
    logSuccess(`📋 Copied to clipboard: ${url}`);
    return true;
  } catch (error) {
    logWarning(`Clipboard copy failed: ${error.message}`);
    return false;
  }
}

/**
 * Send notification with auto-open fallback (for non-Windows or if powertoast fails)
 * @param {Object} options
 */
export async function sendWithAutoOpenFallback(options) {
  const { title, message, mintAddress, urls } = options;

  // Try PowerToast first
  const success = await sendToastWithButtons(options);

  if (!success) {
    // Fallback to auto-open approach
    logWarning('PowerToast failed, falling back to auto-open...');

    const axiomUrl = urls?.axiom || `https://axiom.trade/meme/${mintAddress}?chain=sol`;
    const fullMessage = `${message}\n\n🔗 ${axiomUrl}`;

    // Use basic notification + auto-open
    const notifier = (await import('node-notifier')).default;

    notifier.notify({
      title: title,
      message: fullMessage,
      sound: true,
      wait: false,
      timeout: 15,
      appID: 'Pump Trend Analyzer'
    });

    // Auto-open after 1 second
    setTimeout(() => {
      exec(`start "" "${axiomUrl}"`, { windowsHide: true }, (error) => {
        if (!error) {
          logSuccess(`✅ Opened Axiom in browser (fallback mode)`);
        }
      });
    }, 1000);
  }

  return true;
}

/**
 * Build complete URL collection for a token
 * @param {string} mintAddress
 * @returns {Object} URLs for axiom, pumpfun, dexscreener
 */
export function buildTokenUrls(mintAddress) {
  return {
    axiom: `https://axiom.trade/meme/${mintAddress}?chain=sol`,
    pumpfun: `https://pump.fun/${mintAddress}`,
    dexscreener: `https://dexscreener.com/solana/${mintAddress}`
  };
}

export default {
  sendToastWithButtons,
  sendSimpleToast,
  sendWithAutoOpenFallback,
  copyUrlToClipboard,
  buildTokenUrls
};
