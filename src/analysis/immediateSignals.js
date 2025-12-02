/**
 * Immediate Signal Detection - Analyze tokens right when they launch
 * Detects whales, high volume, insider activity FAST (within seconds)
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';
import { notificationManager } from '../notifications/notificationManager.js';
import alertAggregator from './alertAggregator.js';
import { creatorTracker } from '../learning/creatorTracker.js';

/**
 * Quick analysis of launch data for immediate signals
 * This runs BEFORE the 30-second viability check
 */
export function detectImmediateSignals(tokenData) {
  const signals = [];
  let alertLevel = 'info'; // info, warning, high, critical

  const {
    name,
    symbol,
    initial_buy,
    sol_amount,
    market_cap_sol,
    mint_address
  } = tokenData;

  // SIGNAL 1: Whale Launch (large initial buy)
  if (sol_amount >= 3) {
    const signal = {
      type: 'whale_launch',
      severity: sol_amount >= 5 ? 'critical' : 'high',
      message: `🐋 WHALE LAUNCH: ${sol_amount.toFixed(2)} SOL initial buy`,
      value: sol_amount,
      token: name
    };
    signals.push(signal);
    alertLevel = signal.severity;

    logSuccess(`🐋 WHALE DETECTED: "${name}" - ${sol_amount.toFixed(2)} SOL initial buy!`);
  }

  // SIGNAL 2: High Market Cap Launch (well-funded)
  if (market_cap_sol >= 50) {
    const signal = {
      type: 'high_mcap_launch',
      severity: market_cap_sol >= 100 ? 'high' : 'warning',
      message: `💰 Strong launch: ${market_cap_sol.toFixed(1)} SOL market cap`,
      value: market_cap_sol,
      token: name
    };
    signals.push(signal);

    logSuccess(`💰 HIGH VALUE LAUNCH: "${name}" - MC: ${market_cap_sol.toFixed(1)} SOL`);
  }

  // SIGNAL 3: Very high initial buy percentage (potential insider)
  const buyPercentage = (initial_buy / 1073000000) * 100; // Total supply is ~1.073B
  if (buyPercentage >= 8) {
    const signal = {
      type: 'large_position',
      severity: buyPercentage >= 12 ? 'critical' : 'high',
      message: `⚠️ Large position: ${buyPercentage.toFixed(1)}% of supply bought`,
      value: buyPercentage,
      token: name
    };
    signals.push(signal);

    logWarning(`⚠️ LARGE INITIAL POSITION: "${name}" - ${buyPercentage.toFixed(1)}% of supply`);
  }

  // SIGNAL 4: Phase 2 - Creator Reputation (trusted or serial rugger)
  const creatorAddress = tokenData.creator || tokenData.traderPublicKey || tokenData.creatorAddress;
  if (creatorAddress) {
    const creatorRep = creatorTracker.getCreatorReputation(creatorAddress);

    if (creatorRep.known) {
      if (creatorRep.reputation === 'trusted') {
        const signal = {
          type: 'trusted_creator',
          severity: 'high',
          message: `✅ Trusted creator: ${(creatorRep.winRate * 100).toFixed(0)}% win rate over ${creatorRep.launchCount} launches`,
          value: creatorRep.winRate,
          data: creatorRep,
          token: name
        };
        signals.push(signal);
        alertLevel = alertLevel === 'critical' ? 'critical' : 'high';

        logSuccess(`✅ TRUSTED CREATOR: "${name}" - ${creatorAddress.slice(0, 8)}... (${creatorRep.launchCount} launches, ${(creatorRep.winRate * 100).toFixed(0)}% wins)`);
      } else if (creatorRep.reputation === 'serial_rugger') {
        const signal = {
          type: 'serial_rugger',
          severity: 'critical',
          message: `🚨 SERIAL RUGGER: ${(creatorRep.rugRate * 100).toFixed(0)}% rug rate over ${creatorRep.launchCount} launches`,
          value: creatorRep.rugRate,
          data: creatorRep,
          token: name
        };
        signals.push(signal);

        // Log warning but don't elevate alert level (this is a negative signal)
        logWarning(`🚨 SERIAL RUGGER DETECTED: "${name}" - ${creatorAddress.slice(0, 8)}... (${creatorRep.launchCount} launches, ${(creatorRep.rugRate * 100).toFixed(0)}% rugs)`);
      }
    }
  }

  // Broadcast high-value signals immediately
  if (signals.length > 0 && (alertLevel === 'high' || alertLevel === 'critical')) {
    // Send to dashboard WebSocket (keep for backward compatibility)
    dashboardWebSocket.broadcast('immediate_signal', {
      tokenName: name,
      tokenSymbol: symbol,
      mintAddress: mint_address,
      signals,
      alertLevel,
      timestamp: Date.now()
    });

    // Send all signals to alert aggregator with enriched launch data
    const enrichedTokenData = {
      ...tokenData,
      // Ensure key fields are mapped consistently
      marketCapSol: market_cap_sol,
      market_cap_sol: market_cap_sol,
      // Initial holder count is 1 (creator)
      holders: 1,
      holderCount: 1,
      // Initial velocity is based on launch SOL
      txVelocity: sol_amount > 0 ? 1 : 0,
      // Initial price estimate from market cap (rough approximation)
      priceUSD: 0, // Will be updated by price tracker later
      priceChangePercent: 0,
      // Phase 2: Creator address for reputation tracking
      creator: creatorAddress,
      creatorAddress: creatorAddress
    };

    signals.forEach(signal => {
      alertAggregator.addSignal({
        mintAddress: mint_address,
        signal: signal,
        tokenData: enrichedTokenData
      });
    });

    // Get the final alert card after all signals added
    const alertCard = alertAggregator.getAlert(mint_address);

    // Desktop notification only for critical composite scores (85+)
    if (alertCard && alertCard.compositeScore >= 85) {
      notificationManager.sendDesktop(
        `🚨 Critical Signal: ${name}`,
        `Multiple signals detected! Check alerts dashboard (Score: ${alertCard.compositeScore})`,
        {
          mintAddress: mint_address,
          useButtons: true
        }
      );
    }

    // Log summary
    logSuccess(`\n🎯 IMMEDIATE SIGNALS DETECTED for "${name}":`);
    signals.forEach(s => logSuccess(`   ${s.message}`));
    logSuccess('');
  }

  return signals;
}

export default { detectImmediateSignals };
