/**
 * Runtime Configuration Manager
 * Manages user-adjustable settings that persist to database
 * Allows real-time configuration changes from the frontend
 */

import { query } from '../database/connection.js';
import { logInfo, logSuccess, logWarning } from '../utils/logger.js';
import config from '../config.js';

class RuntimeConfig {
  constructor() {
    // Default settings merged with config.js defaults
    this.settings = {
      alerts: {
        criticalThreshold: config.alerts?.thresholds?.critical || 85,
        highThreshold: config.alerts?.thresholds?.high || 70,
        minScoreForDisplay: 0,
        decayHalfLifeMs: config.alerts?.decay?.halfLifeMs || 240000, // 4 min (was 2.5)
        alertTTLMs: config.alerts?.decay?.alertTTLMs || 1200000 // 20 min (was 10)
      },
      signals: {
        weights: { ...(config.alerts?.signalWeights || {}) }
      },
      notifications: {
        soundEnabled: true,
        desktopEnabled: true,
        cooldownMs: config.alerts?.cooldowns?.sameLevel || 300000
      },
      filtering: {
        minHolders: 0,
        minMarketCap: 0,
        maxRiskScore: 100
      },
      proactiveAI: {
        enabled: true,
        insightCooldownMs: 180000,
        minInterestingScore: 75
      },
      // === TRADING CONTROLS ===
      trading: {
        enabled: config.autonomous?.enabled ?? true,
        mode: config.autonomous?.mode || 'paper',  // 'paper', 'live', 'shadow'
        positionSize: config.autonomous?.positionSize || 0.375,  // SOL per trade
        maxPositions: config.autonomous?.maxPositions || 1,
        minScore: config.autonomous?.minScore || 35,
        stopLossPercent: -20,  // LOOSENED to -20%
        takeProfitPercent: 50,
        trailingStopEnabled: false,
        trailingStopPercent: 20  // LOOSENED to 20%
      }
    };

    this.loaded = false;
    this.listeners = []; // Callbacks for settings changes

    logInfo('⚙️ Runtime Config Manager initialized');
  }

  /**
   * Load settings from database on startup
   */
  async load() {
    try {
      const result = await query('SELECT setting_key, setting_value FROM user_settings');

      for (const row of result.rows) {
        try {
          // setting_value is already JSONB, but might need parsing
          const value = typeof row.setting_value === 'string'
            ? JSON.parse(row.setting_value)
            : row.setting_value;
          this.applySetting(row.setting_key, value);
        } catch (parseError) {
          logWarning(`Failed to parse setting ${row.setting_key}: ${parseError.message}`);
        }
      }

      this.loaded = true;
      logSuccess(`⚙️ Loaded ${result.rows.length} settings from database`);
    } catch (error) {
      // Table might not exist yet, or no settings saved
      logInfo('⚙️ Using default settings (no saved settings found)');
    }
  }

  /**
   * Apply a single setting by dot-notation key
   * @param {string} key - Dot notation key like "alerts.criticalThreshold"
   * @param {*} value - Value to set
   */
  applySetting(key, value) {
    const parts = key.split('.');
    let obj = this.settings;

    for (let i = 0; i < parts.length - 1; i++) {
      if (!obj[parts[i]]) obj[parts[i]] = {};
      obj = obj[parts[i]];
    }

    obj[parts[parts.length - 1]] = value;
  }

  /**
   * Get a setting value by dot-notation key
   * @param {string} key - Dot notation key like "alerts.criticalThreshold"
   * @returns {*} The setting value or undefined
   */
  get(key) {
    const parts = key.split('.');
    let obj = this.settings;

    for (const part of parts) {
      if (obj[part] === undefined) return undefined;
      obj = obj[part];
    }

    return obj;
  }

  /**
   * Set a single setting and persist to database
   * @param {string} key - Dot notation key
   * @param {*} value - Value to set
   */
  async set(key, value) {
    this.applySetting(key, value);

    try {
      await query(`
        INSERT INTO user_settings (setting_key, setting_value, updated_at)
        VALUES ($1, $2, NOW())
        ON CONFLICT (setting_key) DO UPDATE SET
          setting_value = $2,
          updated_at = NOW()
      `, [key, JSON.stringify(value)]);
    } catch (error) {
      logWarning(`Failed to persist setting ${key}: ${error.message}`);
    }

    // Notify listeners
    this.notifyListeners(key, value);
  }

  /**
   * Set multiple settings at once
   * @param {Object} settings - Object with dot-notation keys and values
   */
  async setMultiple(settings) {
    for (const [key, value] of Object.entries(settings)) {
      await this.set(key, value);
    }
  }

  /**
   * Get all settings
   * @returns {Object} Complete settings object
   */
  getAll() {
    return JSON.parse(JSON.stringify(this.settings)); // Deep clone
  }

  /**
   * Reset all settings to defaults
   */
  async reset() {
    try {
      await query('DELETE FROM user_settings');
    } catch (error) {
      logWarning(`Failed to clear settings: ${error.message}`);
    }

    // Reload defaults from config.js
    this.settings = {
      alerts: {
        criticalThreshold: config.alerts?.thresholds?.critical || 85,
        highThreshold: config.alerts?.thresholds?.high || 70,
        minScoreForDisplay: 0,
        decayHalfLifeMs: config.alerts?.decay?.halfLifeMs || 240000, // 4 min (was 2.5)
        alertTTLMs: config.alerts?.decay?.alertTTLMs || 1200000 // 20 min (was 10)
      },
      signals: {
        weights: { ...(config.alerts?.signalWeights || {}) }
      },
      notifications: {
        soundEnabled: true,
        desktopEnabled: true,
        cooldownMs: config.alerts?.cooldowns?.sameLevel || 300000
      },
      filtering: {
        minHolders: 0,
        minMarketCap: 0,
        maxRiskScore: 100
      },
      proactiveAI: {
        enabled: true,
        insightCooldownMs: 180000,
        minInterestingScore: 75
      }
    };

    logSuccess('⚙️ Settings reset to defaults');

    // Notify all listeners
    this.notifyListeners('_reset', null);
  }

  /**
   * Register a callback for settings changes
   * @param {Function} callback - Called with (key, value) on changes
   */
  onSettingsChange(callback) {
    this.listeners.push(callback);
  }

  /**
   * Notify all listeners of a settings change
   */
  notifyListeners(key, value) {
    for (const listener of this.listeners) {
      try {
        listener(key, value);
      } catch (error) {
        logWarning(`Settings listener error: ${error.message}`);
      }
    }
  }

  /**
   * Get signal weights specifically (commonly needed)
   */
  getSignalWeights() {
    return this.settings.signals?.weights || {};
  }

  /**
   * Get alert thresholds specifically
   */
  getAlertThresholds() {
    return {
      critical: this.settings.alerts?.criticalThreshold || 85,
      high: this.settings.alerts?.highThreshold || 70
    };
  }

  /**
   * Get AI companion settings
   */
  getAISettings() {
    return this.settings.proactiveAI || {};
  }
}

// Export singleton
export const runtimeConfig = new RuntimeConfig();
export default runtimeConfig;
