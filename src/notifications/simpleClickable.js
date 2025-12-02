/**
 * Simple clickable notifications
 * Includes URL in notification text for easy copying
 * Uses node-open to automatically open browser
 */

import { logSuccess, logWarning } from '../utils/logger.js';
import { exec } from 'child_process';

/**
 * Send notification with auto-open URL in browser
 * Most reliable approach: show notification + auto-open browser
 */
export async function sendNotificationWithAutoOpen(options) {
  const { title, message, url } = options;

  try {
    // Import dynamically
    const notifier = (await import('node-notifier')).default;

    // Send notification with URL in text
    const fullMessage = `${message}\n\n🔗 ${url}`;

    notifier.notify({
      title: title,
      message: fullMessage,
      sound: true,
      wait: false,
      timeout: 15 // Show for longer since it has URL
    });

    // Auto-open URL in browser after 1 second delay
    if (url && options.autoOpen !== false) {
      setTimeout(() => {
        // Use Windows 'start' command to open URL
        exec(`start "" "${url}"`, { windowsHide: true }, (error) => {
          if (!error) {
            logSuccess(`✅ Opened ${url.includes('axiom') ? 'Axiom' : 'chart'} in browser`);
          }
        });
      }, 1000); // 1 second delay to let user read notification
    }

    logSuccess('✅ Desktop notification sent with URL');
    return true;

  } catch (error) {
    logWarning(`Notification failed: ${error.message}`);
    return false;
  }
}

/**
 * Send notification with URL in text only (no auto-open)
 */
export async function sendNotificationWithURL(options) {
  const { title, message, url } = options;

  try {
    const notifier = (await import('node-notifier')).default;

    // Include URL in notification text for easy copying
    const fullMessage = url ? `${message}\n\n🔗 ${url}` : message;

    notifier.notify({
      title: title,
      message: fullMessage,
      sound: true,
      wait: false,
      timeout: 15
    });

    logSuccess('✅ Desktop notification sent with URL');
    return true;

  } catch (error) {
    logWarning(`Notification failed: ${error.message}`);
    return false;
  }
}

export default { sendNotificationWithAutoOpen, sendNotificationWithURL };
