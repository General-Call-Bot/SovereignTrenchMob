import axios from 'axios';
import config from '../config.js';
import { logWarning, logError, logInfo } from './logger.js';
import { heliusLimiter, solscanLimiter } from './rateLimiter.js';
import { dataHealthMonitor } from '../analysis/dataHealthMonitor.js';

/**
 * Helius RPC Client for Solana blockchain queries
 */
export class HeliusClient {
  constructor() {
    this.rpcUrl = config.api.helius.rpcUrl;
    this.cache = new Map(); // Simple in-memory cache
  }
  
  /**
   * Make a JSON-RPC call to Helius
   */
  async rpcCall(method, params) {
    try {
      // Check rate limiting before making request
      await heliusLimiter.checkLimit('helius_rpc');
      
      const response = await axios.post(this.rpcUrl, {
        jsonrpc: '2.0',
        id: Date.now(),
        method,
        params
      }, {
        timeout: 10000 // 10 second timeout
      });
      
      if (response.data.error) {
        dataHealthMonitor.recordFailure('helius', response.data.error.message);
        throw new Error(response.data.error.message);
      }
      
      // Record successful API call
      dataHealthMonitor.recordSuccess('helius');
      
      return response.data.result;
    } catch (error) {
      dataHealthMonitor.recordFailure('helius', error.message);
      logError(`Helius RPC call failed (${method}):`, error.message);
      throw error;
    }
  }
  
  /**
   * Get token accounts for a mint address (holder count)
   * Note: This uses getTokenLargestAccounts which caps at 20 accounts
   * Use getFullHolderCount() for accurate counts beyond 20
   */
  async getTokenAccounts(mintAddress) {
    const cacheKey = `holders_${mintAddress}`;
    const cached = this.getCached(cacheKey, 60000); // Cache for 1 minute
    if (cached) return cached;

    try {
      // Use getProgramAccounts to find all token accounts for this mint
      const accounts = await this.rpcCall('getTokenLargestAccounts', [mintAddress]);

      const result = {
        holderCount: accounts.value?.length || 0,
        accounts: accounts.value || []
      };

      this.setCache(cacheKey, result);
      return result;

    } catch (error) {
      logWarning(`Failed to get token accounts for ${mintAddress.substring(0, 8)}`);
      return { holderCount: 0, accounts: [] };
    }
  }

  /**
   * Get TRUE holder count beyond the 20-account RPC limit
   * Uses getProgramAccounts to iterate all token accounts for the mint
   * More expensive than getTokenAccounts - use sparingly with caching
   */
  async getFullHolderCount(mintAddress) {
    const cacheKey = `full_holders_${mintAddress}`;
    const cached = this.getCached(cacheKey, 120000); // Cache for 2 minutes (expensive call)
    if (cached !== null) return cached;

    try {
      await heliusLimiter.checkLimit('helius_rpc');

      // Use getProgramAccounts with mint filter to get ALL token accounts
      const accounts = await this.rpcCall('getProgramAccounts', [
        'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', // SPL Token Program
        {
          filters: [
            { dataSize: 165 }, // Token account size
            {
              memcmp: {
                offset: 0, // Mint address is at byte offset 0
                bytes: mintAddress
              }
            }
          ],
          encoding: 'jsonParsed'
        }
      ]);

      // Count accounts with balance > 0 (active holders)
      const activeHolders = (accounts || []).filter(acc => {
        const amount = acc.account?.data?.parsed?.info?.tokenAmount?.uiAmount;
        return amount && amount > 0;
      });

      const count = activeHolders.length;
      this.setCache(cacheKey, count);

      dataHealthMonitor.recordSuccess('helius');
      return count;

    } catch (error) {
      dataHealthMonitor.recordFailure('helius', error.message);
      logWarning(`Failed to get full holder count for ${mintAddress.substring(0, 8)}: ${error.message}`);

      // Fall back to quick method (capped at 20)
      const fallback = await this.getTokenAccounts(mintAddress);
      return fallback.holderCount;
    }
  }

  /**
   * Get transaction signatures for a wallet address
   * Used for early buyer analysis and dev association detection
   */
  async getSignaturesForAddress(address, options = {}) {
    const limit = options.limit || 20;
    const cacheKey = `sigs_${address}_${limit}`;
    const cached = this.getCached(cacheKey, 60000); // Cache for 1 minute
    if (cached) return cached;

    try {
      await heliusLimiter.checkLimit('helius_rpc');

      const signatures = await this.rpcCall('getSignaturesForAddress', [
        address,
        { limit }
      ]);

      this.setCache(cacheKey, signatures || []);
      dataHealthMonitor.recordSuccess('helius');
      return signatures || [];

    } catch (error) {
      dataHealthMonitor.recordFailure('helius', error.message);
      logWarning(`Failed to get signatures for ${address.substring(0, 8)}: ${error.message}`);
      return [];
    }
  }

  /**
   * Get parsed transaction details
   * Used for analyzing wallet behavior (buys/sells)
   */
  async getParsedTransaction(signature) {
    const cacheKey = `parsed_sig_${signature}`;
    const cached = this.getCached(cacheKey, 300000); // Cache for 5 minutes
    if (cached) return cached;

    try {
      await heliusLimiter.checkLimit('helius_rpc');

      const tx = await this.rpcCall('getTransaction', [
        signature,
        { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }
      ]);

      if (tx) {
        this.setCache(cacheKey, tx);
        dataHealthMonitor.recordSuccess('helius');
      }
      return tx;

    } catch (error) {
      dataHealthMonitor.recordFailure('helius', error.message);
      return null;
    }
  }
  
