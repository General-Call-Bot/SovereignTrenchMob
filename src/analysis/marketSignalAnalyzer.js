// marketSignalAnalyzer.js - ENHANCED with Price, Liquidity, and Whale Detection
// Analyzes real trading activity with detailed transaction parsing

import { logInfo, logWarning, logError } from '../utils/logger.js';
import { getTokenPrice } from './priceTracker.js';
import { checkLiquidity, calculateRugRisk } from './liquidityChecker.js';
import { detectWhales } from './whaleDetector.js';
import { evaluateToken } from './decisionEngine.js';
import db from '../database/connection.js';

/**
 * Analyze market signals for a token after 60 seconds
 * Uses Helius Enhanced APIs for detailed transaction data
 */
export async function analyzeMarketSignals(mintAddress, tokenName = '') {
  try {
    const heliusApiKey = process.env.HELIUS_API_KEY;
    const heliusApiUrl = process.env.HELIUS_API_URL;
    
    // If we have Helius, use enhanced API for better data
    if (heliusApiKey && heliusApiUrl) {
      return await analyzeWithHeliusEnhanced(mintAddress, tokenName, heliusApiUrl, heliusApiKey);
    }
    
    // Fallback to basic RPC if no Helius
    return await analyzeWithBasicRPC(mintAddress, tokenName);
    
  } catch (error) {
    logError(`Market signal analysis failed for ${tokenName}:`, error.message);
    return createNoDataResponse();
  }
}

/**
 * Use Helius Enhanced Transaction API for detailed analysis
 */
async function analyzeWithHeliusEnhanced(mintAddress, tokenName, apiUrl, apiKey) {
  try {
    // Get parsed transaction history for the token address
    const url = `${apiUrl}/addresses/${mintAddress}/transactions?api-key=${apiKey}&limit=100`;
    
    const response = await fetch(url, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (!response.ok) {
      throw new Error(`Helius API error: ${response.status}`);
    }
    
    const transactions = await response.json();
    
    if (!transactions || transactions.length === 0) {
      return createNoDataResponse();
    }
    
    // Analyze the parsed transactions
    const analysis = analyzeHeliusTransactions(transactions);
    const marketHeat = calculateMarketHeat(analysis);
    
    // ENHANCED: Get price data
    const priceData = await getTokenPrice(mintAddress);
    
    // ENHANCED: Detect whales
    const whaleData = await detectWhales(mintAddress, transactions);
    
    // ENHANCED: Check liquidity
    const liquidityData = await checkLiquidity(mintAddress);
    const rugRisk = calculateRugRisk(liquidityData);
    
    logInfo(`📊 Market signals for "${tokenName}": ${analysis.uniqueBuyers} buyers, ${analysis.txPerMinute.toFixed(1)} tx/min, heat: ${marketHeat}${priceData.hasPrice ? `, price: $${priceData.priceUSD.toFixed(6)}` : ''}`);
    
    // Prepare market signals object
    const marketSignals = {
      hasData: true,
      uniqueBuyers: analysis.uniqueBuyers,
      totalTransactions: analysis.totalTransactions,
      transactionsPerMinute: analysis.txPerMinute,
      marketHeat: marketHeat,
      velocityScore: analysis.velocityScore,
      interpretation: interpretMarketHeat(marketHeat, analysis), // Pass analysis for quality filters
      dataSource: 'helius_enhanced',
      // ENHANCED FEATURES
      priceUSD: priceData.priceUSD,
      hasPrice: priceData.hasPrice,
      whaleCount: whaleData.whaleCount,
      largestWhale: whaleData.largestBuy,
      hasWhales: whaleData.hasWhales,
      liquidityUSD: liquidityData.liquidityUSD,
      rugRisk: rugRisk,
      lpBurned: liquidityData.lpBurned,
      lpLocked: liquidityData.lpLocked
    };
    
    // Run decision engine to evaluate the token
    try {
      // Get token data from database
      const tokenData = await getTokenData(mintAddress);
      
      if (tokenData) {
        // Get historical context
        const historicalContext = await getHistoricalContext(tokenData.theme);
        
        // Evaluate token and generate trading signals
        await evaluateToken(tokenData, marketSignals, historicalContext);
      }
    } catch (evalError) {
      logWarning(`Decision engine evaluation failed for ${tokenName}: ${evalError.message}`);
    }
    
    return marketSignals;
    
  } catch (error) {
    logWarning(`Helius enhanced API failed, falling back to basic RPC: ${error.message}`);
    return await analyzeWithBasicRPC(mintAddress, tokenName);
  }
}

/**
 * Analyze Helius parsed transactions
 */
function analyzeHeliusTransactions(transactions) {
  if (transactions.length === 0) {
    return {
      uniqueBuyers: 0,
      totalTransactions: 0,
      txPerMinute: 0,
      velocityScore: 0
    };
  }
  
  // Extract unique wallets that interacted with the token
  const uniqueWallets = new Set();
  let swapCount = 0;
  
  transactions.forEach(tx => {
    // Helius provides feePayer as the main wallet
    if (tx.feePayer) {
      uniqueWallets.add(tx.feePayer);
    }
    
    // Count actual swap transactions
    if (tx.type === 'SWAP' || tx.type === 'TOKEN_MINT') {
      swapCount++;
    }
  });
  
  // Get time range from timestamps
  const now = Math.floor(Date.now() / 1000);
  const oldestTx = transactions[transactions.length - 1].timestamp;
  const minutesElapsed = (now - oldestTx) / 60;
  
  // Calculate velocity based on actual swaps
  const txPerMinute = minutesElapsed > 0 ? swapCount / minutesElapsed : swapCount;
  
  // Velocity score (0-100)
  let velocityScore = 0;
  if (txPerMinute >= 10) velocityScore = 100;
  else if (txPerMinute >= 5) velocityScore = 80;
  else if (txPerMinute >= 2) velocityScore = 60;
  else if (txPerMinute >= 1) velocityScore = 40;
  else if (txPerMinute >= 0.5) velocityScore = 20;
  else velocityScore = 10;
  
  return {
    uniqueBuyers: uniqueWallets.size,
    totalTransactions: swapCount,
    txPerMinute: txPerMinute,
    velocityScore: velocityScore
  };
}

/**
 * Fallback: Use basic Solana RPC
 */
async function analyzeWithBasicRPC(mintAddress, tokenName) {
  try {
    const rpcUrl = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
    
    const signatures = await getRecentSignatures(mintAddress, rpcUrl);
    
    if (!signatures || signatures.length === 0) {
      return createNoDataResponse();
    }
    
    const analysis = analyzeBasicTransactionPatterns(signatures);
    const marketHeat = calculateMarketHeat(analysis);
    
    logInfo(`📊 Market signals for "${tokenName}": ${analysis.uniqueBuyers} buyers (est), ${analysis.txPerMinute.toFixed(1)} tx/min, heat: ${marketHeat}`);
    
    return {
      hasData: true,
      uniqueBuyers: analysis.uniqueBuyers,
      totalTransactions: analysis.totalTransactions,
      transactionsPerMinute: analysis.txPerMinute,
      marketHeat: marketHeat,
      velocityScore: analysis.velocityScore,
      interpretation: interpretMarketHeat(marketHeat, analysis), // Pass analysis for quality filters
      dataSource: 'basic_rpc'
    };
    
  } catch (error) {
    logWarning(`Basic RPC failed: ${error.message}`);
    return createNoDataResponse();
  }
}

/**
 * Get recent transaction signatures from basic RPC
 */
async function getRecentSignatures(mintAddress, rpcUrl) {
  try {
    const response = await fetch(rpcUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'getSignaturesForAddress',
        params: [
          mintAddress,
          { limit: 100 }
        ]
      })
    });
    
    const data = await response.json();
    
    if (data.error) {
      throw new Error(data.error.message);
    }
    
    return data.result || [];
    
  } catch (error) {
    logWarning(`Failed to fetch signatures: ${error.message}`);
    return [];
  }
}

