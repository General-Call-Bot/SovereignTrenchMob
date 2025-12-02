// themeHierarchy.js - Hierarchical theme and sub-category system
// Allows drilling down from broad themes (MEME) to specific types (PEPE_FROG)

/**
 * Theme hierarchy definition
 * Format: { PARENT: [CHILD1, CHILD2, ...] }
 */
export const THEME_HIERARCHY = {
  // MEME is the parent category with many sub-types
  MEME: [
    'PEPE_FROG',
    'DOGE_SHIBA',
    'WOJAK',
    'CAT_MEMES',
    'WOJAK_FAMILY', // boomer, doomer, etc
    'ANIME_MEME',
    'FOOD_MEME',
    'ANIMAL_MEME',
    'ABSTRACT_ART',
    'CELEBRITY',
    'POLITICAL',
    'MEME_OTHER'
  ],
  
  // AI category sub-types
  AI_BOTS: [
    'AI_AGENT',
    'TRADING_BOT',
    'ROBOT',
    'NEURAL_NET',
    'AI_OTHER'
  ],
  
  // DEFI category sub-types
  DEFI: [
    'DEX',
    'LENDING',
    'YIELD_FARM',
    'LIQUIDITY',
    'DEFI_OTHER'
  ],
  
  // Gaming category sub-types
  GAMING: [
    'PLAY_TO_EARN',
    'NFT_GAME',
    'ESPORTS',
    'GAMING_OTHER'
  ]
};

/**
 * Mapping of visual/text cues to sub-categories
 */
export const SUB_CATEGORY_INDICATORS = {
  // MEME sub-categories
  PEPE_FROG: {
    visual: ['green frog', 'pepe', 'sad frog', 'happy frog'],
    keywords: ['pepe', 'frog', 'kermit', 'feels', 'kek']
  },
  DOGE_SHIBA: {
    visual: ['shiba', 'dog', 'yellow dog', 'doge face'],
    keywords: ['doge', 'shiba', 'inu', 'woof', 'doggo']
  },
  WOJAK: {
    visual: ['bald man', 'crying', 'wojak face'],
    keywords: ['wojak', 'feels bad', 'npc', 'chad']
  },
  WOJAK_FAMILY: {
    visual: ['boomer', 'doomer', 'bloomer'],
    keywords: ['boomer', 'doomer', 'bloomer', 'coomer', 'zoomer']
  },
  CAT_MEMES: {
    visual: ['cat', 'kitten', 'grumpy cat'],
    keywords: ['cat', 'kitty', 'meow', 'grumpy', 'nyan']
  },
  ANIME_MEME: {
    visual: ['anime', 'manga', 'japanese animation'],
    keywords: ['anime', 'waifu', 'chan', 'kun', 'senpai']
  },
  FOOD_MEME: {
    visual: ['food', 'pizza', 'burger', 'drink'],
    keywords: ['pizza', 'burger', 'food', 'snack', 'meal']
  },
  ANIMAL_MEME: {
    visual: ['animal', 'creature'],
    keywords: ['animal', 'pet', 'wildlife']
  },
  CELEBRITY: {
    visual: ['celebrity', 'famous person'],
    keywords: ['celebrity', 'star', 'famous']
  },
  POLITICAL: {
    visual: ['politician', 'political figure'],
    keywords: ['maga', 'election', 'political']
  },
  
  // AI sub-categories
  AI_AGENT: {
    keywords: ['agent', 'autonomous', 'ai agent']
  },
  TRADING_BOT: {
    keywords: ['trading bot', 'auto trade', 'bot']
  },
  ROBOT: {
    visual: ['robot', 'mechanical'],
    keywords: ['robot', 'cyborg', 'machine']
  },
  NEURAL_NET: {
    keywords: ['neural', 'network', 'deep learning']
  },
  
  // DEFI sub-categories
  DEX: {
    keywords: ['dex', 'swap', 'exchange', 'raydium', 'uniswap']
  },
  LENDING: {
    keywords: ['lending', 'borrow', 'loan', 'credit']
  },
  YIELD_FARM: {
    keywords: ['yield', 'farm', 'staking', 'rewards']
  },
  LIQUIDITY: {
    keywords: ['liquidity', 'pool', 'lp', 'provide']
  }
};

/**
 * Determine sub-category based on visual and text analysis
 * @param {string} parentTheme - The parent theme (e.g., 'MEME')
 * @param {Object} visionAnalysis - Result from image analysis
 * @param {string} tokenName - Token name
 * @param {string} tokenDescription - Token description
 * @returns {string|null} - Sub-category or null if none fits
 */
export function determineSubCategory(parentTheme, visionAnalysis, tokenName = '', tokenDescription = '') {
  // Check if parent theme has sub-categories
  const subCategories = THEME_HIERARCHY[parentTheme];
  if (!subCategories || subCategories.length === 0) {
    return null;
  }
  
  const combinedText = `${tokenName} ${tokenDescription}`.toLowerCase();
  const visualElements = visionAnalysis?.detectedMemes || [];
  const visualTheme = visionAnalysis?.visualTheme;
  
  // If vision directly identified a sub-category, use it
  if (visualTheme && subCategories.includes(visualTheme)) {
    return visualTheme;
  }
  
  // Score each sub-category
  const scores = {};
  
  for (const subCat of subCategories) {
    const indicators = SUB_CATEGORY_INDICATORS[subCat];
    if (!indicators) continue;
    
    let score = 0;
    
    // Check visual indicators
    if (indicators.visual) {
      for (const visualCue of indicators.visual) {
        // Check if visual cue matches any detected visual element
        for (const element of visualElements) {
          if (element.toLowerCase().includes(visualCue)) {
            score += 3; // Visual matches are high confidence
          }
        }
      }
    }
    
    // Check keyword indicators
    if (indicators.keywords) {
      for (const keyword of indicators.keywords) {
        if (combinedText.includes(keyword)) {
          score += 1;
        }
      }
    }
    
    scores[subCat] = score;
  }
  
  // Find highest scoring sub-category
  const sorted = Object.entries(scores)
    .filter(([_, score]) => score > 0)
    .sort(([_, a], [__, b]) => b - a);
  
  if (sorted.length > 0) {
    return sorted[0][0];
  }
  
  // Default to OTHER variant if exists
  const otherVariant = `${parentTheme}_OTHER`;
  if (subCategories.includes(otherVariant)) {
    return otherVariant;
  }
  
  return null;
}

/**
 * Get all parent themes
 */
export function getParentThemes() {
  return Object.keys(THEME_HIERARCHY);
}

/**
 * Get sub-categories for a parent theme
 */
export function getSubCategories(parentTheme) {
  return THEME_HIERARCHY[parentTheme] || [];
}

/**
 * Check if a theme has sub-categories
 */
export function hasSubCategories(theme) {
  return THEME_HIERARCHY[theme] && THEME_HIERARCHY[theme].length > 0;
}

/**
 * Format theme display with hierarchy
 * @param {string} theme - Main theme
 * @param {string} subTheme - Sub-category
 * @returns {string} - Formatted theme display
 */
export function formatThemeDisplay(theme, subTheme = null) {
  if (subTheme) {
    return `${theme} › ${subTheme}`;
  }
  return theme;
}

export default {
  THEME_HIERARCHY,
  determineSubCategory,
  getParentThemes,
  getSubCategories,
  hasSubCategories,
  formatThemeDisplay
};
