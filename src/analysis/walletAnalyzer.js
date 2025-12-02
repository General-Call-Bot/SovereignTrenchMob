import { heliusClient } from '../utils/apiClients.js';
import { logInfo, logWarning, logSuccess } from '../utils/logger.js';

/**
 * Wallet Intelligence - Analyze buyer behavior and capital flow
 */
export class WalletAnalyzer {
  constructor() {
    this.walletCache = new Map(); // Cache wallet behavior data
    this.knownBots = new Set(); // Known bot wallet addresses
    this.smartMoneyWallets = new Set(); // Wallets with strong track records
  }

  /**
   * Get first N buyers of a token
   */
  async getFirstBuyers(mintAddress, count = 15) {
    try {
      // Fetch parsed transactions using Helius Enhanced API
      const transactions = await heliusClient.getParsedTransactions(mintAddress, 100);

      // Parse transactions to identify buyers
      const buyers = [];
      const seenWallets = new Set();

      for (const tx of transactions) {
        // Extract buyer wallet from parsed transaction
        const buyerData = this.extractBuyerFromTransaction(tx, mintAddress);

        if (buyerData && !seenWallets.has(buyerData.wallet)) {
          buyers.push({
            wallet: buyerData.wallet,
            timestamp: tx.timestamp * 1000,
            signature: tx.signature,
            tokenAmount: buyerData.tokenAmount,
            solAmount: buyerData.solAmount
          });
          seenWallets.add(buyerData.wallet);

          if (buyers.length >= count) break;
        }
      }

      if (buyers.length > 0) {
        logSuccess(`Found ${buyers.length} unique buyers for ${mintAddress.substring(0, 8)}`);
      }

      return buyers;

    } catch (error) {
      logWarning(`Failed to get first buyers for ${mintAddress.substring(0, 8)}: ${error.message}`);
      return [];
    }
  }

  /**
   * Extract buyer wallet from Helius parsed transaction data
   * For a token buy on Pump.fun:
   * - The buyer RECEIVES the token
   * - The buyer SENDS SOL
   */
  extractBuyerFromTransaction(tx, targetMint) {
    try {
      if (!tx || !tx.tokenTransfers) {
        return null;
      }

      // Look through token transfers to find who received the target token
      for (const transfer of tx.tokenTransfers) {
        // Check if this transfer is for our target token
        if (transfer.mint === targetMint) {
          // The person who received the token is the buyer
          if (transfer.toUserAccount && transfer.tokenAmount > 0) {
            // Also try to find how much SOL they spent
            let solAmount = 0;

            // Check native transfers (SOL movements)
            if (tx.nativeTransfers) {
              for (const nativeTransfer of tx.nativeTransfers) {
                // If the buyer sent SOL, record it
                if (nativeTransfer.fromUserAccount === transfer.toUserAccount) {
                  solAmount += nativeTransfer.amount / 1e9; // Convert lamports to SOL
                }
              }
            }

            return {
              wallet: transfer.toUserAccount,
              tokenAmount: transfer.tokenAmount,
              solAmount: solAmount
            };
          }
        }
      }

      return null;

    } catch (error) {
      // Silently fail for individual transactions - just skip them
      return null;
    }
  }

  /**
   * Analyze a wallet's trading behavior
   */
  async analyzeWallet(walletAddress) {
    // Check cache first
    const cached = this.getCachedWalletData(walletAddress);
    if (cached) return cached;
    
    try {
      // Get wallet's transaction history
      const walletTxs = await heliusClient.rpcCall('getSignaturesForAddress', [
        walletAddress,
        { limit: 50 }
      ]);
      
      // Analyze patterns in the transaction history
      const analysis = {
        totalTransactions: walletTxs.length,
        recentActivity: walletTxs.filter(tx => 
          Date.now() - (tx.blockTime * 1000) < 86400000 // Last 24 hours
        ).length,
        
        // Behavioral flags
        isBot: this.detectBotBehavior(walletTxs),
        isSmartMoney: this.smartMoneyWallets.has(walletAddress),
        
        // Trade patterns
        avgHoldTime: this.calculateAverageHoldTime(walletTxs),
        successRate: this.calculateSuccessRate(walletAddress),
        
        analyzedAt: Date.now()
      };
      
      this.cacheWalletData(walletAddress, analysis);
      return analysis;
      
    } catch (error) {
      logWarning(`Failed to analyze wallet ${walletAddress.substring(0, 8)}`);
      return null;
    }
  }