/**
 * Analyze basic transaction patterns (when we only have signatures)
 */
function analyzeBasicTransactionPatterns(signatures) {
  if (signatures.length === 0) {
    return {
      uniqueBuyers: 0,
      totalTransactions: 0,
      txPerMinute: 0,
      velocityScore: 0
    };
  }
  
  // Get time range
  const now = Math.floor(Date.now() / 1000);
  const oldestTx = signatures[signatures.length - 1].blockTime;
  const minutesElapsed = (now - oldestTx) / 60;
  
  // Count transactions
  const totalTx = signatures.length;
  
  // Estimate unique buyers (roughly 60% of transactions are unique)
  const estimatedUniqueBuyers = Math.ceil(totalTx * 0.6);
  
  // Calculate velocity
  const txPerMinute = minutesElapsed > 0 ? totalTx / minutesElapsed : totalTx;
  
  // Velocity score
  let velocityScore = 0;
  if (txPerMinute >= 10) velocityScore = 100;
  else if (txPerMinute >= 5) velocityScore = 80;
  else if (txPerMinute >= 2) velocityScore = 60;
  else if (txPerMinute >= 1) velocityScore = 40;
  else if (txPerMinute >= 0.5) velocityScore = 20;
  else velocityScore = 10;
  
  return {
    uniqueBuyers: estimatedUniqueBuyers,
    totalTransactions: totalTx,
    txPerMinute: txPerMinute,
    velocityScore: velocityScore
  };
}

/**
 * Calculate overall market heat score (0-100)
 * ENHANCED: Rebalanced formula (50/50 buyers/velocity) + stricter scoring
 */
