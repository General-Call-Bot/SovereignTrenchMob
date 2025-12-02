/**
 * Rolling buffer that maintains recent token history for pattern detection
 * Acts as the system's short-term memory of market activity
 */

class PatternBuffer {
  constructor(maxSize = 150) {
    this.maxSize = maxSize;
    this.buffer = [];
    this.lastPatternCheck = Date.now();
  }
  
  /**
   * Add a new token to the buffer
   * Automatically removes oldest tokens when buffer exceeds max size
   */
  addToken(token) {
    const bufferEntry = {
      name: token.name,
      symbol: token.symbol,
      description: token.description || '',
      mintAddress: token.mint_address,
      timestamp: Date.now(),
      creator: token.creator_address
    };
    
    // Add to front of buffer (newest tokens first)
    this.buffer.unshift(bufferEntry);
    
    // Remove oldest tokens if buffer exceeds max size
    if (this.buffer.length > this.maxSize) {
      this.buffer = this.buffer.slice(0, this.maxSize);
    }
    
    return bufferEntry;
  }
  
  /**
   * Get tokens from a specific time window
   * @param minutes - How many minutes back to look
   */
  getRecentTokens(minutes = 30) {
    const cutoffTime = Date.now() - (minutes * 60 * 1000);
    return this.buffer.filter(token => token.timestamp >= cutoffTime);
  }
  
  /**
   * Get buffer contents formatted for AI analysis
   * Returns a text summary suitable for pattern detection prompts
   */
  getBufferForAnalysis() {
    const recentTokens = this.getRecentTokens(30);
    
    if (recentTokens.length === 0) {
      return null;
    }
    
    // Format tokens as a list with timestamps for recency context
    const tokenList = recentTokens.map((token, index) => {
      const minutesAgo = Math.round((Date.now() - token.timestamp) / 60000);
      return `${index + 1}. "${token.name}" (${token.symbol}) - ${minutesAgo}m ago${token.description ? ` - ${token.description.substring(0, 100)}` : ''}`;
    }).join('\n');
    
    return {
      tokenList,
      count: recentTokens.length,
      timeWindowMinutes: 30
    };
  }
  
  /**
   * Check if enough time has passed since last pattern check
   * Prevents checking too frequently
   */
  shouldRunPatternDetection(intervalMinutes = 3) {
    const timeSinceLastCheck = Date.now() - this.lastPatternCheck;
    const intervalMs = intervalMinutes * 60 * 1000;
    return timeSinceLastCheck >= intervalMs;
  }
  
  /**
   * Mark that pattern detection just ran
   */
  markPatternCheckComplete() {
    this.lastPatternCheck = Date.now();
  }
  
  /**
   * Get buffer statistics for debugging
   */
  getStats() {
    const recent5min = this.getRecentTokens(5).length;
    const recent30min = this.getRecentTokens(30).length;
    
    return {
      totalBuffered: this.buffer.length,
      last5minutes: recent5min,
      last30minutes: recent30min,
      oldestTokenAge: this.buffer.length > 0 ? 
        Math.round((Date.now() - this.buffer[this.buffer.length - 1].timestamp) / 60000) : 0
    };
  }
}

// Export singleton instance
const patternBuffer = new PatternBuffer(150);
export default patternBuffer;
