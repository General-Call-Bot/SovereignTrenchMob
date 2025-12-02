import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { heliusClient } from '../utils/apiClients.js';

/**
 * Track capital rotation patterns between tokens in same meta
 */
export class CapitalFlowTracker {
  constructor() {
    this.recentSells = new Map(); // wallet -> array of recent sells
    this.rotationEvents = []; // Track detected rotations
  }

  /**
   * Record a sell event
   */
  recordSell(walletAddress, tokenMint, amount, timestamp) {
    if (!this.recentSells.has(walletAddress)) {
      this.recentSells.set(walletAddress, []);
    }
    
    this.recentSells.get(walletAddress).push({
      tokenMint,
      amount,
      timestamp
    });
    
    // Clean up old sells (older than 5 minutes)
    this.cleanupOldSells(walletAddress);
  }

  /**
   * Check if a buy might be a rotation from a recent sell
   */
  detectRotation(walletAddress, newTokenMint, newTokenMeta, buyTimestamp) {
    const recentSells = this.recentSells.get(walletAddress);
    
    if (!recentSells || recentSells.length === 0) {
      return null; // No recent sells, not a rotation
    }
    
    // Check for sells in last 5 minutes
    const recentSell = recentSells.find(sell => 
      buyTimestamp - sell.timestamp < 300000 // 5 minutes
    );
    
    if (recentSell) {
      // Detected rotation - wallet sold one token and bought another quickly
      const rotation = {
        wallet: walletAddress,
        fromToken: recentSell.tokenMint,
        toToken: newTokenMint,
        meta: newTokenMeta,
        timeBetween: buyTimestamp - recentSell.timestamp,
        detectedAt: Date.now()
      };
      
      this.rotationEvents.push(rotation);
      
      logSuccess(`💱 CAPITAL ROTATION detected`);
      logInfo(`   Wallet ${walletAddress.substring(0, 8)}... rotated into ${newTokenMeta} token`);
      logInfo(`   Time between sell/buy: ${(rotation.timeBetween / 1000).toFixed(1)}s`);
      
      return rotation;
    }
    
    return null;
  }

  /**
   * Get rotation count for a specific token/meta
   */
  getRotationCount(tokenMint, timeWindowMs = 600000) {
    const cutoff = Date.now() - timeWindowMs;
    
    return this.rotationEvents.filter(rotation => 
      rotation.toToken === tokenMint && rotation.detectedAt > cutoff
    ).length;
  }

  /**
   * Clean up old sell records
   */
  cleanupOldSells(walletAddress) {
    const sells = this.recentSells.get(walletAddress);
    if (!sells) return;
    
    const cutoff = Date.now() - 300000; // 5 minutes
    const recentSells = sells.filter(sell => sell.timestamp > cutoff);
    
    if (recentSells.length === 0) {
      this.recentSells.delete(walletAddress);
    } else {
      this.recentSells.set(walletAddress, recentSells);
    }
  }

  /**
   * Get statistics about capital flow
   */
  getFlowStats() {
    const recentRotations = this.rotationEvents.filter(
      rotation => Date.now() - rotation.detectedAt < 600000 // Last 10 min
    );
    
    return {
      totalRotationsTracked: this.rotationEvents.length,
      recentRotations: recentRotations.length,
      activeWallets: this.recentSells.size
    };
  }
}

// Export singleton
export const capitalFlowTracker = new CapitalFlowTracker();
export default capitalFlowTracker;
