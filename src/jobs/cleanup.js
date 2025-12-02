// cleanup.js - Automated cleanup of old tokens
// Removes old data to keep database lean

import { cleanupOldTokens } from '../database/queries.js';
import { logInfo, logSuccess, logError } from '../utils/logger.js';
import config from '../config.js';

/**
 * Run cleanup job
 */
export async function runCleanup() {
  try {
    logInfo('Running cleanup job...');
    
    const result = await cleanupOldTokens(
      config.retention.nonGraduated,
      config.retention.graduated
    );
    
    const totalDeleted = result.nonGraduatedDeleted + result.graduatedDeleted;
    
    if (totalDeleted > 0) {
      logSuccess(
        `Cleanup complete: Deleted ${result.nonGraduatedDeleted} non-graduated ` +
        `and ${result.graduatedDeleted} graduated tokens`
      );
    }
    
  } catch (error) {
    logError('Error during cleanup', error);
  }
}

export default { runCleanup };
