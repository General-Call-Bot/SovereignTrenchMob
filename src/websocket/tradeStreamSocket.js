/**
 * Trade Stream Socket - Real-time trade subscription for active positions
 * Subscribes to individual token trades for instant rug detection
 *
 * CRITICAL: This replaces polling for position monitoring
 * Every trade fires a callback - no more 5-second delays
 */

import WebSocket from 'ws';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import config from '../config.js';

class TradeStreamSocket {
  constructor() {
    this.ws = null;
    this.subscribedTokens = new Map(); // mintAddress -> { callback, tokenName }
    this.reconnectAttempts = 0;
    this.maxReconnectAttempts = 10;
    this.isConnected = false;
    this.intentionalClose = false;
    this.reconnectTimer = null;
    this.pingInterval = null;
    this.lastMessageTime = Date.now();

    // Stats tracking
    this.stats = {
      tradesReceived: 0,
      buysReceived: 0,
      sellsReceived: 0,
      reconnects: 0,
      lastTradeTime: null
    };

    logInfo('📡 Trade Stream Socket initialized');
  }

  /**
   * Connect to the PumpPortal WebSocket
   */
  connect() {
    if (this.ws && this.isConnected) {
      logWarning('📡 Trade stream already connected');
      return;
    }

    this.intentionalClose = false;
    const wsUrl = config.websocket?.pumpportalUrl || 'wss://pumpportal.fun/api/data';

    try {
      // Clean up old WebSocket listeners to prevent memory leaks on reconnect
      if (this.ws) {
        this.ws.removeAllListeners();
        this.ws = null;
      }

      logInfo(`📡 Connecting trade stream to ${wsUrl}...`);
      this.ws = new WebSocket(wsUrl);

      this.ws.on('open', () => {
        this.isConnected = true;
        this.reconnectAttempts = 0;
        this.lastMessageTime = Date.now();
        logSuccess('📡 Trade stream connected!');

        // Resubscribe to all active tokens
        this.resubscribeAll();

        // Start ping/health check
        this.startHealthCheck();
      });

      this.ws.on('message', (data) => {
        this.lastMessageTime = Date.now();
        this.handleMessage(data);
      });

      this.ws.on('close', (code, reason) => {
        this.isConnected = false;
        this.stopHealthCheck();

        if (!this.intentionalClose) {
          logWarning(`📡 Trade stream disconnected (${code}). Reconnecting...`);
          this.scheduleReconnect();
        } else {
          logInfo('📡 Trade stream closed intentionally');
        }
      });

      this.ws.on('error', (error) => {
        logError(`📡 Trade stream error: ${error.message}`);
      });

    } catch (error) {
      logError(`📡 Failed to connect trade stream: ${error.message}`);
      this.scheduleReconnect();
    }
  }

  /**
   * Handle incoming WebSocket messages
   */
  handleMessage(data) {
    try {
      const msg = JSON.parse(data.toString());

      // Skip subscription confirmations
      if (msg.message) {
        logInfo(`📡 ${msg.message}`);
        return;
      }

      // Handle trade events (buy/sell)
      if (msg.txType === 'buy' || msg.txType === 'sell') {
        this.stats.tradesReceived++;

        if (msg.txType === 'buy') {
          this.stats.buysReceived++;
        } else {
          this.stats.sellsReceived++;
        }

        this.stats.lastTradeTime = Date.now();

        // Check if we're subscribed to this token
        const subscription = this.subscribedTokens.get(msg.mint);
        if (subscription && subscription.callback) {
          // Calculate price from market cap
          // pump.fun tokens have 1 billion total supply
          const TOTAL_SUPPLY = 1_000_000_000;
          const newPrice = msg.marketCapSol / TOTAL_SUPPLY;

          const tradeData = {
            type: msg.txType,
            mint: msg.mint,
            solAmount: msg.solAmount || 0,
            tokenAmount: msg.tokenAmount || 0,
            newPrice: newPrice,
            newMcap: msg.marketCapSol || 0,
            newMcapUsd: msg.marketCapSol * (msg.solPrice || 200), // Estimate USD
            trader: msg.traderPublicKey || 'unknown',
            signature: msg.signature || '',
            timestamp: Date.now(),
            vTokensInBondingCurve: msg.vTokensInBondingCurve,
            vSolInBondingCurve: msg.vSolInBondingCurve,
            bondingCurveKey: msg.bondingCurveKey
          };

          // INSTANTLY call the callback
          try {
            subscription.callback(tradeData);
          } catch (callbackError) {
            logError(`📡 Trade callback error for ${msg.mint}: ${callbackError.message}`);
          }
        }
      }

      // Handle migration/graduation events
      if (msg.txType === 'complete' || msg.txType === 'migration') {
        const subscription = this.subscribedTokens.get(msg.mint);
        if (subscription && subscription.callback) {
          subscription.callback({
            type: 'graduation',
            mint: msg.mint,
            timestamp: Date.now(),
            signature: msg.signature
          });
        }
      }

    } catch (error) {
      // Silently ignore parse errors to avoid log spam
    }
  }

