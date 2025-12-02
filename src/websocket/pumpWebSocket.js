// pumpWebSocket.js - WebSocket connection for pump.fun token data
// Adapted from pumpportalWs.js to match the import in index.js

import WebSocket from 'ws';
import config from '../config.js';
import tokenTracker from '../analysis/tokenTracker.js';
import metaTrendTracker from '../analysis/metaTrendTracker.js';
import patternBuffer from '../analysis/patternBuffer.js';
import { detectImmediateSignals } from '../analysis/immediateSignals.js';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';

// Mode system imports
import { modeManager } from '../modes/modeManager.js';
import { scanningMode } from '../modes/scanningMode.js';
import { warMode } from '../modes/warMode.js';

// Backup poller for when WebSocket is down
import pumpfunPoller from '../api/pumpfunPoller.js';

// WebSocket connection
let ws = null;

// Connection state management
const connectionState = {
  isConnected: false,
  isReconnecting: false,
  reconnectAttempts: 0,
  lastMessageTimestamp: Date.now(),
  intentionalClose: false,
  backupPollerActive: false
};

// Reconnection timer
let reconnectTimer = null;
let healthCheckTimer = null;
let backupPollerTimer = null;

// Delay before starting backup poller (avoid starting during brief disconnects)
const BACKUP_POLLER_DELAY = 5000; // 5 seconds

// Exponential backoff parameters
const BACKOFF_BASE = 1000; // 1 second
const BACKOFF_MAX = 60000; // 60 seconds
const HEALTH_CHECK_INTERVAL = 90000; // 90 seconds

/**
 * Calculate backoff delay using exponential strategy
 */
function calculateBackoffDelay() {
  return Math.min(
    BACKOFF_BASE * Math.pow(2, connectionState.reconnectAttempts),
    BACKOFF_MAX
  );
}

/**
 * Subscribe to data streams after connection
 */
function subscribeToStreams() {
  try {
    // Subscribe to token launches
    const subscribeNewTokens = {
      method: 'subscribeNewToken'
    };
    ws.send(JSON.stringify(subscribeNewTokens));
    
    logInfo('📡 Subscribed to token launch stream');
  } catch (error) {
    logError('Failed to subscribe to token stream:', error.message);
  }
}

/**
 * Monitor connection health
 */
function startHealthMonitor() {
  if (healthCheckTimer) {
    clearInterval(healthCheckTimer);
  }
  
  healthCheckTimer = setInterval(() => {
    if (connectionState.isConnected) {
      const timeSinceLastMessage = Date.now() - connectionState.lastMessageTimestamp;
      
      if (timeSinceLastMessage > HEALTH_CHECK_INTERVAL) {
        logWarning(`🧟‍♂️ WebSocket zombie connection detected. Forcing reconnection...`);
        
        if (ws) {
          try {
            ws.terminate();
          } catch (error) {
            attemptReconnection();
          }
        }
      }
    }
  }, HEALTH_CHECK_INTERVAL / 3);
}

/**
 * Start backup poller after a delay (called when WebSocket disconnects)
 */
function scheduleBackupPoller() {
  // Don't start if intentionally closed or already active
  if (connectionState.intentionalClose || connectionState.backupPollerActive) {
    return;
  }

  // Clear any existing timer
  if (backupPollerTimer) {
    clearTimeout(backupPollerTimer);
  }

  // Schedule backup poller to start after delay
  backupPollerTimer = setTimeout(() => {
    if (!connectionState.isConnected && !connectionState.intentionalClose) {
      logWarning('📡 Starting backup REST API poller (WebSocket down)');
      pumpfunPoller.startPolling();
      connectionState.backupPollerActive = true;
    }
  }, BACKUP_POLLER_DELAY);
}

/**
 * Stop backup poller (called when WebSocket reconnects)
 */