function calculateMarketHeat(analysis) {
  // REBALANCED: Equal weight for buyers and velocity (50/50)
  // Buyers matter more now - they represent REAL people, not just bot spam
  const buyerScore = Math.min(analysis.uniqueBuyers * 2.5, 50); // Max 50 points (up from 40)
  const velocityScore = analysis.velocityScore * 0.5; // Max 50 points (down from 60)
  
  const totalScore = Math.round(buyerScore + velocityScore);
  
  return Math.min(totalScore, 100);
}

/**
 * Interpret market heat score with QUALITY FILTERS
 * ENHANCED: Stricter thresholds + minimum requirements
 */
function interpretMarketHeat(marketHeat, analysis = {}) {
  const buyers = analysis.uniqueBuyers || 0;
  const totalTx = analysis.totalTransactions || 0;
  
  // QUALITY FILTERS: Must meet heat score AND minimum requirements
  
  // VIRAL: Elite tier - extremely rare
  if (marketHeat >= 85 && buyers >= 40 && totalTx >= 100) {
    return 'VIRAL - Extremely high interest';
  }
  
  // HOT: Strong interest - raised from 60 to 70
  if (marketHeat >= 70 && buyers >= 25 && totalTx >= 50) {
    return 'HOT - Strong buying activity';
  }
  
  // WARM: Moderate interest - raised from 40 to 50
  if (marketHeat >= 50 && buyers >= 15) {
    return 'WARM - Moderate interest';
  }
  
  // COOL: Light activity - raised from 20 to 30
  if (marketHeat >= 30) {
    return 'COOL - Light activity';
  }
  
  // COLD: Minimal interest
  return 'COLD - Minimal interest';
}

/**
 * Create response when no market data available
 */
/**
 * Get token data from database
 */
async function getTokenData(mintAddress) {
  try {
    const query = `
      SELECT 
        mint_address, 
        name, 
        theme, 
        confidence, 
        sub_theme,
        reasoning
      FROM 
        tokens 
      WHERE 
        mint_address = $1
    `;
    
    const result = await db.query(query, [mintAddress]);
    
    if (result.rows.length > 0) {
      return result.rows[0];
    }
    
    return null;
    
  } catch (error) {
    logWarning(`Failed to get token data: ${error.message}`);
    return null;
  }
}

/**
 * Get historical context for decision engine
 */
async function getHistoricalContext(theme) {
  try {
    // Default values
    const defaultContext = {
      baseGraduationRate: 0.02, // 2% baseline graduation rate
      themeGraduationRate: 0.02, // Default to baseline
      similarTokensCount: 0
    };
    
    // If no theme, return defaults
    if (!theme) {
      return defaultContext;
    }
    
    // Get theme-specific graduation rates
    const query = `
      SELECT 
        graduation_rate, 
        total_launches, 
        total_graduated
      FROM 
        theme_snapshots 
      WHERE 
        theme = $1 AND 
        time_window = '24h'
      GROUP BY
        snapshot_time, graduation_rate, total_launches, total_graduated
      ORDER BY 
        snapshot_time DESC 
      LIMIT 1
    `;
    
    const themeResult = await db.query(query, [theme]);
    
    // Get baseline graduation rate for all tokens
    const baselineQuery = `
      SELECT 
        AVG(graduation_rate) as base_rate
      FROM 
        theme_snapshots 
      WHERE 
        theme = 'ALL' AND 
        time_window = '24h'
      GROUP BY
        snapshot_time
      ORDER BY 
        snapshot_time DESC 
      LIMIT 1
    `;
    
    const baselineResult = await db.query(baselineQuery);
    
    // If we have valid data, return it
    if (themeResult.rows.length > 0) {
      const themeData = themeResult.rows[0];
      const baseRate = baselineResult.rows.length > 0 ? 
        parseFloat(baselineResult.rows[0].base_rate) || defaultContext.baseGraduationRate :
        defaultContext.baseGraduationRate;
      
      return {
        baseGraduationRate: baseRate,
        themeGraduationRate: parseFloat(themeData.graduation_rate) || baseRate,
        similarTokensCount: parseInt(themeData.total_launches) || 0
      };
    }
    
    return defaultContext;
    
  } catch (error) {
    logWarning(`Failed to get historical context: ${error.message}`);
    return {
      baseGraduationRate: 0.02,
      themeGraduationRate: 0.02,
      similarTokensCount: 0
    };
  }
}

/**
 * Create response when no market data available
 */
function createNoDataResponse() {
  return {
    hasData: false,
    uniqueBuyers: 0,
    totalTransactions: 0,
    transactionsPerMinute: 0,
    marketHeat: 0,
    velocityScore: 0,
    interpretation: 'NO DATA - Too early or no transactions',
    dataSource: 'none',
    // ENHANCED FEATURES (defaults)
    priceUSD: 0,
    hasPrice: false,
    whaleCount: 0,
    largestWhale: 0,
    hasWhales: false,
    liquidityUSD: 0,
    rugRisk: 'unknown',
    lpBurned: false,
    lpLocked: false
  };
}

export default { analyzeMarketSignals };
