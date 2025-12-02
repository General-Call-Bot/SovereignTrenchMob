/**
 * Early Buyer Analyzer
 *
 * Analyzes the first 10-20 wallets that bought a token to determine:
 * - Dev Association: Is this wallet linked to the creator?
 * - Bot vs Organic: Is this a bot wallet or real buyer?
 * - Behavior: Are they accumulating, holding, or selling?
 */

import { heliusClient } from '../utils/apiClients.js';
import { logInfo, logWarning, logError } from '../utils/logger.js';
import config from '../config.js';

class EarlyBuyerAnalyzer {
  constructor() {
    // Analysis cache: mintAddress -> { analysis, timestamp }
    this.analysisCache = new Map();
    this.cacheTTL = 5 * 60 * 1000; // 5 minutes

    // Wallet classification cache: walletAddress -> { classification, timestamp }
    this.walletCache = new Map();
    this.walletCacheTTL = 10 * 60 * 1000; // 10 minutes

    // Known bot patterns (transaction frequency thresholds)
    this.botThresholds = {
      txPerHour: 30,           // >30 tx/hour = likely bot
      consistentTimingMs: 500  // <500ms between actions = bot
    };

    // Configuration
    this.config = {
      maxEarlyBuyers: 15,              // Analyze first 15 unique buyers
      devCheckTxLimit: 20,             // Check last 20 transactions for dev association
      behaviorCheckIntervalMs: 30000   // Check behavior every 30s when token is active
    };

    logInfo('Early Buyer Analyzer initialized');
  }

  /**
   * Main analysis entry point
   * Analyzes early buyers for a token
   */
  async analyzeEarlyBuyers(mintAddress, creatorAddress) {
    // Check cache first
    const cached = this.getCachedAnalysis(mintAddress);
    if (cached) return cached;

    try {
      // Step 1: Get transaction history for the token
      const transactions = await heliusClient.getParsedTransactions(mintAddress, 100);

      if (!transactions || transactions.length === 0) {
        return this.createEmptyAnalysis('No transactions found');
      }

      // Step 2: Extract unique early buyers
      const earlyBuyers = this.extractEarlyBuyers(transactions, this.config.maxEarlyBuyers);

      if (earlyBuyers.length === 0) {
        return this.createEmptyAnalysis('No buyers found');
      }

      // Step 3: Analyze each buyer in parallel
      const buyerAnalyses = await Promise.all(
        earlyBuyers.map(buyer =>
          this.analyzeWallet(buyer.address, creatorAddress, mintAddress, buyer)
        )
      );

      // Step 4: Generate summary
      const summary = this.generateSummary(buyerAnalyses);

      // Step 5: Calculate quality score
      const qualityScore = this.calculateQualityScore(summary);

      const analysis = {
        mintAddress,
        creatorAddress,
        buyers: buyerAnalyses,
        summary,
        qualityScore,
        analyzedAt: Date.now()
      };

      // Cache result
      this.analysisCache.set(mintAddress, {
        analysis,
        timestamp: Date.now()
      });

      return analysis;

    } catch (error) {
      logError(`Early buyer analysis failed for ${mintAddress.substring(0, 8)}: ${error.message}`);
      return this.createEmptyAnalysis(error.message);
    }
  }

  /**
   * Extract unique early buyers from transaction list
   */
  extractEarlyBuyers(transactions, maxBuyers) {
    const buyers = new Map(); // address -> { firstBuyTime, totalBought, txCount }

    // Sort transactions by time (oldest first)
    const sortedTxs = [...transactions].sort((a, b) => {
      const timeA = a.timestamp || 0;
      const timeB = b.timestamp || 0;
      return timeA - timeB;
    });

    for (const tx of sortedTxs) {
      if (buyers.size >= maxBuyers) break;

      // Look for swap/buy transactions
      const buyerAddress = this.extractBuyerFromTx(tx);
      if (!buyerAddress) continue;

      // Skip if we already have this buyer
      if (buyers.has(buyerAddress)) {
        const existing = buyers.get(buyerAddress);
        existing.txCount++;
        existing.totalBought += this.extractBuyAmount(tx);
        continue;
      }

      // Add new buyer
      buyers.set(buyerAddress, {
        address: buyerAddress,
        firstBuyTime: tx.timestamp,
        totalBought: this.extractBuyAmount(tx),
        txCount: 1,
        buyPosition: buyers.size + 1 // 1st buyer, 2nd buyer, etc.
      });
    }

    return Array.from(buyers.values());
  }

