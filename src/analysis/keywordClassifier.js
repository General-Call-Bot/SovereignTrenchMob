// keywordClassifier.js - Fast keyword-based theme detection
// Handles 90% of tokens instantly without AI

import { logInfo } from '../utils/logger.js';
import { getSeasonalThemePriority } from './temporalContext.js';
import { CUSTOM_THEMES } from './customThemePatterns.js';

/**
 * Theme patterns with keywords and context rules
 */
const THEME_PATTERNS = {
  // Seasonal themes (highest priority)
  HALLOWEEN: {
    priority: 10,
    seasonal: true,
    months: [9], // October only
    keywords: [
      'halloween', 'spooky', 'scary', 'horror', 'ghost', 'vampire', 'vamp',
      'witch', 'pumpkin', 'skeleton', 'zombie', 'monster', 'haunted',
      'creepy', 'demon', 'devil', 'werewolf', 'frankenstein', 'mummy',
      'bat', 'spider', 'coffin', 'grave', 'cemetery', 'boo', 'trick',
      'treat', 'candy', 'costume', 'jack-o-lantern', 'undead', 'ghoul'
    ],
    confidence: 0.95
  },

  CHRISTMAS: {
    priority: 10,
    seasonal: true,
    months: [10, 11], // November, December
    keywords: [
      'christmas', 'xmas', 'santa', 'claus', 'reindeer', 'rudolph',
      'elf', 'elves', 'snow', 'snowman', 'winter', 'holiday', 'festive',
      'gift', 'present', 'tree', 'ornament', 'sleigh', 'mistletoe',
      'grinch', 'carol', 'jingle', 'bells', 'noel', 'advent'
    ],
    confidence: 0.95
  },

  VALENTINES_DAY: {
    priority: 9,
    seasonal: true,
    months: [1], // February
    keywords: [
      'valentine', 'love', 'heart', 'cupid', 'romance', 'dating',
      'crush', 'rose', 'chocolate', 'kiss', 'hug', 'sweetheart'
    ],
    confidence: 0.93
  },

  // Meme categories
  PEPE: {
    priority: 8,
    keywords: [
      'pepe', 'frog', 'kek', 'feels', 'feelsgood', 'feelsbad', 'pepega',
      'monkas', 'sadge', 'copium', 'hopium', 'rare pepe', 'smug'
    ],
    confidence: 0.95
  },

  WOJAK: {
    priority: 8,
    keywords: [
      'wojak', 'doomer', 'bloomer', 'coomer', 'boomer', 'zoomer',
      'soyjak', 'npc', 'chad', 'virgin', 'yes chad', 'nordic'
    ],
    confidence: 0.95
  },

  DOGE: {
    priority: 8,
    keywords: [
      'doge', 'shiba', 'shib', 'inu', 'dog coin', 'dogecoin', 'wow',
      'much', 'very', 'such'
    ],
    confidence: 0.95
  },

  CATS: {
    priority: 7,
    keywords: [
      'cat', 'kitty', 'kitten', 'meow', 'pussy', 'feline', 'grumpy cat',
      'nyan', 'purr', 'whisker', 'paw'
    ],
    confidence: 0.92
  },

  // AI & Tech
  AI_BOTS: {
    priority: 8,
    keywords: [
      'ai', 'gpt', 'chatgpt', 'bot', 'robot', 'agent', 'neural',
      'llm', 'machine learning', 'deep learning', 'artificial',
      'automation', 'algorithm', 'model', 'anthropic', 'openai',
      'claude', 'gemini', 'copilot', 'assistant'
    ],
    confidence: 0.93
  },

  // Degen trading culture  
  DEGEN: {
    priority: 7,
    keywords: [
      'ape', 'moon', 'pump', '100x', '1000x', 'diamond hands',
      'paper hands', 'hodl', 'wagmi', 'ngmi', 'gm', 'lfg',
      'to the moon', 'degen', 'yolo', 'fomo', 'rekt', 'bagholder'
    ],
    confidence: 0.90
  },

  // People & Politics
  TRUMP: {
    priority: 8,
    keywords: [
      'trump', 'donald', 'maga', 'america first', 'covfefe',
      'orange man', 'president trump', 'make america'
    ],
    confidence: 0.95
  },

  ELON: {
    priority: 8,
    keywords: [
      'elon', 'musk', 'tesla', 'spacex', 'mars', 'starship',
      'boring', 'neuralink', 'x.com', 'paypal mafia'
    ],
    confidence: 0.95
  },

  // Explicit content
  DICK_JOKES: {
    priority: 9,
    keywords: [
      'dick', 'cock', 'penis', 'schlong', 'dong', 'pp', 'wiener',
      'peen', 'meat', 'shaft', 'balls', 'nuts', 'testicle',
      'boner', 'hard', 'erect', 'cum', 'jizz', 'load'
    ],
    confidence: 0.95
  },

  // Pattern-based themes
  JUSTICE_FOR: {
    priority: 8,
    patterns: [
      /^justice\s+for\s+/i,
      /justice4/i,
      /\bjustice\s+\w+/i
    ],
    keywords: ['justice for', 'justice4', '#justice'],
    confidence: 0.92,
    description: 'Tokens advocating justice for a person or cause'
  },

  // Other categories
  FOOD: {
    priority: 6,
    keywords: [
      'pizza', 'burger', 'taco', 'sushi', 'ramen', 'noodle',
      'chicken', 'beef', 'bacon', 'cheese', 'bread', 'cake',
      'cookie', 'donut', 'ice cream', 'candy', 'snack'
    ],
    confidence: 0.88
  },

  GAMING: {
    priority: 7,
    keywords: [
      'game', 'gamer', 'gaming', 'esports', 'stream', 'twitch',
      'console', 'xbox', 'playstation', 'nintendo', 'mario',
      'zelda', 'pokemon', 'fortnite', 'minecraft', 'roblox'
    ],
    confidence: 0.90
  },

  ANIME: {
    priority: 7,
    keywords: [
      'anime', 'manga', 'otaku', 'weeaboo', 'weeb', 'kawaii',
      'chan', 'kun', 'san', 'senpai', 'naruto', 'goku',
      'one piece', 'attack on titan', 'demon slayer'
    ],
    confidence: 0.92
  },

  MONEY: {
    priority: 6,
    keywords: [
      'cash', 'dollar', 'money', 'rich', 'wealth', 'millionaire',
      'billionaire', 'bank', 'vault', 'gold', 'silver', 'treasure'
    ],
    confidence: 0.88
  }
};

