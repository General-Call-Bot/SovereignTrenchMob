/**
 * Position Accessor - Unified Position Access Layer
 *
 * Provides a single entry point for accessing positions regardless of trading mode.
 * Returns positions from the appropriate source based on current mode:
 * - Paper mode: Returns paper positions from paperExecutor
 * - Live mode: Returns positions from userPositionTracker
 * - Shadow mode: Returns both, tagged with source
 *
 * This solves the "split brain" problem where AI and UI couldn't see paper positions.
 */

import { paperExecutor } from './paperExecutor.js';
import { executionRouter } from './executionRouter.js';
import { userPositionTracker } from '../learning/userPositionTracker.js';
import { logInfo } from '../utils/logger.js';

// Approximate SOL price for USD calculations (updated periodically)
let cachedSolPrice = 200;

/**
 * Update the cached SOL price
 * @param {number} price - Current SOL price in USD
 */
export function updateSolPrice(price) {
  if (price && price > 0) {
    cachedSolPrice = price;
  }
}

/**
 * Get the current trading mode
 * @returns {string} 'paper', 'live', or 'shadow'
 */
export function getMode() {
  return executionRouter.getMode();
}

/**
 * Transform a paper position to match userPositionTracker format
 * Maps fields to names the frontend expects
 * @param {Object} paperPos - Position from paperExecutor
 * @returns {Object} Formatted position matching userPositionTracker schema
 */
function formatPaperPosition(paperPos) {
  const holdTimeMs = Date.now() - (paperPos.entryTime || Date.now());

  return {
    // Identity
    id: `paper_${paperPos.mintAddress}`,
    mintAddress: paperPos.mintAddress,
    tokenName: paperPos.tokenName,
    tokenSymbol: paperPos.tokenSymbol,

    // Price data
    entryPrice: paperPos.entryPrice,
    entryPriceSOL: paperPos.entryPriceSOL,
    currentPrice: paperPos.currentPrice,
    currentPriceSOL: paperPos.currentPriceSOL,
    highPrice: paperPos.highPrice,
    highPriceSOL: paperPos.highPriceSOL,
    lowPrice: paperPos.entryPrice, // Paper doesn't track low, use entry

    // Amount
    amountSOL: paperPos.amountSOL,
    amountUSD: paperPos.amountSOL * cachedSolPrice,
    tokensHeld: paperPos.tokensHeld,

    // P&L - include both backend and frontend-expected names
    pnlPercent: paperPos.pnlPercent || 0,
    pnlSOL: paperPos.pnlSOL || 0,
    pnlUSD: (paperPos.pnlSOL || 0) * cachedSolPrice,
    realizedPnLSOL: 0,
    unrealizedPnLSOL: paperPos.pnlSOL || 0,

    // Drawdown - map to frontend-expected field names
    drawdownPercent: Math.abs(paperPos.drawdownFromHigh || 0), // Frontend expects positive
    drawdownFromHigh: paperPos.drawdownFromHigh || 0,
    maxDrawdown: Math.abs(paperPos.drawdownFromHigh || 0),
    highPnl: paperPos.highPnlPercent || 0, // Frontend expects 'highPnl'
    highPnlPercent: paperPos.highPnlPercent || 0,

    // Market data
    entryMcap: paperPos.entryMcap,
    currentMcap: paperPos.entryMcap,

    // Velocity - use actual data from position, map to frontend names
    currentVelocity: paperPos.velocity || 0, // Frontend expects 'currentVelocity'
    velocity: paperPos.velocity || 0,
    velocityTrend: 'unknown',
    entryVelocity: paperPos.velocity || 0,

    // Holders - use actual data from position, map to frontend names
    currentHolders: paperPos.holders || 0, // Frontend expects 'currentHolders'
    holders: paperPos.holders || 0,
    holdersPeak: paperPos.holders || 0,

    // Time
    entryTime: paperPos.entryTime,
    holdTimeMs: holdTimeMs,

    // Trade tracking
    consecutiveSells: paperPos.consecutiveSells || 0,
    buyCount: 1,
    sellCount: paperPos.partialSells?.length || 0,

    // Meta
    compositeScore: paperPos.compositeScore,
    metaTrend: paperPos.metaTrend,
    takeProfitHits: paperPos.takeProfitHits || [],
    partialSells: paperPos.partialSells || [],

    // Source identification
    type: 'paper',
    source: 'paper',
    status: 'active',

    // Alerts
    alerts: [],
    coaching: null
  };
}