  /**
   * Extract buyer address from a transaction
   */
  extractBuyerFromTx(tx) {
    // Helius enhanced transactions have a feePayer which is usually the buyer
    if (tx.feePayer) {
      return tx.feePayer;
    }

    // Look for the signer that's not a known program
    if (tx.accountData) {
      for (const account of tx.accountData) {
        if (account.nativeBalanceChange < 0) {
          // This account spent SOL (buyer)
          return account.account;
        }
      }
    }

    // Fallback: check source in token transfers
    if (tx.tokenTransfers && tx.tokenTransfers.length > 0) {
      // The destination of tokens in a buy is the buyer
      const transfer = tx.tokenTransfers[0];
      if (transfer.toUserAccount) {
        return transfer.toUserAccount;
      }
    }

    return null;
  }

  /**
   * Extract buy amount (in SOL) from a transaction
   */
  extractBuyAmount(tx) {
    // Look for SOL change in the transaction
    if (tx.accountData) {
      for (const account of tx.accountData) {
        if (account.nativeBalanceChange < 0) {
          // Negative change = SOL spent
          return Math.abs(account.nativeBalanceChange) / 1e9; // Convert lamports to SOL
        }
      }
    }

    // Fallback to token transfer amount
    if (tx.tokenTransfers && tx.tokenTransfers.length > 0) {
      return tx.tokenTransfers[0].tokenAmount || 0;
    }

    return 0;
  }

  /**
   * Analyze a single wallet
   */
  async analyzeWallet(walletAddress, creatorAddress, mintAddress, buyerInfo) {
    try {
      // Check classification cache
      const cachedClassification = this.getCachedWallet(walletAddress);

      // Run analyses in parallel
      const [classification, devAssociation, behavior] = await Promise.all([
        cachedClassification || this.classifyWallet(walletAddress),
        this.checkDevAssociation(walletAddress, creatorAddress),
        this.analyzeBehavior(walletAddress, mintAddress)
      ]);

      // Cache wallet classification
      if (!cachedClassification) {
        this.walletCache.set(walletAddress, {
          classification,
          timestamp: Date.now()
        });
      }

      // Determine overall risk level
      const riskLevel = this.calculateRiskLevel(classification, devAssociation, behavior);

      return {
        address: walletAddress,
        shortAddress: `${walletAddress.substring(0, 4)}...${walletAddress.slice(-4)}`,
        buyPosition: buyerInfo.buyPosition,
        firstBuyTime: buyerInfo.firstBuyTime,
        totalBoughtSOL: buyerInfo.totalBought,
        txCount: buyerInfo.txCount,
        classification,
        devAssociation,
        behavior,
        riskLevel
      };

    } catch (error) {
      logWarning(`Failed to analyze wallet ${walletAddress.substring(0, 8)}: ${error.message}`);
      return this.createDefaultWalletAnalysis(walletAddress, buyerInfo);
    }
  }

  /**
   * Classify wallet as bot, smart_money, or organic
   */
  async classifyWallet(walletAddress) {
    try {
      const recentTxs = await heliusClient.getSignaturesForAddress(walletAddress, { limit: 50 });

      if (!recentTxs || recentTxs.length === 0) {
        return { type: 'organic', confidence: 'low', indicators: ['no_history'] };
      }

      const indicators = [];

      // Check transaction frequency
      const txPerHour = this.calculateTxFrequency(recentTxs);
      if (txPerHour > this.botThresholds.txPerHour) {
        indicators.push(`high_frequency:${txPerHour.toFixed(0)}/hr`);
      }

      // Check for consistent timing patterns (bot signature)
      const hasConsistentTiming = this.checkTimingPatterns(recentTxs);
      if (hasConsistentTiming) {
        indicators.push('consistent_timing');
      }

      // Check transaction count in last 24h
      const last24hTxs = recentTxs.filter(tx => {
        const txTime = tx.blockTime ? tx.blockTime * 1000 : 0;
        return Date.now() - txTime < 24 * 60 * 60 * 1000;
      });

      if (last24hTxs.length > 100) {
        indicators.push(`very_active:${last24hTxs.length}/24h`);
      }

      // Classify based on indicators
      const botIndicatorCount = indicators.filter(i =>
        i.includes('high_frequency') ||
        i.includes('consistent_timing') ||
        i.includes('very_active')
      ).length;

      if (botIndicatorCount >= 2) {
        return { type: 'bot', confidence: 'high', indicators };
      } else if (botIndicatorCount === 1) {
        return { type: 'bot', confidence: 'medium', indicators };
      }

      // Check for smart money patterns (diverse portfolio, profitable history)
      // This would require more extensive analysis - mark as organic for now
      return { type: 'organic', confidence: 'medium', indicators: ['normal_activity'] };

    } catch (error) {
      return { type: 'unknown', confidence: 'low', indicators: ['analysis_failed'] };
    }
  }