  /**
   * Detect bot-like behavior patterns
   */
  detectBotBehavior(transactions) {
    if (transactions.length === 0) return false;
    
    // Bot indicators:
    // - Very high transaction frequency (many tx per hour)
    // - Perfectly regular timing between transactions
    // - Buys and sells within seconds/minutes (flash trading)
    
    const recentTxs = transactions.filter(tx => 
      Date.now() - (tx.blockTime * 1000) < 3600000 // Last hour
    );
    
    // If more than 50 transactions in last hour, likely a bot
    if (recentTxs.length > 50) {
      this.knownBots.add(transactions[0].signature); // Mark as known bot
      return true;
    }
    
    return false;
  }

  /**
   * Calculate average hold time for this wallet's positions
   */
  calculateAverageHoldTime(transactions) {
    // Simplified - real implementation would track buy/sell pairs
    // and calculate time between them
    
    // For now, return a reasonable default
    return 3600000; // 1 hour in milliseconds
  }

  /**
   * Calculate success rate (percentage of profitable trades)
   */
  calculateSuccessRate(walletAddress) {
    // This would require tracking historical positions and outcomes
    // For Phase Three, we'll implement basic tracking
    
    // Return null for now - will be populated as we track wallets over time
    return null;
  }

  /**
   * Analyze buyer composition for a token
   */
  async analyzeBuyerComposition(mintAddress) {
    logInfo(`🔍 Analyzing buyer composition for token...`);
    
    const firstBuyers = await this.getFirstBuyers(mintAddress, 15);
    
    if (firstBuyers.length === 0) {
      return {
        totalBuyers: 0,
        botCount: 0,
        smartMoneyCount: 0,
        retailCount: 0,
        botPercentage: 0,
        quality: 'unknown'
      };
    }
    
    // Analyze each buyer
    let botCount = 0;
    let smartMoneyCount = 0;
    let retailCount = 0;
    
    for (const buyer of firstBuyers) {
      const analysis = await this.analyzeWallet(buyer.wallet);
      
      if (!analysis) {
        retailCount++; // Assume retail if can't analyze
        continue;
      }
      
      if (analysis.isBot) {
        botCount++;
      } else if (analysis.isSmartMoney) {
        smartMoneyCount++;
      } else {
        retailCount++;
      }
    }
    
    const totalBuyers = firstBuyers.length;
    const botPercentage = (botCount / totalBuyers) * 100;
    
    // Determine quality based on composition
    let quality;
    if (botPercentage > 50) {
      quality = 'poor'; // Bot-dominated
    } else if (smartMoneyCount >= 3) {
      quality = 'excellent'; // Smart money interested
    } else if (retailCount > botCount) {
      quality = 'good'; // Mostly retail
    } else {
      quality = 'mixed';
    }
    
    const composition = {
      totalBuyers,
      botCount,
      smartMoneyCount,
      retailCount,
      botPercentage: botPercentage.toFixed(1),
      quality,
      firstBuyerTimestamp: firstBuyers[0]?.timestamp
    };
    
    logSuccess(`✅ Buyer analysis: ${quality.toUpperCase()} quality`);
    logInfo(`   ${botCount} bots | ${smartMoneyCount} smart money | ${retailCount} retail`);
    
    return composition;
  }

  /**
   * Cache management
   */
  getCachedWalletData(walletAddress) {
    const cached = this.walletCache.get(walletAddress);
    if (cached && Date.now() - cached.analyzedAt < 3600000) { // 1 hour cache
      return cached;
    }
    return null;
  }

  cacheWalletData(walletAddress, data) {
    this.walletCache.set(walletAddress, data);
    
    // Limit cache size
    if (this.walletCache.size > 1000) {
      const firstKey = Array.from(this.walletCache.keys())[0];
      this.walletCache.delete(firstKey);
    }
  }
}

// Export singleton
export const walletAnalyzer = new WalletAnalyzer();
export default walletAnalyzer;
