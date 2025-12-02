// pumpfunPoller.js - Polls the REST API for new token launches
// This checks the API every 15 seconds for new tokens

import axios from 'axios';
import config from '../config.js';
import { detectTheme } from '../analysis/themeDetector.js';
import { saveToken, getLastProcessedBlock, updateLastProcessedBlock } from '../database/queries.js';
import { logNewToken, logError, logWarning } from '../utils/logger.js';

let isPolling = false;
let pollInterval = null;

/**
 * Start the polling loop
 */
export async function startPolling() {
  if (isPolling) {
    logWarning('Polling already started');
    return;
  }
  
  isPolling = true;
  
  // Poll immediately, then every 15 seconds
  await pollForNewTokens();
  
  pollInterval = setInterval(async () => {
    await pollForNewTokens();
  }, config.api.pollInterval);
}

/**
 * Stop the polling loop
 */
export function stopPolling() {
  if (pollInterval) {
    clearInterval(pollInterval);
    pollInterval = null;
  }
  isPolling = false;
}

/**
 * Fetch new tokens from the API
 */
async function pollForNewTokens() {
  try {
    // Get the last block we processed
    const lastBlock = await getLastProcessedBlock();
    
    // Fetch new tokens from API
    const response = await axios.get(config.api.pumpfunUrl, {
      timeout: 10000 // 10 second timeout
    });
    
    if (!response.data || !Array.isArray(response.data)) {
      logWarning('API returned unexpected data format');
      return;
    }
    
    // Filter for tokens newer than last processed block
    const newTokens = response.data.filter(token => token.block > lastBlock);
    
    if (newTokens.length === 0) {
      return; // No new tokens
    }
    
    // Process each new token
    for (const token of newTokens) {
      await processToken(token);
    }
    
    // Update last processed block
    const latestBlock = Math.max(...newTokens.map(t => t.block));
    await updateLastProcessedBlock(latestBlock);
    
  } catch (error) {
    // Handle errors gracefully - don't crash the app
    if (error.code === 'ECONNABORTED') {
      logWarning('API request timed out - will retry');
    } else {
      logError('Error polling API', error);
    }
  }
}

/**
 * Process a single token
 */
async function processToken(token) {
  try {
    // Detect theme based on token name
    const theme = detectTheme(token.name);
    
    // Prepare token data
    const tokenData = {
      mint: token.mint,
      name: token.name,
      symbol: token.symbol,
      creator_address: token.dev, // API calls it "dev", we call it "creator_address"
      theme: theme,
      timestamp: new Date(token.timestamp),
      block_number: token.block
    };
    
    // Display in terminal
    logNewToken(tokenData);
    
    // Save to database (unless in display-only mode)
    if (!config.displayOnly) {
      await saveToken(tokenData);
    }
    
  } catch (error) {
    logError(`Error processing token ${token.mint}`, error);
  }
}

export default { startPolling, stopPolling };
