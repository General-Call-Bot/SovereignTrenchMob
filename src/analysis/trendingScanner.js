/**
 * Trending Token Scanner
 *
 * Scans external APIs (Dexscreener, GeckoTerminal) for pump.fun tokens
 * that are already running/trending. This allows catching opportunities
 * that were missed at launch.
 *
 * Key Features:
 * - Scans Dexscreener for trending Solana tokens
 * - Filters for pump.fun tokens only
 * - Deduplicates against tokens already tracked
 * - Sends trending tokens through the alert pipeline
 */

import axios from 'axios';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import alertAggregator from './alertAggregator.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';

class TrendingScanner {
  constructor() {
    // Scan interval (1 minute)
    this.scanInterval = 60000;
    this.scanTimer = null;
    this.isRunning = false;

    // Track seen tokens to avoid duplicates
    this.seenTokens = new Map(); // mintAddress -> timestamp
    this.seenTokensTTL = 30 * 60 * 1000; // 30 minutes

    // Filter criteria
    this.minMcapUSD = 10000;      // $10k minimum market cap
    this.maxMcapUSD = 500000;     // $500k maximum (still early)
    this.minPriceChange = 15;     // +15% in timeframe
    this.minVolumeUSD = 5000;     // $5k minimum volume

    // API endpoints
    this.dexscreenerUrl = 'https://api.dexscreener.com/latest/dex/search';

    // Stats
    this.stats = {
      scansCompleted: 0,
      tokensFound: 0,
      tokensProcessed: 0,
      lastScanTime: null,
      errors: 0
    };

    logInfo('📈 Trending Scanner initialized');
  }

  /**
   * Start the scanner
   */
  start() {
    if (this.isRunning) {
      logWarning('Trending scanner already running');
      return;
    }

    this.isRunning = true;
    logSuccess('📈 Trending Scanner STARTED (scanning every 60s)');

    // Run immediately, then on interval
    this.scan();
    this.scanTimer = setInterval(() => this.scan(), this.scanInterval);
  }

  /**
   * Stop the scanner
   */
  stop() {
    if (this.scanTimer) {
      clearInterval(this.scanTimer);
      this.scanTimer = null;
    }
    this.isRunning = false;
    logInfo('📈 Trending Scanner STOPPED');
  }

  /**
   * Run a scan cycle
   */
  async scan() {
    try {
      // Clean up old seen tokens
      this.cleanupSeenTokens();

      // Scan Dexscreener for pump.fun tokens
      const trendingTokens = await this.scanDexscreener();

      this.stats.scansCompleted++;
      this.stats.lastScanTime = new Date().toISOString();

      if (trendingTokens.length > 0) {
        logSuccess(`📈 Found ${trendingTokens.length} trending pump.fun tokens`);

        for (const token of trendingTokens) {
          await this.processToken(token);
        }
      }
    } catch (error) {
      this.stats.errors++;
      logError('Trending scan error:', error.message);
    }
  }