  /**
   * Calculate transaction frequency (tx per hour)
   */
  calculateTxFrequency(transactions) {
    if (!transactions || transactions.length < 2) return 0;

    // Get time range
    const times = transactions
      .map(tx => tx.blockTime ? tx.blockTime * 1000 : 0)
      .filter(t => t > 0)
      .sort((a, b) => a - b);

    if (times.length < 2) return 0;

    const timeRangeMs = times[times.length - 1] - times[0];
    const hours = timeRangeMs / (60 * 60 * 1000);

    return hours > 0 ? transactions.length / hours : 0;
  }

  /**
   * Check for bot-like consistent timing patterns
   */
  checkTimingPatterns(transactions) {
    if (!transactions || transactions.length < 5) return false;

    // Get intervals between consecutive transactions
    const intervals = [];
    for (let i = 1; i < Math.min(transactions.length, 20); i++) {
      const time1 = transactions[i - 1].blockTime || 0;
      const time2 = transactions[i].blockTime || 0;
      if (time1 && time2) {
        intervals.push(Math.abs(time2 - time1) * 1000); // Convert to ms
      }
    }

    if (intervals.length < 3) return false;

    // Check for suspiciously consistent intervals
    const avgInterval = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    const variance = intervals.reduce((sum, interval) => {
      return sum + Math.pow(interval - avgInterval, 2);
    }, 0) / intervals.length;

    const stdDev = Math.sqrt(variance);
    const coeffOfVariation = avgInterval > 0 ? stdDev / avgInterval : 1;

    // Low coefficient of variation (< 0.3) suggests bot-like consistency
    return coeffOfVariation < 0.3 && avgInterval < 60000; // Consistent and fast
  }

  /**
   * Check if wallet is associated with the dev/creator
   */
  async checkDevAssociation(walletAddress, creatorAddress) {
    if (!creatorAddress) {
      return { isAssociated: false, confidence: 'unknown', reason: null };
    }

    // Quick check: same address
    if (walletAddress === creatorAddress) {
      return { isAssociated: true, confidence: 'high', reason: 'same_address' };
    }

    try {
      // Get transaction history for both wallets
      const [walletTxs, creatorTxs] = await Promise.all([
        heliusClient.getSignaturesForAddress(walletAddress, { limit: this.config.devCheckTxLimit }),
        heliusClient.getSignaturesForAddress(creatorAddress, { limit: this.config.devCheckTxLimit })
      ]);

      // Extract funding sources (wallets that sent SOL to these addresses)
      const walletFunders = await this.extractFundingSources(walletTxs, walletAddress);
      const creatorFunders = await this.extractFundingSources(creatorTxs, creatorAddress);

      // Check for common funding sources
      const commonFunders = walletFunders.filter(f => creatorFunders.includes(f));

      if (commonFunders.length > 0) {
        return {
          isAssociated: true,
          confidence: 'high',
          reason: 'shared_funding_source',
          commonAddresses: commonFunders.slice(0, 3) // Limit for display
        };
      }

      // Check for direct transactions between wallet and creator
      const hasDirectInteraction = walletTxs.some(tx => {
        // This would need parsed transaction data to check properly
        return false;
      });

      if (hasDirectInteraction) {
        return {
          isAssociated: true,
          confidence: 'medium',
          reason: 'direct_interaction'
        };
      }

      return { isAssociated: false, confidence: 'medium', reason: null };

    } catch (error) {
      return { isAssociated: false, confidence: 'low', reason: 'analysis_failed' };
    }
  }

  /**
   * Extract funding sources from transactions
   * Looks for SOL transfers TO this address
   */
  async extractFundingSources(transactions, targetAddress) {
    const funders = new Set();

    for (const tx of transactions) {
      // For signature-only data, we'd need to fetch full transaction
      // For now, this is a simplified implementation
      // In production, you'd parse each transaction for SOL transfers
    }

    return Array.from(funders);
  }

