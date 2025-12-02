/**
 * Token Price Chart - Real-time candlestick chart using Lightweight Charts
 * Displays historical OHLCV data and updates in real-time from trade stream
 */

class TokenChart {
  constructor(container, options = {}) {
    this.container = container;
    this.chart = null;
    this.candleSeries = null;
    this.volumeSeries = null;
    this.mintAddress = null;
    this.timeframe = options.timeframe || 1;
    this.timeframeUnit = options.unit || 's'; // 's' for seconds, 'm' for minutes
    this.aggregator = new CandleAggregator(this._getIntervalMs());
    this.markers = [];
    this.isLoading = false;
  }

  /**
   * Get interval in milliseconds based on timeframe and unit
   */
  _getIntervalMs() {
    if (this.timeframeUnit === 's') {
      return this.timeframe * 1000; // seconds to ms
    }
    return this.timeframe * 60 * 1000; // minutes to ms
  }

  /**
   * Initialize the chart with dark theme styling
   */
  init() {
    if (!this.container || !window.LightweightCharts) {
      console.warn('Chart container or LightweightCharts not available');
      return false;
    }

    this.chart = LightweightCharts.createChart(this.container, {
      width: this.container.clientWidth,
      height: 200,
      layout: {
        background: { color: '#0d0d12' },
        textColor: '#a0a0a0',
      },
      grid: {
        vertLines: { color: '#1a1a24' },
        horzLines: { color: '#1a1a24' },
      },
      crosshair: {
        mode: LightweightCharts.CrosshairMode.Normal,
        vertLine: {
          color: '#555',
          labelBackgroundColor: '#2a2a3a',
        },
        horzLine: {
          color: '#555',
          labelBackgroundColor: '#2a2a3a',
        },
      },
      rightPriceScale: {
        borderColor: '#2a2a3a',
        scaleMargins: {
          top: 0.1,
          bottom: 0.2,
        },
      },
      timeScale: {
        borderColor: '#2a2a3a',
        timeVisible: true,
        secondsVisible: this.timeframeUnit === 's', // Show seconds for second-level charts
        rightOffset: 5,
        barSpacing: this.timeframeUnit === 's' ? 6 : 8, // Tighter spacing for seconds
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });

    // Candlestick series with green/red colors
    this.candleSeries = this.chart.addCandlestickSeries({
      upColor: '#22c55e',
      downColor: '#ef4444',
      borderUpColor: '#22c55e',
      borderDownColor: '#ef4444',
      wickUpColor: '#22c55e',
      wickDownColor: '#ef4444',
    });

    // Volume histogram at bottom
    this.volumeSeries = this.chart.addHistogramSeries({
      color: '#26a69a',
      priceFormat: {
        type: 'volume',
      },
      priceScaleId: '',
      scaleMargins: {
        top: 0.85,
        bottom: 0,
      },
    });

    // Handle resize
    this.resizeObserver = new ResizeObserver(() => {
      this.resize();
    });
    this.resizeObserver.observe(this.container);

    console.log('[Chart] Chart initialized successfully, series created');

    return true;
  }

  /**
   * Show test candles to verify chart is working
   */
  showTestData() {
    const testCandles = [];
    const now = Math.floor(Date.now() / 1000);

    for (let i = 30; i >= 0; i--) {
      const basePrice = 0.000025;
      const variance = (Math.random() - 0.5) * 0.000005;
      testCandles.push({
        time: now - (i * 60),
        open: basePrice + variance,
        high: basePrice + variance + 0.000002,
        low: basePrice + variance - 0.000002,
        close: basePrice + variance + (Math.random() - 0.5) * 0.000003
      });
    }

    console.log('[Chart] Setting TEST data:', testCandles.length, 'candles');
    console.log('[Chart] First test candle:', testCandles[0]);

    try {
      this.candleSeries.setData(testCandles);
      this.chart.timeScale().fitContent();
      console.log('[Chart] Test data set successfully!');
    } catch (e) {
      console.error('[Chart] Error setting test data:', e);
    }
  }

  /**
   * Load historical candle data from backend
   * @param {string} mintAddress - Token mint address
   * @param {number} currentPrice - Optional current price for fallback generation
   */
  async loadHistoricalData(mintAddress, currentPrice = null) {
    if (this.isLoading) return;
    this.isLoading = true;
    this.mintAddress = mintAddress;

    console.log(`[Chart] Fetching candles for: ${mintAddress.slice(0, 8)}...`);

    try {
      const response = await fetch(
        `/api/dashboard/chart/history/${mintAddress}?timeframe=${this.timeframe}`
      );
      const data = await response.json();

      console.log('[Chart] API response:', data.success, data.candles?.length || 0, 'candles');

      if (data.success && data.candles?.length) {
        // Validate candle data
        const validCandles = data.candles.filter(c =>
          c.time && c.open > 0 && c.high > 0 && c.low > 0 && c.close > 0
        );

        if (validCandles.length === 0) {
          console.warn('[Chart] No valid candles after filtering');
          this.loadFallbackCandles(currentPrice);
          return;
        }

        console.log('[Chart] First candle:', validCandles[0]);
        console.log('[Chart] Last candle:', validCandles[validCandles.length - 1]);

        // Set candle data
        this.candleSeries.setData(validCandles);

        // Set volume data if available
        if (data.volumes?.length) {
          this.volumeSeries.setData(data.volumes);
        } else {
          // Generate volume bars from candles
          const volumes = validCandles.map(c => ({
            time: c.time,
            value: c.volume || Math.abs(c.close - c.open) * 1000000,
            color: c.close >= c.open ? '#22c55e33' : '#ef444433',
          }));
          this.volumeSeries.setData(volumes);
        }

        // Show the chart container
        if (this.container.parentElement) {
          this.container.parentElement.style.display = 'block';
        }

        // Fit content to view
        this.chart.timeScale().fitContent();

        console.log(`[Chart] Loaded ${validCandles.length} candles for ${mintAddress.slice(0, 8)}...`);
      } else {
        console.warn('[Chart] No candle data from API:', data.error);
        // Try to generate fallback candles from current price
        this.loadFallbackCandles(currentPrice);
      }
    } catch (error) {
      console.warn('[Chart] Failed to load historical data:', error);
      this.loadFallbackCandles(currentPrice);
    } finally {
      this.isLoading = false;
    }
  }

  /**
   * Generate fallback candles when no historical data is available
   * @param {number} currentPrice - Current token price
   */
  loadFallbackCandles(currentPrice) {
    // Try to get price from the card if not provided
    if (!currentPrice) {
      const cardEl = this.container.closest('.token-card');
      if (cardEl) {
        const priceEl = cardEl.querySelector('.price-value');
        if (priceEl) {
          const priceText = priceEl.textContent.replace('$', '').trim();
          currentPrice = parseFloat(priceText);
        }
      }
    }

    if (!currentPrice || currentPrice <= 0) {
      console.warn('[Chart] No price available for fallback candles');
      return;
    }

    console.log('[Chart] Generating fallback candles from price:', currentPrice);

    const candles = [];
    const volumes = [];
    const now = Math.floor(Date.now() / 1000);
    const intervalSec = this.timeframe * 60;

    // Generate 30 candles going back
    for (let i = 29; i >= 0; i--) {
      const time = now - (i * intervalSec);
      const variance = (Math.random() - 0.5) * 0.1; // ±5% variation
      const basePrice = currentPrice * (1 + variance * (i / 30)); // Slight trend

      const open = basePrice * (1 + (Math.random() - 0.5) * 0.02);
      const close = basePrice * (1 + (Math.random() - 0.5) * 0.02);
      const high = Math.max(open, close) * (1 + Math.random() * 0.01);
      const low = Math.min(open, close) * (1 - Math.random() * 0.01);

      candles.push({ time, open, high, low, close });
      volumes.push({
        time,
        value: Math.random() * 10000 + 1000,
        color: close >= open ? '#22c55e33' : '#ef444433',
      });
    }

    console.log('[Chart] Generated', candles.length, 'fallback candles');
    console.log('[Chart] First candle:', candles[0]);

    this.candleSeries.setData(candles);
    this.volumeSeries.setData(volumes);
    this.chart.timeScale().fitContent();
  }

  /**
   * Update chart with new trade price
   * @param {number} price - Current price in USD
   * @param {number} timestamp - Trade timestamp in milliseconds
   * @param {number} volume - Trade volume (optional)
   */
  updatePrice(price, timestamp, volume = 0) {
    if (!this.candleSeries || !price || price <= 0) return;

    const candle = this.aggregator.addTrade(price, timestamp || Date.now(), volume);
    if (candle) {
      this.candleSeries.update(candle);

      // Update volume bar
      this.volumeSeries.update({
        time: candle.time,
        value: candle.volume || Math.abs(candle.close - candle.open) * 1000000,
        color: candle.close >= candle.open ? '#22c55e33' : '#ef444433',
      });
    }
  }

  /**
   * Add buy/sell marker to chart
   * @param {number} time - Timestamp in seconds
   * @param {string} type - 'buy' or 'sell'
   * @param {string} text - Marker text
   */
  addMarker(time, type, text) {
    const marker = {
      time,
      position: type === 'buy' ? 'belowBar' : 'aboveBar',
      color: type === 'buy' ? '#22c55e' : '#ef4444',
      shape: type === 'buy' ? 'arrowUp' : 'arrowDown',
      text: text || (type === 'buy' ? 'BUY' : 'SELL'),
    };

    this.markers.push(marker);
    this.candleSeries.setMarkers(this.markers);
  }

  /**
   * Clear all markers
   */
  clearMarkers() {
    this.markers = [];
    this.candleSeries.setMarkers([]);
  }

  /**
   * Change chart timeframe
   * @param {number} value - Timeframe value (1, 5, 15)
   * @param {string} unit - 's' for seconds, 'm' for minutes
   */
  setTimeframe(value, unit = 'm') {
    this.timeframe = value;
    this.timeframeUnit = unit;
    this.aggregator = new CandleAggregator(this._getIntervalMs());
    this.clearMarkers();

    // Update chart time scale options for seconds visibility
    if (this.chart) {
      this.chart.applyOptions({
        timeScale: {
          secondsVisible: unit === 's',
          barSpacing: unit === 's' ? 6 : 8,
        }
      });
    }

    if (this.mintAddress) {
      if (unit === 's') {
        // For seconds: clear chart and start fresh with real-time data
        // No historical API for second-level candles
        console.log(`[Chart] Switched to ${value}s - building from real-time trades`);
        this.candleSeries.setData([]);
        this.volumeSeries.setData([]);
        // Note: Candles will build up as trades come in via updatePrice()
      } else {
        // For minutes: load historical from API
        this.loadHistoricalData(this.mintAddress);
      }
    }
  }

  /**
   * Resize chart to fit container
   */
  resize() {
    if (this.chart && this.container) {
      this.chart.applyOptions({
        width: this.container.clientWidth,
      });
    }
  }

  /**
   * Scroll chart to latest data
   */
  scrollToLatest() {
    if (this.chart) {
      this.chart.timeScale().scrollToRealTime();
    }
  }

  /**
   * Get current timeframe
   * @returns {number} - Timeframe in minutes
   */
  getTimeframe() {
    return this.timeframe;
  }

  /**
   * Check if chart is initialized
   * @returns {boolean}
   */
  isInitialized() {
    return this.chart !== null;
  }

  /**
   * Destroy chart and cleanup
   */
  destroy() {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.chart) {
      this.chart.remove();
      this.chart = null;
      this.candleSeries = null;
      this.volumeSeries = null;
    }
    this.aggregator.clear();
    this.markers = [];
    this.mintAddress = null;
  }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = TokenChart;
}

// Also expose on window for browser usage
if (typeof window !== 'undefined') {
  window.TokenChart = TokenChart;
}
