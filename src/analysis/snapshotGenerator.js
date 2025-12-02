// snapshotGenerator.js - Creates periodic theme analysis snapshots
// Runs every 5 minutes to capture current market meta

import { getThemeStats, saveThemeSnapshot } from '../database/queries.js';
import { getAllThemes } from './themeDetector.js';
import { logInfo, logError } from '../utils/logger.js';
import config from '../config.js';

/**
 * Generate and save a theme snapshot
 * @param {number} timeWindowMinutes - The time window to analyze (default: 60)
 */
export async function generateSnapshot(timeWindowMinutes = 60) {
  try {
    // Get theme statistics from database
    const themeStats = await getThemeStats(timeWindowMinutes);
    
    // Calculate total launches across all themes
    const totalLaunches = themeStats.reduce((sum, stat) => sum + parseInt(stat.total_launches), 0);
    
    if (totalLaunches === 0) {
      logInfo('No tokens in time window - skipping snapshot');
      return;
    }
    
    const snapshotTime = new Date();
    const allThemes = getAllThemes();
    
    // Create snapshot record for each theme (including themes with zero launches)
    for (const theme of allThemes) {
      const stat = themeStats.find(s => s.theme === theme) || {
        theme,
        total_launches: 0,
        total_graduated: 0,
        avg_time_to_grad: null
      };
      
      const totalGraduated = parseInt(stat.total_graduated) || 0;
      const launches = parseInt(stat.total_launches) || 0;

      const snapshotData = {
        snapshot_time: snapshotTime,
        theme: theme,
        time_window: `${timeWindowMinutes}min`,
        total_launches: launches,
        total_graduated: totalGraduated,
        graduation_rate: launches > 0 ? (totalGraduated / launches) : 0,
        avg_time_to_grad: parseFloat(stat.avg_time_to_grad) || null,
        percent_of_total: totalLaunches > 0 ? (launches / totalLaunches) : 0
      };
      
      // Save to database (unless in display-only mode)
      if (!config.displayOnly) {
        await saveThemeSnapshot(snapshotData);
      }
    }
    
    logInfo(`Snapshot generated for ${timeWindowMinutes}min window`);
    
  } catch (error) {
    logError('Error generating snapshot', error);
  }
}

export default { generateSnapshot };
