# Notification Setup Guide

The Pump Trend Analyzer now includes a multi-channel notification system that can alert you about high-value opportunities, meta trends, and important market events through Telegram, Discord, and desktop notifications.

## Telegram Bot Setup

1. Open Telegram and search for **@BotFather**
2. Send `/newbot` command
3. Follow prompts to name your bot
4. Copy the bot token provided
5. Start a chat with your new bot
6. Get your chat ID by visiting: `https://api.telegram.org/bot<YOUR_BOT_TOKEN>/getUpdates`
7. Send a message to your bot, then refresh the URL
8. Find your chat ID in the response
9. Add to your environment variables or .env file:
   ```
   TELEGRAM_ENABLED=true
   TELEGRAM_BOT_TOKEN=your_bot_token
   TELEGRAM_CHAT_ID=your_chat_id
   ```

## Discord Webhook Setup

1. Open Discord and go to Server Settings
2. Navigate to Integrations > Webhooks
3. Click "New Webhook"
4. Name it (e.g., "Pump Trend Analyzer")
5. Select the channel for notifications
6. Copy the webhook URL
7. Add to your environment variables or .env file:
   ```
   DISCORD_ENABLED=true
   DISCORD_WEBHOOK_URL=your_webhook_url
   ```

## Desktop Notifications

Desktop notifications work out of the box with no additional configuration required.

## Testing Notifications

After setup, you can test your notifications by running:

```javascript
import { notificationManager } from './src/notifications/notificationManager.js';
await notificationManager.testNotifications();
```

You should receive test messages on all configured channels.

## Notification Types

### High-Value Opportunities

Sent when a token's opportunity score reaches 75+ (configurable):
- Includes comprehensive breakdown of score components
- Provides links to view token on pump.fun
- Sent to all channels with high priority

### Meta Trend Alerts

Sent when new meta trends are detected:
- Critical Meta alerts (8+ tokens) sent to all channels
- Hot Meta alerts (5+ tokens) sent to Telegram and Discord

### Momentum Breakthrough

Sent when tokens show exceptional growth:
- Includes market cap growth, holder growth, and velocity metrics
- Sent to Telegram and Discord

### Capital Rotation

Sent when smart money is detected rotating into a token:
- Triggered when 2+ wallets rotate capital into the same token
- Provides meta trend context
- Sent to Telegram and Discord

## Configuration Options

You can customize notification thresholds in `src/config.js`:

```javascript
notifications: {
  telegram: {
    enabled: process.env.TELEGRAM_ENABLED === 'true',
    botToken: process.env.TELEGRAM_BOT_TOKEN || '',
    chatId: process.env.TELEGRAM_CHAT_ID || ''
  },
  discord: {
    enabled: process.env.DISCORD_ENABLED === 'true',
    webhookUrl: process.env.DISCORD_WEBHOOK_URL || ''
  },
  thresholds: {
    highValueScore: 75, // Alert on opportunities scoring 75+
    criticalMetaTokens: 8 // Alert when meta reaches 8+ tokens
  }
}
```

Adjust the threshold values to control notification frequency.