// Load custom user-defined patterns
for (const [themeName, themeConfig] of Object.entries(CUSTOM_THEMES)) {
  if (themeConfig.enabled) {
    THEME_PATTERNS[themeName] = {
      priority: 7,
      keywords: themeConfig.keywords || [],
      patterns: themeConfig.patterns || null,
      confidence: themeConfig.confidence || 0.90,
      custom: true,
      description: themeConfig.description
    };
    logInfo(`✅ Loaded custom theme: ${themeName}`);
  }
}

/**
 * Classify token using keyword matching
 * Returns theme or null if no match
 */
export function classifyByKeywords(tokenName, tokenDescription = '', tokenSymbol = '') {
  const combinedText = `${tokenName} ${tokenDescription} ${tokenSymbol}`.toLowerCase();
  const currentMonth = new Date().getMonth();
  
  let bestMatch = null;
  let highestScore = 0;

  // Check each theme
  for (const [themeName, themeConfig] of Object.entries(THEME_PATTERNS)) {
    let score = 0;
    let matchedKeywords = [];

    // Skip seasonal themes if not in season
    if (themeConfig.seasonal && !themeConfig.months.includes(currentMonth)) {
      continue;
    }

    // Check regex patterns first (for JUSTICE_FOR type patterns)
    if (themeConfig.patterns) {
      for (const pattern of themeConfig.patterns) {
        if (pattern.test(tokenName) || pattern.test(tokenDescription)) {
          score += themeConfig.priority * 2; // Pattern match gets double weight
          matchedKeywords.push('pattern_match');
          break;
        }
      }
    }

    // Check keywords
    if (themeConfig.keywords) {
      for (const keyword of themeConfig.keywords) {
        if (combinedText.includes(keyword.toLowerCase())) {
          score += themeConfig.priority;
          matchedKeywords.push(keyword);
        }
      }
    }

    // If we have matches and this is better than previous best
    if (score > highestScore && matchedKeywords.length > 0) {
      highestScore = score;
      bestMatch = {
        theme: themeName,
        confidence: themeConfig.confidence,
        reasoning: `Matched keywords: ${matchedKeywords.slice(0, 3).join(', ')}`,
        matchedKeywords: matchedKeywords,
        score: score,
        source: 'keyword_classifier'
      };
    }
  }

  if (bestMatch) {
    logInfo(`🎯 KEYWORD MATCH: "${tokenName}" → ${bestMatch.theme} (${(bestMatch.confidence * 100).toFixed(0)}% confidence, score: ${bestMatch.score})`);
  }

  return bestMatch;
}

/**
 * Add custom keyword pattern (for user-defined themes)
 */
export function addCustomPattern(themeName, keywords, patterns = null, confidence = 0.90) {
  THEME_PATTERNS[themeName] = {
    priority: 7,
    keywords: keywords,
    patterns: patterns,
    confidence: confidence,
    custom: true
  };
  
  logInfo(`✅ Added custom pattern: ${themeName} with ${keywords.length} keywords`);
}

/**
 * Get statistics about keyword classifier performance
 */
export function getKeywordClassifierStats() {
  const totalThemes = Object.keys(THEME_PATTERNS).length;
  const totalKeywords = Object.values(THEME_PATTERNS)
    .reduce((sum, theme) => sum + (theme.keywords?.length || 0), 0);
  
  return {
    totalThemes,
    totalKeywords,
    themes: Object.keys(THEME_PATTERNS),
    seasonal: Object.entries(THEME_PATTERNS)
      .filter(([_, config]) => config.seasonal)
      .map(([name]) => name)
  };
}