function stopBackupPoller() {
  // Clear scheduled start
  if (backupPollerTimer) {
    clearTimeout(backupPollerTimer);
    backupPollerTimer = null;
  }

  // Stop if running
  if (connectionState.backupPollerActive) {
    logSuccess('✅ Stopping backup poller (WebSocket reconnected)');
    pumpfunPoller.stopPolling();
    connectionState.backupPollerActive = false;
  }
}

/**
 * Attempt to reconnect with exponential backoff
 */
function attemptReconnection() {
  if (connectionState.intentionalClose || connectionState.isReconnecting) {
    return;
  }
  
  connectionState.isReconnecting = true;
  const delay = calculateBackoffDelay();
  
  logWarning(`🔄 WebSocket reconnecting in ${delay/1000}s... (attempt ${connectionState.reconnectAttempts + 1})`);
  
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
  }
  
  reconnectTimer = setTimeout(() => {
    connectionState.reconnectAttempts++;
    connect();
  }, delay);
}

/**
 * Connect to the WebSocket
 */
async function connect() {
  try {
    // Clean up any existing connection
    if (ws) {
      try {
        ws.removeAllListeners();
        ws.terminate();
      } catch (err) {
        // Ignore errors during cleanup
      }
    }
    
    logInfo('🔌 Connecting to pump.fun WebSocket...');
    
    // Use the URL from config
    const wsUrl = config.websocket?.pumpportalUrl || 'wss://api.pump.fun/ws';
    ws = new WebSocket(wsUrl);
    
    ws.on('open', () => {
      connectionState.isConnected = true;
      connectionState.isReconnecting = false;
      connectionState.reconnectAttempts = 0;
      connectionState.lastMessageTimestamp = Date.now();

      logSuccess('✅ Connected to pump.fun WebSocket');

      // Stop backup poller if it was running
      stopBackupPoller();

      // Subscribe to data streams
      subscribeToStreams();

      // Start health monitoring
      startHealthMonitor();
    });
    
    ws.on('message', async (data) => {
      // Update last message timestamp
      connectionState.lastMessageTimestamp = Date.now();

      // Log raw message for debugging (suppress during War Mode to reduce noise)
      try {
        const msg = JSON.parse(data.toString());
        if (msg.mint && msg.name && !warMode.isActive()) {
          logInfo(`🔔 WebSocket received: ${msg.name}`);
        }
      } catch (e) {
        // Ignore parse errors in debug log
      }

      // Process the message
      await handleMessage(data);
    });

    ws.on('error', (error) => {
      logError(`❌ WebSocket error: ${error.message}`);
      
      if (!connectionState.isReconnecting) {
        attemptReconnection();
      }
    });
    
    ws.on('close', (code, reason) => {
      connectionState.isConnected = false;

      const reasonText = reason ? ` Reason: ${reason}` : '';
      const codeText = code ? ` (code: ${code})` : '';
      logWarning(`⚠️ WebSocket disconnected.${codeText}${reasonText}`);

      if (!connectionState.intentionalClose) {
        attemptReconnection();
        // Schedule backup poller in case reconnection takes too long
        scheduleBackupPoller();
      }
    });
    
    return true; // Connection initiated successfully
    
  } catch (error) {
    logError(`❌ Failed to connect to WebSocket: ${error.message}`);
    
    // Schedule a retry
    attemptReconnection();
    return false;
  }
}

/**
 * Process incoming WebSocket messages
 */
