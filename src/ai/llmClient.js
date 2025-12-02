/**
 * LLM Client - Reusable Ollama wrapper for AI companion
 * Handles all LLM interactions with timeout, error handling, and logging
 */

import config from '../config.js';
import { logInfo, logWarning, logError } from '../utils/logger.js';

class LLMClient {
  constructor() {
    this.url = config.ollama.url;
    this.model = config.ollama.model;
    this.enabled = config.ollama.enabled;
    this.defaultTimeout = 10000; // 10 seconds

    // Usage stats
    this.stats = {
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      totalResponseTime: 0,
      lastError: null
    };

    logInfo(`🤖 LLM Client initialized (model: ${this.model}, enabled: ${this.enabled})`);
  }

  /**
   * Check if LLM is available and enabled
   */
  isAvailable() {
    return this.enabled && this.url && this.model;
  }

  /**
   * Generate a text response from the LLM
   * @param {string} prompt - The full prompt to send
   * @param {Object} options - Optional settings
   * @returns {Object} - { success: boolean, response?: string, error?: string }
   */
  async generateResponse(prompt, options = {}) {
    if (!this.isAvailable()) {
      return { success: false, error: 'LLM not available' };
    }

    const timeout = options.timeout || this.defaultTimeout;
    const startTime = Date.now();
    this.stats.totalCalls++;

    try {
      // Create abort controller for timeout
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      const response = await fetch(`${this.url}/api/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: this.model,
          prompt: prompt,
          stream: false,
          options: {
            temperature: options.temperature || 0.7,
            top_p: options.top_p || 0.9,
            num_predict: options.maxTokens || 500
          }
        }),
        signal: controller.signal
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Ollama API error: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      const responseTime = Date.now() - startTime;

      // Update stats
      this.stats.successfulCalls++;
      this.stats.totalResponseTime += responseTime;

      logInfo(`🤖 LLM response (${responseTime}ms): ${data.response?.substring(0, 50)}...`);

      return {
        success: true,
        response: data.response?.trim() || '',
        responseTime
      };

    } catch (error) {
      const responseTime = Date.now() - startTime;
      this.stats.failedCalls++;
      this.stats.lastError = error.message;

      if (error.name === 'AbortError') {
        logWarning(`🤖 LLM timeout after ${timeout}ms`);
        return { success: false, error: 'Request timed out', responseTime };
      }

      logWarning(`🤖 LLM error: ${error.message}`);
      return { success: false, error: error.message, responseTime };
    }
  }

  /**
   * Generate a JSON response from the LLM
   * @param {string} prompt - The prompt (should ask for JSON output)
   * @param {Object} schema - Optional schema hint (not enforced, just for prompt)
   * @returns {Object} - { success: boolean, data?: Object, error?: string }
   */
  async generateJSON(prompt, schema = null) {
    // Add JSON instruction to prompt
    let jsonPrompt = prompt;
    if (schema) {
      jsonPrompt += `\n\nRespond with valid JSON matching this structure: ${JSON.stringify(schema)}`;
    } else {
      jsonPrompt += '\n\nRespond with valid JSON only, no other text.';
    }

    const result = await this.generateResponse(jsonPrompt, {
      temperature: 0.3, // Lower temperature for more consistent JSON
      maxTokens: 1000
    });

    if (!result.success) {
      return { success: false, error: result.error };
    }

    try {
      // Try to parse JSON directly
      const data = JSON.parse(result.response);
      return { success: true, data };
    } catch (parseError) {
      // Try to extract JSON from response
      const jsonMatch = result.response.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        try {
          const data = JSON.parse(jsonMatch[0]);
          return { success: true, data };
        } catch (e) {
          // Fall through to error
        }
      }

      // Try array format
      const arrayMatch = result.response.match(/\[[\s\S]*\]/);
      if (arrayMatch) {
        try {
          const data = JSON.parse(arrayMatch[0]);
          return { success: true, data };
        } catch (e) {
          // Fall through to error
        }
      }

      logWarning(`🤖 Failed to parse JSON from LLM response`);
      return {
        success: false,
        error: 'Failed to parse JSON response',
        rawResponse: result.response
      };
    }
  }

  /**
   * Get usage statistics
   */
  getStats() {
    const avgResponseTime = this.stats.successfulCalls > 0
      ? Math.round(this.stats.totalResponseTime / this.stats.successfulCalls)
      : 0;

    return {
      ...this.stats,
      avgResponseTime,
      successRate: this.stats.totalCalls > 0
        ? ((this.stats.successfulCalls / this.stats.totalCalls) * 100).toFixed(1) + '%'
        : 'N/A'
    };
  }

  /**
   * Reset statistics
   */
  resetStats() {
    this.stats = {
      totalCalls: 0,
      successfulCalls: 0,
      failedCalls: 0,
      totalResponseTime: 0,
      lastError: null
    };
  }

  /**
   * Test LLM connection
   */
  async testConnection() {
    const result = await this.generateResponse('Say "OK" if you can hear me.', {
      timeout: 5000,
      maxTokens: 10
    });

    return {
      connected: result.success,
      model: this.model,
      responseTime: result.responseTime,
      error: result.error
    };
  }
}

// Export singleton
export const llmClient = new LLMClient();
export default llmClient;