  /**
   * Scan Dexscreener for trending pump.fun tokens
   */
  async scanDexscreener() {
    try {
      // Search for pump.fun tokens on Solana
      const response = await axios.get(this.dexscreenerUrl, {
        params: { q: 'pump.fun' },
        timeout: 10000
      });

      if (!response.data?.pairs) {
        return [];
      }

      // Filter and map results
      const trendingTokens = response.data.pairs
        .filter(pair => {
          // Must be on Solana
          if (pair.chainId !== 'solana') return false;

          // Must be from pump.fun (check dex or pair address patterns)
          const isPumpFun = pair.dexId === 'pump' ||
            pair.url?.includes('pump.fun') ||
            pair.pairAddress?.includes('pump');

          if (!isPumpFun) return false;

          // Check market cap
          const mcap = pair.fdv || pair.marketCap || 0;
          if (mcap < this.minMcapUSD || mcap > this.maxMcapUSD) return false;

          // Check price change
          const priceChange = pair.priceChange?.h1 || pair.priceChange?.h24 || 0;
          if (priceChange < this.minPriceChange) return false;

          // Check volume
          const volume = pair.volume?.h24 || 0;
          if (volume < this.minVolumeUSD) return false;

          // Skip if already seen recently
          if (this.seenTokens.has(pair.baseToken?.address)) return false;

          return true;
        })
        .map(pair => ({
          mintAddress: pair.baseToken?.address,
          tokenName: pair.baseToken?.name || 'Unknown',
          tokenSymbol: pair.baseToken?.symbol || '???',
          priceUSD: parseFloat(pair.priceUsd) || 0,
          marketCapUSD: pair.fdv || pair.marketCap || 0,
          volumeUSD: pair.volume?.h24 || 0,
          priceChange1h: pair.priceChange?.h1 || 0,
          priceChange24h: pair.priceChange?.h24 || 0,
          liquidity: pair.liquidity?.usd || 0,
          pairAddress: pair.pairAddress,
          url: pair.url,
          source: 'dexscreener'
        }));

      this.stats.tokensFound += trendingTokens.length;
      return trendingTokens;

    } catch (error) {
      if (error.code === 'ECONNABORTED') {
        logWarning('Dexscreener request timed out');
      } else {
        logError('Dexscreener scan error:', error.message);
      }
      return [];
    }
  }

  /**
   * Process a trending token
   */
  async processToken(token) {
    try {
      // Mark as seen
      this.seenTokens.set(token.mintAddress, Date.now());

      // Create an alert card for this trending token
      // This goes through the normal alert pipeline
      const alertCard = {
        mintAddress: token.mintAddress,
        tokenName: token.tokenName,
        tokenSymbol: token.tokenSymbol,
        priceUSD: token.priceUSD,
        marketCapUSD: token.marketCapUSD,
        source: 'TRENDING', // Special source indicator
        signals: [{
          type: 'trending_external',
          strength: Math.min(100, 50 + token.priceChange1h),
          timestamp: Date.now(),
          details: {
            priceChange1h: token.priceChange1h,
            priceChange24h: token.priceChange24h,
            volumeUSD: token.volumeUSD,
            liquidity: token.liquidity,
            source: token.source
          }
        }]
      };

      // Add to alert aggregator
      alertAggregator.addTrendingAlert(token.mintAddress, alertCard);

      // Broadcast to dashboard
      if (dashboardWebSocket) {
        dashboardWebSocket.broadcast('trending_token', {
          ...token,
          timestamp: Date.now()
        });
      }

      this.stats.tokensProcessed++;
      logSuccess(`📈 TRENDING: ${token.tokenName} (+${token.priceChange1h.toFixed(0)}% 1h) | MC: $${(token.marketCapUSD / 1000).toFixed(1)}k`);

    } catch (error) {
      logError(`Error processing trending token ${token.tokenName}:`, error.message);
    }
  }

  /**
   * Clean up old entries from seen tokens
   */
  cleanupSeenTokens() {
    const now = Date.now();
    for (const [mint, timestamp] of this.seenTokens) {
      if (now - timestamp > this.seenTokensTTL) {
        this.seenTokens.delete(mint);
      }
    }
  }

  /**
   * Get scanner stats
   */
  getStats() {
    return {
      ...this.stats,
      isRunning: this.isRunning,
      seenTokensCount: this.seenTokens.size
    };
  }

  /**
   * Update filter criteria
   */
  updateFilters(filters) {
    if (filters.minMcapUSD !== undefined) this.minMcapUSD = filters.minMcapUSD;
    if (filters.maxMcapUSD !== undefined) this.maxMcapUSD = filters.maxMcapUSD;
    if (filters.minPriceChange !== undefined) this.minPriceChange = filters.minPriceChange;
    if (filters.minVolumeUSD !== undefined) this.minVolumeUSD = filters.minVolumeUSD;

    logInfo(`📈 Trending Scanner filters updated: mcap $${this.minMcapUSD}-$${this.maxMcapUSD}, +${this.minPriceChange}% min`);
  }
}

// Export singleton
export const trendingScanner = new TrendingScanner();
export default trendingScanner;
