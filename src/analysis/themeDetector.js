// themeDetector.js - Intelligent theme detection system
// Uses AI-first approach with dynamic theme discovery, vision analysis, and sub-categories

import config from '../config.js';
import { detectThemeIntelligent, getDiscoveredThemes } from './intelligentThemeAI.js';
import { analyzeTokenImage, checkVisionAvailable } from './vision/imageAnalyzer.js';
import { determineSubCategory, formatThemeDisplay } from './themeHierarchy.js';
import { fetchImageAsBase64 } from '../utils/metadataFetcher.js';
import { logWarning, logInfo } from '../utils/logger.js';
import { trackToken } from './metaTrendDetector.js';

// Check vision availability on startup
let visionChecked = false;

/**
 * Main theme detection - AI-first approach with vision and sub-categories
 * @param {string} tokenName - Token name
 * @param {Object} metadata - Optional metadata with description, symbol, image, social
 * @returns {Promise<Object>} - { theme, subTheme, confidence, reasoning, visionAnalysis, socialScore }
 */
export async function detectTheme(tokenName, metadata = null) {
  // Validate input
  if (!tokenName || typeof tokenName !== 'string') {
    return {
      theme: 'INVALID_INPUT',
      subTheme: null,
      confidence: 0,
      reasoning: 'Invalid token name',
      source: 'validation',
      visionAnalysis: null,
      socialScore: 0
    };
  }
  
  // Check vision availability once
  if (!visionChecked) {
    await checkVisionAvailable();
    visionChecked = true;
  }
  
  // Use AI detection if enabled
  if (config.ollama && config.ollama.enabled) {
    const description = metadata?.description || '';
    const symbol = metadata?.symbol || '';
    const socialScore = metadata?.socialScore || 0;
    const marketSignals = metadata?.marketSignals || null;
    
    // Fetch and analyze image if available
    let visionAnalysis = null;
    if (metadata?.image) {
      const imageBase64 = await fetchImageAsBase64(metadata.image);
      if (imageBase64) {
        visionAnalysis = await analyzeTokenImage(imageBase64, tokenName);
      }
    }
    
    // Get main theme from AI (with vision, social, AND market signals)
    const result = await detectThemeIntelligent(
      tokenName, 
      description, 
      symbol,
      visionAnalysis,
      socialScore,
      marketSignals
    );
    
    // Determine sub-category based on theme and vision
    const subTheme = determineSubCategory(
      result.theme,
      visionAnalysis,
      tokenName,
      description
    );
    
    // Boost confidence if vision and text agree
    let finalConfidence = result.confidence;
    if (visionAnalysis?.visualTheme && visionAnalysis.visualTheme === subTheme) {
      finalConfidence = Math.min(1.0, finalConfidence + 0.1);
    }
    
    // Boost confidence if strong social signals
    if (socialScore >= 80) {
      finalConfidence = Math.min(1.0, finalConfidence + 0.05);
    }
    
    // Track token for meta trend detection (self-learning)
    trackToken({
      name: tokenName,
      symbol: symbol,
      description: description,
      theme: result.theme,
      image_uri: metadata?.image || null
    });
    
    return {
      theme: result.theme,
      subTheme: subTheme,
      confidence: finalConfidence,
      reasoning: result.reasoning,
      source: result.source || 'intelligent_ai_with_vision',
      visionAnalysis: visionAnalysis,
      socialScore: socialScore,
      needsHelp: result.needsHelp,
      uncertaintyReason: result.uncertaintyReason
    };
  }
  
  // Fallback: No AI available
  logWarning('AI detection disabled - using fallback categorization');
  return {
    theme: 'NO_AI',
    subTheme: null,
    confidence: 0.1,
    reasoning: 'AI detection not enabled',
    source: 'fallback',
    visionAnalysis: null,
    socialScore: 0
  };
}

/**
 * Get all dynamically discovered themes
 */
export function getAllThemes() {
  return getDiscoveredThemes().map(t => t.name);
}

/**
 * Synchronous version (not recommended - for backward compatibility)
 */
export function detectThemeSync(tokenName) {
  logWarning('detectThemeSync called - this cannot use AI. Use detectTheme() instead.');
  return 'SYNC_NOT_SUPPORTED';
}
