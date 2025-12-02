/**
 * Candle Aggregator - Builds OHLCV candles from raw trade data
 * Used by the price chart to aggregate real-time trades into candle format
 */

class CandleAggregator {
  constructor(intervalMs = 60000) {
    this.interval = intervalMs;
    this.candles = [];
    this.currentCandle = null;
  }

  /**
   * Add a trade and update/create candles
   * @param {number} price - Trade price in USD
   * @param {number} timestamp - Trade timestamp in milliseconds
   * @param {number} volume - Trade volume (optional)
   * @returns {object|null} - Current candle if updated
   */
  addTrade(price, timestamp, volume = 0) {
    // Calculate candle time bucket (in seconds for Lightweight Charts)
    const candleTime = Math.floor(timestamp / this.interval) * this.interval / 1000;

    if (!this.currentCandle || this.currentCandle.time !== candleTime) {
      // Start new candle
      if (this.currentCandle) {
        this.candles.push(this.currentCandle);
        // Keep only last 200 candles to prevent memory bloat
        if (this.candles.length > 200) {
          this.candles.shift();
        }
      }
      this.currentCandle = {
        time: candleTime,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: volume
      };
    } else {
      // Update current candle
      this.currentCandle.high = Math.max(this.currentCandle.high, price);
      this.currentCandle.low = Math.min(this.currentCandle.low, price);
      this.currentCandle.close = price;
      this.currentCandle.volume += volume;
    }

    return this.currentCandle;
  }

  /**
   * Get all candles including current
   * @returns {array} - Array of candle objects
   */
  getAllCandles() {
    return [...this.candles, this.currentCandle].filter(Boolean);
  }

  /**
   * Get only completed candles (excluding current)
   * @returns {array} - Array of completed candle objects
   */
  getCompletedCandles() {
    return [...this.candles];
  }

  /**
   * Clear all candle data
   */
  clear() {
    this.candles = [];
    this.currentCandle = null;
  }

  /**
   * Set new interval and clear existing data
   * @param {number} intervalMs - New interval in milliseconds
   */
  setInterval(intervalMs) {
    this.interval = intervalMs;
    this.clear();
  }

  /**
   * Get the current candle (in progress)
   * @returns {object|null} - Current candle or null
   */
  getCurrentCandle() {
    return this.currentCandle;
  }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = CandleAggregator;
}