  /**
   * Get recent transactions for a token
   */
  async getRecentTransactions(mintAddress, limit = 100) {
    const cacheKey = `transactions_${mintAddress}_${limit}`;
    const cached = this.getCached(cacheKey, 30000); // Cache for 30 seconds
    if (cached) return cached;

    try {
      // Get signatures for this address
      const signatures = await this.rpcCall('getSignaturesForAddress', [
        mintAddress,
        { limit }
      ]);

      this.setCache(cacheKey, signatures || []);
      return signatures || [];

    } catch (error) {
      logWarning(`Failed to get transactions for ${mintAddress.substring(0, 8)}`);
      return [];
    }
  }

  /**
   * Get parsed transactions using Helius Enhanced API
   * Returns detailed transaction data including token transfers
   */
  async getParsedTransactions(mintAddress, limit = 50) {
    const cacheKey = `parsed_tx_${mintAddress}_${limit}`;
    const cached = this.getCached(cacheKey, 30000); // Cache for 30 seconds
    if (cached) return cached;

    try {
      await heliusLimiter.checkLimit('helius_enhanced');

      // Use Helius Enhanced Transactions API
      const apiKey = config.api.helius.apiKey;
      const apiUrl = `https://api.helius.xyz/v0/addresses/${mintAddress}/transactions?api-key=${apiKey}`;

      const response = await axios.get(apiUrl, {
        params: {
          limit,
          type: 'SWAP' // Focus on swap transactions (buys/sells)
        },
        timeout: 10000
      });

      const transactions = response.data || [];

      // Record success under 'helius' since dataHealthMonitor only tracks helius/solscan
      dataHealthMonitor.recordSuccess('helius');
      this.setCache(cacheKey, transactions);

      return transactions;

    } catch (error) {
      // Record failure under 'helius' since dataHealthMonitor only tracks helius/solscan
      dataHealthMonitor.recordFailure('helius', error.message);
      logWarning(`Failed to get parsed transactions for ${mintAddress.substring(0, 8)}: ${error.message}`);
      return [];
    }
  }
  
  /**
   * Simple cache management
   */
  getCached(key, maxAge) {
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.timestamp < maxAge) {
      dataHealthMonitor.recordCacheHit();
      return cached.data;
    }
    return null;
  }
  
  setCache(key, data) {
    this.cache.set(key, { data, timestamp: Date.now() });
    
    // Clean up old cache entries (keep only last 1000)
    if (this.cache.size > 1000) {
      const oldestKey = Array.from(this.cache.keys())[0];
      this.cache.delete(oldestKey);
    }
  }
}

/**
 * Solscan API Client for token analytics
 */
export class SolscanClient {
  constructor() {
    this.apiUrl = config.api.solscan.apiUrl;
    this.apiKey = config.api.solscan.apiKey;
    this.cache = new Map();
  }
  
  /**
   * Get token market data from Solscan
   */
  async getTokenMarketData(mintAddress) {
    const cacheKey = `market_${mintAddress}`;
    const cached = this.getCached(cacheKey, 30000); // Cache for 30 seconds
    if (cached) return cached;
    
    try {
      // Check rate limiting before making request
      await solscanLimiter.checkLimit('solscan_market');
      
      const response = await axios.get(`${this.apiUrl}/token/meta`, {
        params: { address: mintAddress },
        headers: { 'token': this.apiKey },
        timeout: 10000
      });
      
      const data = response.data?.data || {};
      this.setCache(cacheKey, data);
      
      // Record successful API call
      dataHealthMonitor.recordSuccess('solscan');
      
      return data;
      
    } catch (error) {
      // Check if it's an authorization error
      const errorMsg = error.response?.data?.error_message || error.message;
      dataHealthMonitor.recordFailure('solscan', errorMsg);

      if (error.response?.status === 404) {
        // Token not found on Solscan yet (very new token)
        return null;
      }

      if (error.response?.status === 401 || errorMsg?.includes('Unauthorized')) {
        // API key doesn't have access to this endpoint - silently fail
        // Bonding curve data will provide the needed info
        return null;
      }

      // Only log non-auth errors
      logWarning(`Solscan market data failed for ${mintAddress.substring(0, 8)}: ${errorMsg}`);
      return null;
    }
  }
  
  /**
   * Get token transfer statistics
   */
  async getTokenTransfers(mintAddress) {
    const cacheKey = `transfers_${mintAddress}`;
    const cached = this.getCached(cacheKey, 30000); // Cache for 30 seconds
    if (cached) return cached;
    
    try {
      // Check rate limiting before making request
      await solscanLimiter.checkLimit('solscan_transfers');
      
      const response = await axios.get(`${this.apiUrl}/token/transfer`, {
        params: { 
          address: mintAddress,
          page: 1,
          page_size: 50
        },
        headers: { 'token': this.apiKey },
        timeout: 10000
      });
      
      const transfers = response.data?.data || [];
      this.setCache(cacheKey, transfers);
      
      // Record successful API call
      dataHealthMonitor.recordSuccess('solscan');
      
      return transfers;
      
    } catch (error) {
      dataHealthMonitor.recordFailure('solscan', error.message);
      logWarning(`Solscan transfers failed for ${mintAddress.substring(0, 8)}`);
      return [];
    }
  }
  
  getCached(key, maxAge) {
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.timestamp < maxAge) {
      dataHealthMonitor.recordCacheHit();
      return cached.data;
    }
    return null;
  }
  
  setCache(key, data) {
    this.cache.set(key, { data, timestamp: Date.now() });
    if (this.cache.size > 1000) {
      const oldestKey = Array.from(this.cache.keys())[0];
      this.cache.delete(oldestKey);
    }
  }
}

// Export singleton instances
export const heliusClient = new HeliusClient();
export const solscanClient = new SolscanClient();