async function handleMessage(data) {
  try {
    const event = JSON.parse(data.toString());

    // Ignore subscription confirmation messages
    if (event.message) {
      return;
    }

    // Process token creation events
    if (event.mint && event.name && event.txType === 'create') {
      logInfo(`📊 New token: "${event.name}" (${event.symbol}) | MC: ${event.marketCapSol?.toFixed(2)} SOL`);

      // Create standardized token data object
      const tokenData = {
        mint_address: event.mint,
        mint: event.mint, // Keep both for compatibility
        name: event.name,
        symbol: event.symbol,
        creator_address: event.traderPublicKey,
        market_cap_sol: event.marketCapSol,
        initial_buy: event.initialBuy,
        sol_amount: event.solAmount,
        bonding_curve: event.bondingCurveKey,
        uri: event.uri,
        timestamp: new Date(),
        description: '' // Will be populated if we fetch metadata
      };

      // === MODE-AWARE PROCESSING ===
      // If in War Mode, skip most processing - 100% focus on active position
      if (modeManager.isWarMode()) {
        // Still add to pattern buffer for historical tracking
        patternBuffer.addToken(tokenData);
        // Skip all other processing - we're focused on our trade
        return;
      }

      // === SCANNING MODE PROCESSING ===
      // CRITICAL: Add token to patternBuffer FIRST (before any filtering)
      // This ensures ALL tokens are available for pattern detection
      patternBuffer.addToken(tokenData);
      logSuccess(`✅ Added to pattern buffer (${patternBuffer.getStats().totalBuffered} tokens buffered)`);

      // IMMEDIATE: Detect high-value signals right away (whales, volume, insiders)
      detectImmediateSignals(tokenData);

      // Check if token matches any existing meta trend (bonus signal, not required)
      const matchingTrend = metaTrendTracker.findMatchingTrend(tokenData.name, tokenData.description);

      if (matchingTrend) {
        logSuccess(`🎯 "${tokenData.name}" matches meta trend: ${matchingTrend.name} (${matchingTrend.status})`);

        // Record the match in the trend tracker
        metaTrendTracker.recordTokenMatch(matchingTrend.name, tokenData);

        // Add meta trend data to token
        tokenData.metaTrend = matchingTrend.name;
        tokenData.trendStatus = matchingTrend.status;
      }

      // NEW: Queue ALL tokens for on-chain analysis (not just trend matches)
      // This enables real-time opportunity detection based on actual market data
      tokenTracker.queueForViabilityCheck(tokenData, matchingTrend || { status: 'none' });
      logInfo(`🔍 Queued for on-chain analysis (${tokenTracker.getStats().viabilityQueue} in queue)`);

      // === ADD TO SCANNING MODE ===
      // Route token through scanning mode for aggressive filtering (max 15 tokens)
      scanningMode.addToken(event.mint, {
        ...tokenData,
        tokenName: tokenData.name,
        tokenSymbol: tokenData.symbol,
        holders: 1,
        holderCount: 1,
        marketCap: tokenData.market_cap_sol,
        priceUSD: 0, // Will be updated
        metaTrend: matchingTrend?.name || null
      });
    }
  } catch (error) {
    logError('Error handling WebSocket message:', error);
  }
}

/**
 * Disconnect from the WebSocket
 */
function disconnect() {
  // Mark as intentional close
  connectionState.intentionalClose = true;
  logInfo('🛑 Disconnecting from WebSocket (intentional)');

  // Stop backup poller
  stopBackupPoller();

  // Clear all timers
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (healthCheckTimer) {
    clearInterval(healthCheckTimer);
    healthCheckTimer = null;
  }

  // Close the connection if it exists
  if (ws) {
    try {
      ws.close(1000, 'Intentional shutdown');
    } catch (error) {
      // Ignore errors during shutdown
    }
  }
}

/**
 * Get connection status for monitoring
 */
function getStatus() {
  return {
    isConnected: connectionState.isConnected,
    isReconnecting: connectionState.isReconnecting,
    reconnectAttempts: connectionState.reconnectAttempts,
    backupPollerActive: connectionState.backupPollerActive,
    status: connectionState.intentionalClose ? 'SHUTDOWN' :
            connectionState.isConnected ? 'CONNECTED' :
            connectionState.backupPollerActive ? 'BACKUP_POLLING' :
            connectionState.isReconnecting ? 'RECONNECTING' : 'DISCONNECTED'
  };
}

// Export the WebSocket client interface expected by index.js
export const pumpWebSocket = {
  connect,
  disconnect,
  getStatus
};

export default pumpWebSocket;