/**
 * Get all active positions based on current trading mode
 * @returns {Array} Array of formatted position objects
 */
export function getActivePositions() {
  const mode = executionRouter.getMode();

  if (mode === 'paper') {
    // Paper mode: only return paper positions
    const paperPositions = paperExecutor.getPositions();
    return Array.from(paperPositions.values()).map(formatPaperPosition);

  } else if (mode === 'shadow') {
    // Shadow mode: return both paper and live positions, tagged
    const paperPositions = Array.from(paperExecutor.getPositions().values())
      .map(p => ({ ...formatPaperPosition(p), source: 'paper' }));

    const livePositions = userPositionTracker.getActivePositions()
      .map(p => ({ ...p, source: 'live' }));

    return [...paperPositions, ...livePositions];

  } else {
    // Live mode: only return user-tracked positions
    return userPositionTracker.getActivePositions();
  }
}

/**
 * Get a specific position by mint address
 * @param {string} mintAddress - Token mint address
 * @returns {Object|null} Position object or null if not found
 */
export function getPosition(mintAddress) {
  const mode = executionRouter.getMode();

  if (mode === 'paper' || mode === 'shadow') {
    // Check paper positions first
    const paperPos = paperExecutor.getPosition(mintAddress);
    if (paperPos) {
      return formatPaperPosition(paperPos);
    }
  }

  if (mode === 'live' || mode === 'shadow') {
    // Check user-tracked positions
    const livePos = userPositionTracker.getPosition(mintAddress);
    if (livePos) {
      return { ...livePos, source: 'live' };
    }
  }

  return null;
}

/**
 * Get aggregated position statistics
 * @returns {Object} Combined stats from paper and/or live positions
 */
export function getPositionStats() {
  const mode = executionRouter.getMode();

  if (mode === 'paper') {
    const paperStats = paperExecutor.getStats();
    return {
      totalPositions: paperExecutor.getPositions().size,
      totalPnLSOL: paperStats.totalPnLSOL,
      totalPnLUSD: paperStats.totalPnLSOL * cachedSolPrice,
      totalPnLPercent: paperStats.totalPnLPercent,
      winRate: paperStats.winRate,
      totalTrades: paperStats.totalTrades,
      wins: paperStats.wins,
      losses: paperStats.losses,
      closedPositions: paperStats.totalTrades,
      totalWinners: paperStats.wins,
      totalLosers: paperStats.losses,
      source: 'paper'
    };

  } else if (mode === 'shadow') {
    // Combine stats from both sources
    const paperStats = paperExecutor.getStats();
    const liveStats = userPositionTracker.getStats();

    return {
      totalPositions: paperExecutor.getPositions().size +
                      userPositionTracker.getActivePositions().length,
      paper: {
        positions: paperExecutor.getPositions().size,
        totalPnLSOL: paperStats.totalPnLSOL,
        winRate: paperStats.winRate
      },
      live: {
        positions: userPositionTracker.getActivePositions().length,
        totalPnLUSD: liveStats.totalPnLUSD,
        winRate: liveStats.winRate
      },
      source: 'shadow'
    };

  } else {
    // Live mode
    const liveStats = userPositionTracker.getStats();
    return {
      totalPositions: userPositionTracker.getActivePositions().length,
      totalPnLUSD: liveStats.totalPnLUSD,
      totalPnLPercent: liveStats.totalPnLPercent,
      winRate: liveStats.winRate,
      totalTrades: liveStats.closedPositions,
      wins: liveStats.totalWinners,
      losses: liveStats.totalLosers,
      closedPositions: liveStats.closedPositions,
      totalWinners: liveStats.totalWinners,
      totalLosers: liveStats.totalLosers,
      source: 'live'
    };
  }
}

/**
 * Check if there are any active positions (paper or live based on mode)
 * @returns {boolean} True if there are active positions
 */
export function hasActivePositions() {
  return getActivePositions().length > 0;
}

/**
 * Get positions count
 * @returns {number} Number of active positions
 */
export function getPositionCount() {
  return getActivePositions().length;
}

// Default export for convenience
export default {
  getActivePositions,
  getPosition,
  getPositionStats,
  getMode,
  hasActivePositions,
  getPositionCount,
  updateSolPrice
};
