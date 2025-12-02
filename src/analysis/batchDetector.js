// batchDetector.js - Token batch analysis for pattern detection
// Adapted from patternDetector.js to match the import in index.js

import { detectPatterns, checkTokenMatchesPattern } from './patternDetector.js';
import { logInfo, logSuccess, logWarning, logError } from '../utils/logger.js';
import patternBuffer from './patternBuffer.js';
import metaTrendTracker from './metaTrendTracker.js';

// Detection cycle state
let detectionRunning = false;
let detectionInterval = null;
const DETECTION_INTERVAL = 3 * 60 * 1000; // 3 minutes between detection cycles

/**
 * Start the batch detection scheduler
 * Runs detectPatterns() every DETECTION_INTERVAL milliseconds
 */
function startBatchDetection() {
  if (detectionInterval) {
    clearInterval(detectionInterval);
  }

  logInfo('🔄 Starting batch detection cycles (runs every 3 minutes)');
  
  // Run an initial detection cycle after a short delay
  setTimeout(async () => {
    await runDetectionCycle();
  }, 10000); // 10 seconds initial delay
  
  // Set up regular interval for subsequent cycles
  detectionInterval = setInterval(async () => {
    await runDetectionCycle();
  }, DETECTION_INTERVAL);
  
  return true;
}

/**
 * Stop the batch detection scheduler
 */
function stopBatchDetection() {
  if (detectionInterval) {
    clearInterval(detectionInterval);
    detectionInterval = null;
    logInfo('🛑 Batch detection cycles stopped');
    return true;
  }
  return false;
}

/**
 * Run a single detection cycle
 * This wraps the patternDetector's detectPatterns function
 */
async function runDetectionCycle() {
  // Prevent multiple cycles from running simultaneously
  if (detectionRunning) {
    logWarning('⚠️ Batch detection cycle already in progress, skipping');
    return null;
  }
  
  detectionRunning = true;
  
  try {
    logInfo('🔍 Starting batch detection cycle...');

    // Use the pattern detector to find patterns
    const patterns = await detectPatterns();

    // Update meta trend tracker with detected patterns
    if (patterns && patterns.patterns) {
      metaTrendTracker.updateTrends(patterns);

      if (patterns.patterns.length > 0) {
        logSuccess(`✅ Batch detection cycle complete - found ${patterns.patterns.length} pattern(s)`);
        logSuccess(`📊 Active meta trends: ${metaTrendTracker.getActiveTrends().length}`);
      } else {
        logInfo('✅ Batch detection cycle complete - no significant patterns found');
      }
    }

    // Return the patterns for further processing
    return patterns;

  } catch (error) {
    logError('❌ Batch detection cycle failed:', error);
    return null;
  } finally {
    detectionRunning = false;
  }
}

/**
 * Get the current detection status
 */
function getStatus() {
  return {
    isRunning: detectionRunning,
    hasInterval: !!detectionInterval,
    bufferSize: patternBuffer ? patternBuffer.getSize() : 0
  };
}

// Export the interface expected by index.js
export const batchDetector = {
  startBatchDetection,
  stopBatchDetection,
  runDetectionCycle,
  getStatus
};

export default batchDetector;
