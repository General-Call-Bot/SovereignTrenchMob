// whaleDetector.js - Large wallet tracking module
// Identifies whale transactions (>$1000) and tracks wallet patterns

import { logInfo, logWarning, logError } from '../utils/logger.js';
import { getTokenPrice } from './priceTracker.js';

// Cache whale data to avoid re-processing the same transactions
const whaleCache = new Map();

// Threshold for considering a transaction "whale-sized" (in USD)
const WHALE_THRESHOLD_USD = 1000;

/**
 * Detect whale wallets and activity for a token
 * @param {string} mintAddress - Token mint address
 * @param {Array} transactions - Helius transaction data (if available)
 * @returns {Object} Whale data including count, largest buy, wallet addresses
 */
export async function detectWhales(mintAddress, transactions = null) {
  try {
    // Check cache first (valid for 5 minutes)
    const cached = whaleCache.get(mintAddress);
    const now = Date.now();
    
    if (cached && now - cached.timestamp < 300000) {
      return cached.data;
    }
    
    // If no transactions provided, fetch them from Helius
    const txData = transactions || await fetchTransactions(mintAddress);
    
    // If we couldn't get transactions, return empty result
    if (!txData || txData.length === 0) {
      return createNoWhalesResponse();
    }
    
    // Get current token price for USD calculations
    const priceData = await getTokenPrice(mintAddress);
    
    // If we don't have price data, we can't calculate whale thresholds
    if (!priceData.hasPrice) {
      logWarning(`No price data available for ${mintAddress}, can't identify whales`);
      return createNoWhalesResponse();
    }
    
    // Analyze transactions to find whales
    const whaleData = analyzeTransactionsForWhales(txData, priceData.priceUSD);
    
    // Cache the result
    whaleCache.set(mintAddress, {
      timestamp: now,
      data: whaleData
    });
    
    return whaleData;
    
  } catch (error) {
    logError(`Failed to detect whales for ${mintAddress}:`, error.message);
    return createNoWhalesResponse();
  }
}

/**
 * Fetch transactions for a token from Helius
 */
async function fetchTransactions(mintAddress) {
  try {
    const heliusApiKey = process.env.HELIUS_API_KEY;
    const heliusApiUrl = process.env.HELIUS_API_URL;
    
    if (!heliusApiKey || !heliusApiUrl) {
      logWarning('Missing Helius API configuration, cannot fetch transaction data');
      return [];
    }
    
    // Get parsed transaction history for the token address
    const url = `${heliusApiUrl}/addresses/${mintAddress}/transactions?api-key=${heliusApiKey}&limit=100`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (!response.ok) {
      throw new Error(`Helius API error: ${response.status}`);
    }
    
    const transactions = await response.json();
    return transactions;
    
  } catch (error) {
    logWarning(`Failed to fetch transactions: ${error.message}`);
    return [];
  }
}

/**
 * Analyze transactions to identify whale wallets and activity
 */
function analyzeTransactionsForWhales(transactions, tokenPriceUSD) {
  // Initialize tracking variables
  const whaleWallets = new Set();
  let largestBuy = 0;
  let largestBuyWallet = '';
  
  // Process each transaction
  transactions.forEach(tx => {
    // Skip non-SWAP transactions (we only care about buys)
    if (tx.type !== 'SWAP') return;
    
    // Extract wallet and amount
    const wallet = tx.feePayer;
    
    // Look for token transfers in the transaction
    if (!tx.tokenTransfers || tx.tokenTransfers.length === 0) return;
    
    tx.tokenTransfers.forEach(transfer => {
      // Skip outgoing transfers (we only care about buys)
      if (transfer.fromUserAccount === wallet) return;
      
      // Calculate USD value of the transaction
      const tokenAmount = transfer.tokenAmount;
      const usdValue = tokenAmount * tokenPriceUSD;
      
      // Check if this qualifies as a whale transaction
      if (usdValue >= WHALE_THRESHOLD_USD) {
        whaleWallets.add(wallet);
        
        // Track largest buy
        if (usdValue > largestBuy) {
          largestBuy = usdValue;
          largestBuyWallet = wallet;
        }
      }
    });
  });
  
  // Convert Set to Array for the response
  const whaleWalletsArray = Array.from(whaleWallets);
  
  // Prepare response
  const hasWhales = whaleWalletsArray.length > 0;
  
  if (hasWhales) {
    logInfo(`🐋 Detected ${whaleWalletsArray.length} whale wallets for token, largest buy: $${largestBuy.toFixed(2)}`);
  }
  
  return {
    hasWhales,
    whaleCount: whaleWalletsArray.length,
    whaleWallets: whaleWalletsArray,
    largestBuy,
    largestBuyWallet
  };
}

/**
 * Create response for when no whale data is available
 */
function createNoWhalesResponse() {
  return {
    hasWhales: false,
    whaleCount: 0,
    whaleWallets: [],
    largestBuy: 0,
    largestBuyWallet: ''
  };
}

// Export the module
export default { detectWhales };