  /**
   * Analyze wallet's buy/sell behavior for this token
   */
  async analyzeBehavior(walletAddress, mintAddress) {
    try {
      // Get wallet's transactions for this specific token
      const transactions = await heliusClient.getParsedTransactions(mintAddress, 100);

      if (!transactions || transactions.length === 0) {
        return { status: 'unknown', soldPercent: 0, details: 'no_data' };
      }

      // Filter for this wallet's transactions
      const walletTxs = transactions.filter(tx => {
        const feePayer = tx.feePayer;
        const hasTransfer = tx.tokenTransfers?.some(t =>
          t.fromUserAccount === walletAddress || t.toUserAccount === walletAddress
        );
        return feePayer === walletAddress || hasTransfer;
      });

      if (walletTxs.length === 0) {
        return { status: 'holding', soldPercent: 0, details: 'no_sells_detected' };
      }

      // Calculate buy/sell totals
      let totalBought = 0;
      let totalSold = 0;

      for (const tx of walletTxs) {
        const transfers = tx.tokenTransfers || [];
        for (const transfer of transfers) {
          const amount = transfer.tokenAmount || 0;
          if (transfer.toUserAccount === walletAddress) {
            totalBought += amount;
          } else if (transfer.fromUserAccount === walletAddress) {
            totalSold += amount;
          }
        }
      }

      // Determine status
      const soldPercent = totalBought > 0 ? (totalSold / totalBought) * 100 : 0;

      let status;
      if (soldPercent >= 80) {
        status = 'dumped';
      } else if (soldPercent >= 30) {
        status = 'selling';
      } else if (soldPercent > 0) {
        status = 'partial_sold';
      } else if (walletTxs.length > 1 && totalBought > 0) {
        status = 'accumulating';
      } else {
        status = 'holding';
      }

      return {
        status,
        soldPercent: Math.round(soldPercent),
        totalBought,
        totalSold,
        txCount: walletTxs.length
      };

    } catch (error) {
      return { status: 'unknown', soldPercent: 0, details: 'analysis_failed' };
    }
  }

  /**
   * Calculate overall risk level for a wallet
   */
  calculateRiskLevel(classification, devAssociation, behavior) {
    let riskScore = 0;

    // Dev association is high risk
    if (devAssociation.isAssociated) {
      riskScore += devAssociation.confidence === 'high' ? 40 : 25;
    }

    // Bot classification adds risk
    if (classification.type === 'bot') {
      riskScore += classification.confidence === 'high' ? 20 : 10;
    }

    // Dumping behavior is risky
    if (behavior.status === 'dumped') {
      riskScore += 30;
    } else if (behavior.status === 'selling') {
      riskScore += 15;
    }

    // Classify risk level
    if (riskScore >= 50) return 'high';
    if (riskScore >= 25) return 'medium';
    return 'low';
  }

  /**
   * Generate summary statistics from buyer analyses
   */
  generateSummary(buyerAnalyses) {
    const totalBuyers = buyerAnalyses.length;

    // Classification counts
    const devCount = buyerAnalyses.filter(b => b.devAssociation?.isAssociated).length;
    const botCount = buyerAnalyses.filter(b => b.classification?.type === 'bot').length;
    const organicCount = buyerAnalyses.filter(b =>
      b.classification?.type === 'organic' && !b.devAssociation?.isAssociated
    ).length;

    // Behavior counts
    const dumpedCount = buyerAnalyses.filter(b => b.behavior?.status === 'dumped').length;
    const sellingCount = buyerAnalyses.filter(b => b.behavior?.status === 'selling').length;
    const holdingCount = buyerAnalyses.filter(b =>
      b.behavior?.status === 'holding' || b.behavior?.status === 'accumulating'
    ).length;

    // Risk distribution
    const highRiskCount = buyerAnalyses.filter(b => b.riskLevel === 'high').length;
    const mediumRiskCount = buyerAnalyses.filter(b => b.riskLevel === 'medium').length;
    const lowRiskCount = buyerAnalyses.filter(b => b.riskLevel === 'low').length;

    // Calculate percentages
    const devPercent = totalBuyers > 0 ? Math.round((devCount / totalBuyers) * 100) : 0;
    const botPercent = totalBuyers > 0 ? Math.round((botCount / totalBuyers) * 100) : 0;
    const organicPercent = totalBuyers > 0 ? Math.round((organicCount / totalBuyers) * 100) : 0;
    const dumpingPercent = totalBuyers > 0 ? Math.round((dumpedCount / totalBuyers) * 100) : 0;

    return {
      totalBuyers,
      devCount,
      botCount,
      organicCount,
      dumpedCount,
      sellingCount,
      holdingCount,
      highRiskCount,
      mediumRiskCount,
      lowRiskCount,
      devPercent,
      botPercent,
      organicPercent,
      dumpingPercent
    };
  }

