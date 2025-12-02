// customThemePatterns.js - User-defined theme patterns
// Add your own patterns here without modifying core code!

/**
 * HOW TO ADD CUSTOM THEMES:
 * 
 * 1. Choose a theme name (UPPERCASE_WITH_UNDERSCORES)
 * 2. Add keywords that should trigger this theme
 * 3. Optionally add regex patterns for complex matching
 * 4. Set confidence (0.0 to 1.0)
 * 
 * The system will automatically use these patterns!
 */

export const CUSTOM_THEMES = {
  
  // Example: Justice For pattern
  JUSTICE_FOR: {
    enabled: true,
    keywords: [
      'justice for',
      'justice4',
      '#justice',
      'free',
      'release'
    ],
    patterns: [
      /^justice\s+for\s+\w+/i,      // "Justice for [Name]"
      /justice4\w+/i,               // "Justice4Eric"
      /free\s+\w+\s+(now|today)/i   // "Free Eric Now"
    ],
    confidence: 0.92,
    description: 'Tokens advocating justice for a person or cause'
  },

  // Add more custom themes below:
  
  /*
  MY_CUSTOM_THEME: {
    enabled: true,
    keywords: ['word1', 'word2', 'phrase here'],
    patterns: [
      /regex_pattern/i  // Optional
    ],
    confidence: 0.90,
    description: 'What this theme represents'
  },
  */

};

/**
 * HOW TO USE:
 * 
 * 1. Edit this file to add new themes
 * 2. Save the file
 * 3. Restart your analyzer
 * 4. New patterns will be automatically loaded!
 * 
 * NO CODE CHANGES NEEDED - just edit this file!
 */
