/**
 * API Response Cache - Reduces duplicate API calls across modules
 *
 * Problem: Multiple modules (tokenTracker, realTimePriceMonitor, tradingIntelligence)
 * all fetch the same bonding curve data independently, wasting API calls.
 *
 * Solution: Centralized cache with configurable TTL per data type.
 */

import { logInfo } from '../utils/logger.js';

class APICache {
  constructor() {
    this.cache = new Map();

    // Default TTLs for different data types (in milliseconds)
    this.ttlConfig = {
      bondingCurve: 5000,      // 5 seconds - bonding curve data changes frequently
      tokenAccounts: 10000,    // 10 seconds - holder data changes less frequently
      tokenMetadata: 60000,    // 1 minute - metadata rarely changes
      solPrice: 30000,         // 30 seconds - SOL price
      default: 10000           // 10 seconds default
    };

    // Stats tracking
    this.stats = {
      hits: 0,
      misses: 0,
      evictions: 0
    };

    // Cleanup interval - remove expired entries every 60 seconds
    this.cleanupInterval = setInterval(() => this.cleanup(), 60000);

    logInfo('🗄️ API Cache initialized');
  }

  /**
   * Get or fetch data with caching
   * @param {string} key - Unique cache key (e.g., 'bondingCurve:MINT_ADDRESS')
   * @param {Function} fetchFn - Async function to call if cache miss
   * @param {string} [dataType='default'] - Type of data for TTL selection
   * @param {number} [customTTL] - Override TTL in milliseconds
   * @returns {Promise<*>} Cached or fetched data
   */
  async fetch(key, fetchFn, dataType = 'default', customTTL = null) {
    const now = Date.now();
    const cached = this.cache.get(key);

    // Get appropriate TTL
    const ttl = customTTL || this.ttlConfig[dataType] || this.ttlConfig.default;

    // Return cached data if still valid
    if (cached && (now - cached.timestamp) < ttl) {
      this.stats.hits++;
      return cached.data;
    }

    // Cache miss - fetch fresh data
    this.stats.misses++;

    try {
      const data = await fetchFn();

      // Store in cache
      this.cache.set(key, {
        data,
        timestamp: now,
        dataType
      });

      return data;
    } catch (error) {
      // On error, return stale cached data if available
      if (cached) {
        return cached.data;
      }
      throw error;
    }
  }

  /**
   * Shorthand for bonding curve data caching
   * @param {string} mintAddress - Token mint address
   * @param {Function} fetchFn - Fetch function
   */
  async fetchBondingCurve(mintAddress, fetchFn) {
    return this.fetch(`bondingCurve:${mintAddress}`, fetchFn, 'bondingCurve');
  }

  /**
   * Shorthand for token accounts/holders caching
   * @param {string} mintAddress - Token mint address
   * @param {Function} fetchFn - Fetch function
   */
  async fetchTokenAccounts(mintAddress, fetchFn) {
    return this.fetch(`tokenAccounts:${mintAddress}`, fetchFn, 'tokenAccounts');
  }

  /**
   * Shorthand for SOL price caching
   * @param {Function} fetchFn - Fetch function
   */
  async fetchSolPrice(fetchFn) {
    return this.fetch('solPrice', fetchFn, 'solPrice');
  }

  /**
   * Invalidate a specific cache entry
   * @param {string} key - Cache key to invalidate
   */
  invalidate(key) {
    this.cache.delete(key);
  }

  /**
   * Invalidate all entries for a mint address
   * @param {string} mintAddress - Token mint address
   */
  invalidateMint(mintAddress) {
    for (const key of this.cache.keys()) {
      if (key.includes(mintAddress)) {
        this.cache.delete(key);
      }
    }
  }

  /**
   * Clear entire cache
   */
  clear() {
    this.cache.clear();
    logInfo('🗄️ API Cache cleared');
  }

  /**
   * Cleanup expired entries
   */
  cleanup() {
    const now = Date.now();
    let removed = 0;

    for (const [key, entry] of this.cache.entries()) {
      const ttl = this.ttlConfig[entry.dataType] || this.ttlConfig.default;

      // Remove entries older than 2x TTL (stale cleanup)
      if ((now - entry.timestamp) > ttl * 2) {
        this.cache.delete(key);
        removed++;
        this.stats.evictions++;
      }
    }

    if (removed > 0) {
      logInfo(`🧹 API Cache cleanup: removed ${removed} stale entries (size: ${this.cache.size})`);
    }
  }

  /**
   * Get cache statistics
   */
  getStats() {
    const total = this.stats.hits + this.stats.misses;
    const hitRate = total > 0 ? ((this.stats.hits / total) * 100).toFixed(1) : 0;

    return {
      ...this.stats,
      cacheSize: this.cache.size,
      hitRate: `${hitRate}%`
    };
  }

  /**
   * Configure TTL for a data type
   * @param {string} dataType - Data type name
   * @param {number} ttlMs - TTL in milliseconds
   */
  setTTL(dataType, ttlMs) {
    this.ttlConfig[dataType] = ttlMs;
  }

  /**
   * Shutdown cleanup
   */
  shutdown() {
    if (this.cleanupInterval) {
      clearInterval(this.cleanupInterval);
      this.cleanupInterval = null;
    }
    this.cache.clear();
    logInfo('🗄️ API Cache shutdown');
  }
}

// Export singleton instance
export const apiCache = new APICache();
export default apiCache;
