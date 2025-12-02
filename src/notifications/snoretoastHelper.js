/**
 * Direct SnoreToast integration for Windows notifications
 * Provides better control over clickable links and action buttons
 */

import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import { fileURLToPath } from 'url';
import { logInfo, logWarning, logError } from '../utils/logger.js';

const execFileAsync = promisify(execFile);

// Get path to SnoreToast executable
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const snoreToastPath = path.join(
  __dirname,
  '../../node_modules/node-notifier/vendor/snoreToast/snoretoast-x64.exe'
);

/**
 * Send notification using SnoreToast directly
 * @param {Object} options - Notification options
 * @param {string} options.title - Notification title
 * @param {string} options.message - Notification body
 * @param {string} options.url - URL to open when clicked
 * @param {string} options.icon - Path to icon (optional)
 * @param {boolean} options.silent - No sound (default: false)
 * @param {number} options.duration - Display duration (default: short)
 */
export async function sendSnoreToast(options) {
  try {
    const args = [];

    // Required parameters (remove emojis which cause issues)
    const cleanTitle = (options.title || 'Notification').replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();
    const cleanMessage = (options.message || '').replace(/[\u{1F300}-\u{1F9FF}]/gu, '').trim();

    args.push('-t', cleanTitle);
    args.push('-m', cleanMessage);

    // App ID (groups notifications)
    args.push('-appID', 'PumpTrendAnalyzer');

    // Clickable URL
    if (options.url) {
      args.push('-p', options.url);
    }

    // Icon
    if (options.icon) {
      args.push('-i', options.icon);
    }

    // Sound
    if (!options.silent) {
      args.push('-s', 'ms-winsoundevent:Notification.Default');
    }

    // Duration (short, long)
    if (options.duration === 'long') {
      args.push('-d', 'long');
    } else {
      args.push('-d', 'short');
    }

    // Execute SnoreToast
    const { stdout, stderr } = await execFileAsync(snoreToastPath, args, {
      timeout: 5000,
      windowsHide: true
    });

    // Check result
    if (stdout.includes('activated') || stdout.includes('dismissed') || stdout.includes('timeout')) {
      return true;
    }

    return true; // Assume success if no error

  } catch (error) {
    // Don't log error, just return false for silent fallback
    return false;
  }
}

/**
 * Send notification with retry fallback
 */
export async function sendNotificationWithFallback(options) {
  try {
    // Try SnoreToast first
    const success = await sendSnoreToast(options);
    if (success) {
      return true;
    }

    // Fallback to node-notifier if SnoreToast fails
    logWarning('SnoreToast failed, using node-notifier fallback');
    const notifier = (await import('node-notifier')).default;

    notifier.notify({
      title: options.title,
      message: options.message,
      sound: !options.silent,
      wait: false,
      timeout: 10
    });

    return true;

  } catch (error) {
    logError(`All notification methods failed: ${error.message}`);
    return false;
  }
}

export default { sendSnoreToast, sendNotificationWithFallback };
