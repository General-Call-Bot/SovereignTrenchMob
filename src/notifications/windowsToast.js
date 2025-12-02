/**
 * Windows Toast Notifications using PowerShell
 * Creates native Windows 10/11 notifications with clickable links
 */

import { exec } from 'child_process';
import { promisify } from 'util';
import { logSuccess, logWarning } from '../utils/logger.js';

const execAsync = promisify(exec);

/**
 * Send clickable Windows toast notification using PowerShell
 * @param {Object} options - Notification options
 * @param {string} options.title - Notification title
 * @param {string} options.message - Notification body
 * @param {string} options.url - URL to open when clicked
 */
export async function sendWindowsToast(options) {
  try {
    const { title, message, url } = options;

    // Escape single quotes in text
    const safeTitle = (title || 'Notification').replace(/'/g, "''");
    const safeMessage = (message || '').replace(/'/g, "''");
    const safeUrl = (url || '').replace(/'/g, "''");

    // PowerShell script to create toast notification
    const psScript = `
$appId = 'PumpTrendAnalyzer'
$title = '${safeTitle}'
$message = '${safeMessage}'
$url = '${safeUrl}'

# Load Windows.Data assembly
[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null

# Build XML for toast notification
$xml = @"
<toast launch="$url" activationType="protocol">
  <visual>
    <binding template="ToastGeneric">
      <text>$title</text>
      <text>$message</text>
      <text placement="attribution">Click to view chart</text>
    </binding>
  </visual>
  <actions>
    <action content="View" arguments="$url" activationType="protocol" />
  </actions>
  <audio src="ms-winsoundevent:Notification.Default" />
</toast>
"@

try {
  $toastXml = [Windows.Data.Xml.Dom.XmlDocument]::new()
  $toastXml.LoadXml($xml)

  $toast = [Windows.UI.Notifications.ToastNotification]::new($toastXml)
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show($toast)

  Write-Host "SUCCESS"
} catch {
  Write-Host "ERROR: $_"
}
`.trim();

    // Execute PowerShell command
    const { stdout, stderr } = await execAsync(
      `powershell -NoProfile -NonInteractive -Command "${psScript.replace(/"/g, '\\"')}"`,
      { timeout: 5000, windowsHide: true }
    );

    if (stdout.includes('SUCCESS')) {
      return true;
    }

    return false;

  } catch (error) {
    return false;
  }
}

/**
 * Send notification with automatic fallback
 */
export async function sendClickableNotification(options) {
  // Try PowerShell toast first (most reliable for clickable links)
  const success = await sendWindowsToast(options);

  if (success) {
    logSuccess('✅ Desktop notification sent (clickable)');
    return true;
  }

  // Fallback to simple notification without clickable link
  logWarning('Clickable notification failed, using simple notification');
  const notifier = (await import('node-notifier')).default;

  notifier.notify({
    title: options.title,
    message: options.message + '\n\n' + (options.url || ''),
    sound: true,
    wait: false,
    timeout: 10
  });

  return true;
}

export default { sendClickableNotification, sendWindowsToast };
