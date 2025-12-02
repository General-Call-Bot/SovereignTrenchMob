// imageAnalyzer.js - Vision AI for analyzing token images
// Uses Ollama vision models to understand visual meme content

import config from '../../config.js';
import { logError, logInfo, logWarning } from '../../utils/logger.js';

let visionEnabled = false;
let visionModel = 'llava:7b'; // Default vision model

/**
 * Check if vision AI is available
 */
export async function checkVisionAvailable() {
  try {
    // Try to use vision model
    const testPrompt = 'test';
    const response = await fetch(`${config.ollama.url}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: visionModel,
        prompt: testPrompt,
        stream: false,
        keep_alive: "30m" // Keep model loaded for 30 minutes after last use
      })
    });
    
    if (response.ok) {
      visionEnabled = true;
      logInfo(`🎨 Vision AI enabled with model: ${visionModel}`);
      return true;
    }
    
    // Try alternative models
    const alternatives = ['llama3.2-vision:11b', 'llama3.2-vision', 'llava'];
    
    for (const altModel of alternatives) {
      const altResponse = await fetch(`${config.ollama.url}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: altModel,
          prompt: testPrompt,
          stream: false,
          keep_alive: "30m" // Keep model loaded for 30 minutes after last use
        })
      });
      
      if (altResponse.ok) {
        visionModel = altModel;
        visionEnabled = true;
        logInfo(`🎨 Vision AI enabled with model: ${visionModel}`);
        return true;
      }
    }
    
    logWarning('⚠️ No vision model found. Install with: ollama pull llava:7b');
    visionEnabled = false;
    return false;
    
  } catch (error) {
    logWarning(`Vision AI not available: ${error.message}`);
    visionEnabled = false;
    return false;
  }
}

/**
 * Analyze token image using vision AI
 * @param {string} base64Image - Base64 encoded image
 * @param {string} tokenName - Token name for context
 * @returns {Promise<Object>} - Vision analysis result
 */
export async function analyzeTokenImage(base64Image, tokenName = '') {
  if (!base64Image) {
    return {
      hasImage: false,
      description: 'No image available',
      detectedMemes: [],
      visualTheme: null,
      confidence: 0
    };
  }
  
  if (!visionEnabled) {
    await checkVisionAvailable();
    if (!visionEnabled) {
      return {
        hasImage: true,
        description: 'Vision AI not available',
        detectedMemes: [],
        visualTheme: null,
        confidence: 0
      };
    }
  }
  
  try {
    const prompt = buildVisionPrompt(tokenName);
    
    const response = await fetch(`${config.ollama.url}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: visionModel,
        prompt: prompt,
        images: [base64Image],
        stream: false,
        keep_alive: "30m", // Keep model loaded for 30 minutes after last use
        options: {
          temperature: 0.3,
          num_predict: 200
        }
      })
    });
    
    if (!response.ok) {
      throw new Error(`Vision API error: ${response.status}`);
    }
    
    const data = await response.json();
    const analysis = parseVisionResponse(data.response);
    
    return analysis;
    
  } catch (error) {
    logError(`Vision analysis failed: ${error.message}`);
    return {
      hasImage: true,
      description: 'Vision analysis failed',
      detectedMemes: [],
      visualTheme: null,
      confidence: 0
    };
  }
}

/**
 * Build prompt for vision analysis
 */
function buildVisionPrompt(tokenName) {
  return `You are analyzing a cryptocurrency token logo/image for "${tokenName}".

Identify the MEME TYPE based on what you see:

🎯 MEME CATEGORIES:
- PEPE: Green frog, Pepe face, sad/happy frog
- DOGE: Shiba Inu dog, Doge meme, yellow dog
- WOJAK: Wojak face, bald crying man, feels guy
- CAT: Cat images, grumpy cat, cat memes
- ANIME: Anime characters or style
- ROBOT/AI: Robot imagery, tech aesthetic
- FOOD: Food items (pizza, burger, etc)
- WOJAK_FAMILY: Boomer, doomer, bloomer, coomer
- OTHER_ANIMAL: Animals that aren't cats/dogs
- ABSTRACT: Abstract art, patterns, no clear subject
- POLITICAL: Political figures or symbols
- CELEBRITY: Celebrity faces or references

Respond ONLY in this format:
DESCRIPTION: [one sentence about what you see]
MEME_TYPE: [category from above]
CONFIDENCE: [0.0 to 1.0]
VISUAL_ELEMENTS: [comma-separated key elements you see]

Example:
DESCRIPTION: A green frog with a sad expression
MEME_TYPE: PEPE
CONFIDENCE: 0.95
VISUAL_ELEMENTS: green frog, meme face, cartoon style`;
}

/**
 * Parse vision AI response
 */
function parseVisionResponse(responseText) {
  try {
    const lines = responseText.split('\n');
    const result = {
      hasImage: true,
      description: '',
      detectedMemes: [],
      visualTheme: null,
      confidence: 0
    };
    
    for (const line of lines) {
      if (line.startsWith('DESCRIPTION:')) {
        result.description = line.replace('DESCRIPTION:', '').trim();
      } else if (line.startsWith('MEME_TYPE:')) {
        result.visualTheme = line.replace('MEME_TYPE:', '').trim();
      } else if (line.startsWith('CONFIDENCE:')) {
        result.confidence = parseFloat(line.replace('CONFIDENCE:', '').trim());
      } else if (line.startsWith('VISUAL_ELEMENTS:')) {
        const elements = line.replace('VISUAL_ELEMENTS:', '').trim();
        result.detectedMemes = elements.split(',').map(e => e.trim());
      }
    }
    
    return result;
    
  } catch (error) {
    logError('Failed to parse vision response:', error.message);
    return {
      hasImage: true,
      description: 'Parse error',
      detectedMemes: [],
      visualTheme: null,
      confidence: 0
    };
  }
}

/**
 * Check if vision is currently enabled
 */
export function isVisionEnabled() {
  return visionEnabled;
}

/**
 * Get current vision model name
 */
export function getVisionModel() {
  return visionModel;
}

export default { 
  analyzeTokenImage, 
  checkVisionAvailable, 
  isVisionEnabled,
  getVisionModel
};
