/**
 * Position Price Feed - Dedicated price tracking for position tokens
 *
 * Ensures positions always have price data even after alerts expire.
 * Maintains a separate price cache for position tokens that persists
 * regardless of alertAggregator TTL.
 */

import { logInfo, logWarning } from '../utils/logger.js';
import alertAggregator from '../analysis/alertAggregator.js';
import config from '../config.js';

class PositionPriceFeed {
  constructor() {
    // Price cache: mintAddress -> {price, priceSOL, timestamp, source}
    this.priceCache = new Map();

    // How long before price data is considered stale (30 seconds)
    this.stalePriceThreshold = 30000;

    // How long before price data is completely expired (5 minutes)
    this.expiredPriceThreshold = 300000;

    logInfo('PositionPriceFeed initialized');
  }

  /**
   * Start tracking a token when a position is opened
   * @param {string} mintAddress - Token mint address
   * @param {number} initialPrice - Initial price in USD
   * @param {number} initialPriceSOL - Initial price in SOL
   * @param {Object} metadata - Additional token info (name, symbol)
   */
  startTracking(mintAddress, initialPrice, initialPriceSOL, metadata = {}) {
    this.priceCache.set(mintAddress, {
      price: initialPrice,
      priceSOL: initialPriceSOL,
      timestamp: Date.now(),
      source: 'entry',
      tokenName: metadata.tokenName || 'Unknown',
      tokenSymbol: metadata.tokenSymbol || '???'
    });

    logInfo(`PositionPriceFeed: Started tracking ${metadata.tokenName || mintAddress.slice(0, 8)}`);
  }

  /**
   * Stop tracking when position is fully closed
   * @param {string} mintAddress - Token mint address
   */
  stopTracking(mintAddress) {
    const cached = this.priceCache.get(mintAddress);
    if (cached) {
      logInfo(`PositionPriceFeed: Stopped tracking ${cached.tokenName || mintAddress.slice(0, 8)}`);
      this.priceCache.delete(mintAddress);
    }
  }

  /**
   * Check if we're tracking a specific token
   * @param {string} mintAddress - Token mint address
   * @returns {boolean}
   */
  isTracking(mintAddress) {
    return this.priceCache.has(mintAddress);
  }

  /**
   * Get all tracked mint addresses
   * @returns {string[]}
   */
  getTrackedMints() {
    return Array.from(this.priceCache.keys());
  }

  /**
   * Update price from any source (WebSocket, API, alert, etc.)
   * @param {string} mintAddress - Token mint address
   * @param {number} price - New price in USD
   * @param {number} priceSOL - New price in SOL
   * @param {string} source - Price source identifier
   */
  updatePrice(mintAddress, price, priceSOL, source = 'external') {
    if (!this.priceCache.has(mintAddress)) return;

    const cached = this.priceCache.get(mintAddress);

    // Only update if we have valid price data
    if (price && price > 0) {
      cached.price = price;
      cached.priceSOL = priceSOL || cached.priceSOL;
      cached.timestamp = Date.now();
      cached.source = source;
    }
  }

  /**
   * Get best available price for a token
   * Uses multiple fallback strategies
   * @param {string} mintAddress - Token mint address
   * @returns {Object|null} Price data or null if not tracking
   */
  getPrice(mintAddress) {
    // If not tracking this token, return null
    if (!this.priceCache.has(mintAddress)) {
      return null;
    }

    const cached = this.priceCache.get(mintAddress);
    const now = Date.now();
    const age = now - cached.timestamp;

    // Get SOL price for USD→SOL conversion
    const solPriceUSD = config?.solPriceUSD || 200;

    // Strategy 1: Check alertAggregator first (freshest data)
    const alert = alertAggregator.getAlert(mintAddress);
    if (alert) {
      const alertPrice = alert.priceUSD || alert.currentPrice;
      if (alertPrice && alertPrice > 0) {
        // Calculate priceSOL from priceUSD if not provided
        const calculatedPriceSOL = alertPrice / solPriceUSD;

        // Update our cache with fresh alert data
        cached.price = alertPrice;
        cached.priceSOL = alert.priceSOL || calculatedPriceSOL;
        cached.timestamp = now;
        cached.source = 'alert';

        return {
          price: cached.price,
          priceSOL: cached.priceSOL,
          timestamp: cached.timestamp,
          source: 'alert',
          fresh: true
        };
      }
    }

    // Strategy 2: Search all alerts for this mint (alert might have different key)
    const allAlerts = alertAggregator.getAllAlerts();
    const matchingAlert = allAlerts.find(a => a.mintAddress === mintAddress);
    if (matchingAlert) {
      const matchPrice = matchingAlert.priceUSD || matchingAlert.currentPrice;
      if (matchPrice && matchPrice > 0) {
        // Calculate priceSOL from priceUSD if not provided
        const calculatedPriceSOL = matchPrice / solPriceUSD;

        cached.price = matchPrice;
        cached.priceSOL = matchingAlert.priceSOL || calculatedPriceSOL;
        cached.timestamp = now;
        cached.source = 'all_alerts';

        return {
          price: cached.price,
          priceSOL: cached.priceSOL,
          timestamp: cached.timestamp,
          source: 'all_alerts',
          fresh: true
        };
      }
    }

    // Strategy 3: Use cached price if not too stale
    if (age < this.stalePriceThreshold) {
      return {
        price: cached.price,
        priceSOL: cached.priceSOL,
        timestamp: cached.timestamp,
        source: cached.source,
        fresh: true
      };
    }

    // Strategy 4: Return stale cache (better than nothing)
    if (age < this.expiredPriceThreshold) {
      return {
        price: cached.price,
        priceSOL: cached.priceSOL,
        timestamp: cached.timestamp,
        source: cached.source,
        fresh: false,
        staleMs: age
      };
    }

    // Strategy 5: Return very old cache with warning flag
    return {
      price: cached.price,
      priceSOL: cached.priceSOL,
      timestamp: cached.timestamp,
      source: cached.source,
      fresh: false,
      expired: true,
      staleMs: age
    };
  }

  /**
   * Handle incoming WebSocket price update
   * Called when trade stream or other real-time sources provide data
   * @param {string} mintAddress - Token mint address
   * @param {number} price - New price in USD
   * @param {number} priceSOL - New price in SOL
   */
  onPriceUpdate(mintAddress, price, priceSOL) {
    if (this.priceCache.has(mintAddress)) {
      this.updatePrice(mintAddress, price, priceSOL, 'websocket');
    }
  }

  /**
   * Get stats about price feed status
   * @returns {Object}
   */
  getStats() {
    const now = Date.now();
    let fresh = 0;
    let stale = 0;
    let expired = 0;

    for (const [, data] of this.priceCache) {
      const age = now - data.timestamp;
      if (age < this.stalePriceThreshold) fresh++;
      else if (age < this.expiredPriceThreshold) stale++;
      else expired++;
    }

    return {
      tracked: this.priceCache.size,
      fresh,
      stale,
      expired
    };
  }

  /**
   * Cleanup expired entries (optional, positions should handle this)
   */
  cleanup() {
    const now = Date.now();
    let removed = 0;

    for (const [mint, data] of this.priceCache) {
      // Only cleanup entries older than 1 hour with no updates
      if (now - data.timestamp > 3600000) {
        this.priceCache.delete(mint);
        removed++;
      }
    }

    if (removed > 0) {
      logInfo(`PositionPriceFeed: Cleaned up ${removed} stale entries`);
    }
  }
}

// Singleton instance
export const positionPriceFeed = new PositionPriceFeed();
export default positionPriceFeed;