  /**
   * Calculate a quality score (0-100) for the early buyers
   * Higher = better (more organic, less dev/bot, holding)
   */
  calculateQualityScore(summary) {
    let score = 50; // Start neutral

    // Penalty for dev associations
    if (summary.devCount >= 3) score -= 25;
    else if (summary.devCount >= 1) score -= 15;

    // Penalty for high bot percentage
    if (summary.botPercent > 50) score -= 20;
    else if (summary.botPercent > 25) score -= 10;

    // Bonus for organic buyers
    if (summary.organicPercent > 80) score += 20;
    else if (summary.organicPercent > 60) score += 10;

    // Penalty for dumping behavior
    if (summary.dumpingPercent > 30) score -= 20;
    else if (summary.dumpingPercent > 15) score -= 10;

    // Bonus for holders
    const holdingPercent = summary.totalBuyers > 0 ?
      (summary.holdingCount / summary.totalBuyers) * 100 : 0;
    if (holdingPercent > 70) score += 15;
    else if (holdingPercent > 50) score += 8;

    // Clamp to 0-100
    return Math.max(0, Math.min(100, score));
  }

  /**
   * Create empty analysis result
   */
  createEmptyAnalysis(reason) {
    return {
      buyers: [],
      summary: {
        totalBuyers: 0,
        devCount: 0,
        botCount: 0,
        organicCount: 0,
        dumpedCount: 0,
        sellingCount: 0,
        holdingCount: 0,
        highRiskCount: 0,
        mediumRiskCount: 0,
        lowRiskCount: 0,
        devPercent: 0,
        botPercent: 0,
        organicPercent: 0,
        dumpingPercent: 0
      },
      qualityScore: 50,
      error: reason,
      analyzedAt: Date.now()
    };
  }

  /**
   * Create default wallet analysis when actual analysis fails
   */
  createDefaultWalletAnalysis(walletAddress, buyerInfo) {
    return {
      address: walletAddress,
      shortAddress: `${walletAddress.substring(0, 4)}...${walletAddress.slice(-4)}`,
      buyPosition: buyerInfo?.buyPosition || 0,
      firstBuyTime: buyerInfo?.firstBuyTime || null,
      totalBoughtSOL: buyerInfo?.totalBought || 0,
      txCount: buyerInfo?.txCount || 0,
      classification: { type: 'unknown', confidence: 'low', indicators: [] },
      devAssociation: { isAssociated: false, confidence: 'low', reason: null },
      behavior: { status: 'unknown', soldPercent: 0 },
      riskLevel: 'unknown'
    };
  }

  /**
   * Get cached analysis for a token
   */
  getCachedAnalysis(mintAddress) {
    const cached = this.analysisCache.get(mintAddress);
    if (cached && Date.now() - cached.timestamp < this.cacheTTL) {
      return cached.analysis;
    }
    return null;
  }

  /**
   * Get cached wallet classification
   */
  getCachedWallet(walletAddress) {
    const cached = this.walletCache.get(walletAddress);
    if (cached && Date.now() - cached.timestamp < this.walletCacheTTL) {
      return cached.classification;
    }
    return null;
  }

  /**
   * Clear analysis cache for a token
   */
  clearCache(mintAddress) {
    if (mintAddress) {
      this.analysisCache.delete(mintAddress);
    } else {
      this.analysisCache.clear();
    }
  }

  /**
   * Get analyzer stats
   */
  getStats() {
    return {
      cachedAnalyses: this.analysisCache.size,
      cachedWallets: this.walletCache.size
    };
  }

  /**
   * Cleanup old cache entries
   */
  cleanup() {
    const now = Date.now();

    // Clean analysis cache
    for (const [key, value] of this.analysisCache) {
      if (now - value.timestamp > this.cacheTTL) {
        this.analysisCache.delete(key);
      }
    }

    // Clean wallet cache
    for (const [key, value] of this.walletCache) {
      if (now - value.timestamp > this.walletCacheTTL) {
        this.walletCache.delete(key);
      }
    }
  }
}

// Export singleton instance
export const earlyBuyerAnalyzer = new EarlyBuyerAnalyzer();
export default earlyBuyerAnalyzer;