  /**
   * Subscribe to trades for a specific token
   * @param {string} mintAddress - Token mint address
   * @param {Function} callback - Called on every trade
   * @param {string} tokenName - For logging
   */
  subscribeToToken(mintAddress, callback, tokenName = 'Unknown') {
    if (!mintAddress || !callback) {
      logWarning('📡 Cannot subscribe: missing mintAddress or callback');
      return false;
    }

    // Store the subscription
    this.subscribedTokens.set(mintAddress, {
      callback,
      tokenName,
      subscribedAt: Date.now()
    });

    // Send subscription if connected
    if (this.ws && this.isConnected) {
      try {
        this.ws.send(JSON.stringify({
          method: 'subscribeTokenTrade',
          keys: [mintAddress]
        }));
        logSuccess(`📡 Subscribed to trades for ${tokenName} (${mintAddress.substring(0, 8)}...)`);
      } catch (error) {
        logError(`📡 Failed to subscribe to ${tokenName}: ${error.message}`);
        return false;
      }
    } else {
      logInfo(`📡 Queued subscription for ${tokenName} (will subscribe on connect)`);
    }

    return true;
  }

  /**
   * Unsubscribe from a token's trades
   * @param {string} mintAddress - Token mint address
   */
  unsubscribeFromToken(mintAddress) {
    const subscription = this.subscribedTokens.get(mintAddress);
    const tokenName = subscription?.tokenName || mintAddress.substring(0, 8);

    this.subscribedTokens.delete(mintAddress);

    if (this.ws && this.isConnected) {
      try {
        this.ws.send(JSON.stringify({
          method: 'unsubscribeTokenTrade',
          keys: [mintAddress]
        }));
        logInfo(`📡 Unsubscribed from ${tokenName}`);
      } catch (error) {
        logWarning(`📡 Failed to unsubscribe from ${tokenName}: ${error.message}`);
      }
    }
  }

  /**
   * Resubscribe to all tokens (after reconnect)
   */
  resubscribeAll() {
    if (this.subscribedTokens.size === 0) return;

    const mints = Array.from(this.subscribedTokens.keys());
    logInfo(`📡 Resubscribing to ${mints.length} token(s)...`);

    if (this.ws && this.isConnected) {
      try {
        this.ws.send(JSON.stringify({
          method: 'subscribeTokenTrade',
          keys: mints
        }));

        for (const [mint, sub] of this.subscribedTokens) {
          logInfo(`   ✓ ${sub.tokenName}`);
        }
      } catch (error) {
        logError(`📡 Failed to resubscribe: ${error.message}`);
      }
    }
  }

  /**
   * Schedule a reconnection attempt
   */
  scheduleReconnect() {
    if (this.intentionalClose || this.reconnectAttempts >= this.maxReconnectAttempts) {
      if (this.reconnectAttempts >= this.maxReconnectAttempts) {
        logError(`📡 Max reconnect attempts (${this.maxReconnectAttempts}) reached`);
      }
      return;
    }

    // Clear any existing timer
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }

    // Exponential backoff: 1s, 2s, 4s, 8s... up to 30s
    const delay = Math.min(1000 * Math.pow(2, this.reconnectAttempts), 30000);
    this.reconnectAttempts++;
    this.stats.reconnects++;

    logInfo(`📡 Reconnecting in ${delay / 1000}s (attempt ${this.reconnectAttempts})...`);

    this.reconnectTimer = setTimeout(() => {
      this.connect();
    }, delay);
  }

  /**
   * Start health check ping
   */
  startHealthCheck() {
    this.stopHealthCheck();

    // Check every 30 seconds for zombie connections
    this.pingInterval = setInterval(() => {
      const timeSinceMessage = Date.now() - this.lastMessageTime;

      // If no message in 60 seconds and we have subscriptions, reconnect
      if (timeSinceMessage > 60000 && this.subscribedTokens.size > 0) {
        logWarning('📡 Trade stream appears dead (no messages in 60s). Reconnecting...');
        this.forceReconnect();
      }
    }, 30000);
  }

  /**
   * Stop health check
   */
  stopHealthCheck() {
    if (this.pingInterval) {
      clearInterval(this.pingInterval);
      this.pingInterval = null;
    }
  }

  /**
   * Force a reconnection
   */
  forceReconnect() {
    if (this.ws) {
      try {
        this.ws.terminate();
      } catch (error) {
        // Ignore
      }
    }
    this.isConnected = false;
    this.scheduleReconnect();
  }

  /**
   * Disconnect and cleanup
   */
  disconnect() {
    this.intentionalClose = true;
    this.stopHealthCheck();

    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.ws) {
      try {
        this.ws.close(1000, 'Intentional disconnect');
      } catch (error) {
        // Ignore
      }
    }

    this.isConnected = false;
    logInfo('📡 Trade stream disconnected');
  }

  /**
   * Get connection status
   */
  getStatus() {
    return {
      isConnected: this.isConnected,
      subscribedTokens: this.subscribedTokens.size,
      reconnectAttempts: this.reconnectAttempts,
      stats: this.stats,
      subscriptions: Array.from(this.subscribedTokens.entries()).map(([mint, sub]) => ({
        mint: mint.substring(0, 8) + '...',
        tokenName: sub.tokenName,
        subscribedAt: sub.subscribedAt
      }))
    };
  }

  /**
   * Get subscribed token count
   */
  getSubscribedCount() {
    return this.subscribedTokens.size;
  }

  /**
   * Check if subscribed to a token
   */
  isSubscribed(mintAddress) {
    return this.subscribedTokens.has(mintAddress);
  }
}

// Export singleton
export const tradeStreamSocket = new TradeStreamSocket();
export default tradeStreamSocket;
