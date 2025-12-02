/**
 * Mode Manager - Central controller for system operating modes
 *
 * Two modes:
 * - SCANNING: Default mode, aggressively find and filter tokens
 * - WAR: Active position mode, 100% focus on your trade
 */

import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import { dashboardWebSocket } from '../api/dashboardWebSocket.js';

class ModeManager {
  constructor() {
    this.currentMode = 'SCANNING';
    this.activePosition = null;
    this.modeHistory = [];
    this.warModeStartTime = null;
  }

  /**
   * Get current operating mode
   */
  getMode() {
    return this.currentMode;
  }

  /**
   * Check if system is in War Mode
   */
  isWarMode() {
    return this.currentMode === 'WAR';
  }

  /**
   * Check if system is in Scanning Mode
   */
  isScanningMode() {
    return this.currentMode === 'SCANNING';
  }

  /**
   * Enter War Mode - called when user enters a position
   * @param {Object} position - Position data
   */
  async enterWarMode(position) {
    if (this.currentMode === 'WAR') {
      logWarning('Already in WAR MODE');
      return false;
    }

    this.currentMode = 'WAR';
    this.activePosition = position;
    this.warModeStartTime = Date.now();

    this.modeHistory.push({
      mode: 'WAR',
      timestamp: Date.now(),
      mintAddress: position?.mintAddress,
      tokenName: position?.tokenName
    });

    // Keep history bounded
    if (this.modeHistory.length > 100) {
      this.modeHistory = this.modeHistory.slice(-100);
    }

    logSuccess(`\n${'='.repeat(50)}`);
    logSuccess(`  WAR MODE ACTIVATED: ${position?.tokenName || 'Unknown'}`);
    logSuccess(`${'='.repeat(50)}\n`);

    // Broadcast mode change to frontend
    this.broadcastModeChange('WAR', position);

    return true;
  }

  /**
   * Exit War Mode - called when user exits position
   * @param {Object} exitData - Exit data (pnl, exit price, etc)
   */
  async exitWarMode(exitData = {}) {
    if (this.currentMode !== 'WAR') {
      logWarning('Not in WAR MODE');
      return false;
    }

    const warModeDuration = this.warModeStartTime ? Date.now() - this.warModeStartTime : 0;

    this.modeHistory.push({
      mode: 'SCANNING',
      timestamp: Date.now(),
      exitData,
      warModeDuration
    });

    logSuccess(`\n${'='.repeat(50)}`);
    logSuccess(`  WAR MODE DEACTIVATED`);
    if (exitData.pnlPercent !== undefined) {
      const emoji = exitData.pnlPercent >= 0 ? '💰' : '📉';
      logSuccess(`  ${emoji} P/L: ${exitData.pnlPercent >= 0 ? '+' : ''}${exitData.pnlPercent.toFixed(1)}%`);
    }
    logSuccess(`  Duration: ${Math.round(warModeDuration / 1000)}s`);
    logSuccess(`${'='.repeat(50)}\n`);

    this.currentMode = 'SCANNING';
    this.activePosition = null;
    this.warModeStartTime = null;

    // Broadcast mode change to frontend
    this.broadcastModeChange('SCANNING', null, exitData);

    return true;
  }

  /**
   * Broadcast mode change to all connected frontend clients
   */
  broadcastModeChange(mode, position = null, exitData = null) {
    if (dashboardWebSocket) {
      dashboardWebSocket.broadcast('mode_change', {
        mode,
        position: position ? {
          mintAddress: position.mintAddress,
          tokenName: position.tokenName,
          entryPrice: position.entryPrice,
          amount: position.amount
        } : null,
        exitData,
        timestamp: Date.now()
      });
    }
  }

  /**
   * Get current active position (if in War Mode)
   */
  getActivePosition() {
    return this.activePosition;
  }

  /**
   * Get mode history for debugging/analytics
   */
  getModeHistory() {
    return this.modeHistory;
  }

  /**
   * Get mode stats
   */
  getStats() {
    const warModeCount = this.modeHistory.filter(h => h.mode === 'WAR').length;
    const avgWarDuration = this.modeHistory
      .filter(h => h.mode === 'SCANNING' && h.warModeDuration)
      .reduce((sum, h) => sum + h.warModeDuration, 0) / Math.max(warModeCount, 1);

    return {
      currentMode: this.currentMode,
      isWarMode: this.isWarMode(),
      activePosition: this.activePosition?.tokenName || null,
      warModeCount,
      avgWarDurationMs: Math.round(avgWarDuration),
      historyLength: this.modeHistory.length
    };
  }

  /**
   * Force reset to Scanning Mode (use when stuck in War Mode)
   * This bypasses normal exit checks
   */
  forceResetToScanningMode() {
    const wasWarMode = this.currentMode === 'WAR';
    const previousPosition = this.activePosition?.tokenName;

    this.currentMode = 'SCANNING';
    this.activePosition = null;
    this.warModeStartTime = null;

    this.modeHistory.push({
      mode: 'SCANNING',
      timestamp: Date.now(),
      reason: 'FORCE_RESET'
    });

    logWarning(`\n${'='.repeat(50)}`);
    logWarning(`  MODE FORCE RESET TO SCANNING`);
    if (wasWarMode && previousPosition) {
      logWarning(`  (Was in WAR MODE for: ${previousPosition})`);
    }
    logWarning(`${'='.repeat(50)}\n`);

    // Broadcast mode change to frontend
    this.broadcastModeChange('SCANNING', null, { reason: 'FORCE_RESET' });

    return true;
  }
}

// Export singleton instance
const modeManager = new ModeManager();
export { modeManager };
export default modeManager;
