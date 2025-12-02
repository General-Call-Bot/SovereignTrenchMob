// metadataFetcher.js - Fetches and caches token metadata from URIs
// Gets token descriptions, images, and social links to improve theme detection accuracy

import { logError, logWarning, logInfo } from '../utils/logger.js';

// In-memory cache to avoid re-fetching same URIs
const metadataCache = new Map();
const imageCache = new Map(); // Cache for base64 encoded images
const MAX_CACHE_SIZE = 1000;
const FETCH_TIMEOUT = 5000; // 5 seconds

/**
 * Fetch token metadata from URI
 * @param {string} metadataUri - The metadata URI from token
 * @returns {Promise<Object|null>} - Metadata object or null if failed
 */
export async function fetchTokenMetadata(metadataUri) {
  if (!metadataUri) return null;
  
  // Check cache first
  if (metadataCache.has(metadataUri)) {
    return metadataCache.get(metadataUri);
  }
  
  try {
    // Fetch with timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
    
    const response = await fetch(metadataUri, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'PumpTrendAnalyzer/1.0'
      }
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    
    const metadata = await response.json();
    
    // Cache the result
    if (metadataCache.size >= MAX_CACHE_SIZE) {
      // Remove oldest entry if cache is full
      const firstKey = metadataCache.keys().next().value;
      metadataCache.delete(firstKey);
    }
    metadataCache.set(metadataUri, metadata);
    
    return metadata;
    
  } catch (error) {
    if (error.name === 'AbortError') {
      // Timeout - that's ok, just log and return null
      logWarning(`Metadata fetch timeout: ${metadataUri.substring(0, 50)}...`);
    } else {
      // Other error - log but don't crash
      logError(`Failed to fetch metadata: ${error.message}`);
    }
    
    // Cache null result to avoid re-trying failed URIs
    metadataCache.set(metadataUri, null);
    return null;
  }
}

/**
 * Extract useful information from metadata
 * @param {Object} metadata - Raw metadata object
 * @returns {Object} - Cleaned metadata with description, image, etc.
 */
export function extractMetadataInfo(metadata) {
  if (!metadata) return { 
    description: '', 
    twitter: '', 
    telegram: '',
    website: '', 
    image: '',
    socialScore: 0
  };
  
  const extracted = {
    description: metadata.description || metadata.desc || '',
    twitter: metadata.twitter || metadata.twitterUrl || '',
    telegram: metadata.telegram || metadata.telegramUrl || '',
    website: metadata.website || metadata.url || '',
    image: metadata.image || metadata.imageUrl || ''
  };
  
  // Calculate social signal score (0-100)
  extracted.socialScore = calculateSocialScore(extracted);
  
  return extracted;
}

/**
 * Calculate social signal strength score
 * @param {Object} metadata - Extracted metadata
 * @returns {number} - Score from 0-100
 */
function calculateSocialScore(metadata) {
  let score = 0;
  
  // Twitter presence (40 points)
  if (metadata.twitter) {
    score += 40;
    // Bonus if it's a verified Twitter handle format
    if (metadata.twitter.includes('twitter.com/') || metadata.twitter.includes('x.com/')) {
      score += 10;
    }
  }
  
  // Telegram presence (30 points)
  if (metadata.telegram) {
    score += 30;
    // Bonus if it's a proper Telegram link
    if (metadata.telegram.includes('t.me/')) {
      score += 10;
    }
  }
  
  // Website presence (20 points)
  if (metadata.website && metadata.website.startsWith('http')) {
    score += 20;
  }
  
  return Math.min(score, 100);
}

/**
 * Fetch and encode image as base64 for vision AI
 * @param {string} imageUrl - URL of the image
 * @returns {Promise<string|null>} - Base64 encoded image or null
 */
export async function fetchImageAsBase64(imageUrl) {
  if (!imageUrl) return null;
  
  // Check cache first
  if (imageCache.has(imageUrl)) {
    return imageCache.get(imageUrl);
  }
  
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
    
    const response = await fetch(imageUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'PumpTrendAnalyzer/1.0'
      }
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    
    // Get image as buffer
    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    
    // Convert to base64
    const base64 = buffer.toString('base64');
    
    // Cache the result
    if (imageCache.size >= MAX_CACHE_SIZE) {
      const firstKey = imageCache.keys().next().value;
      imageCache.delete(firstKey);
    }
    imageCache.set(imageUrl, base64);
    
    return base64;
    
  } catch (error) {
    if (error.name === 'AbortError') {
      logWarning(`Image fetch timeout: ${imageUrl.substring(0, 50)}...`);
    } else {
      logError(`Failed to fetch image: ${error.message}`);
    }
    
    imageCache.set(imageUrl, null);
    return null;
  }
}

/**
 * Clear the metadata cache (useful for testing)
 */
export function clearMetadataCache() {
  metadataCache.clear();
  imageCache.clear();
}

/**
 * Get cache statistics
 */
export function getCacheStats() {
  return {
    metadataSize: metadataCache.size,
    imageSize: imageCache.size,
    maxSize: MAX_CACHE_SIZE
  };
}
