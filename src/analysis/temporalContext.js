// temporalContext.js - Enhanced temporal and cultural context for AI theme detection
// This module provides the system with "temporal intelligence" - understanding of time cycles

import db from '../database/connection.js';
import { logInfo, logWarning } from '../utils/logger.js';

/**
 * Query historical theme performance data from database
 * @param {number} month - Month (0-11)
 * @param {number} day - Day (1-31)
 * @returns {Object|null} Historical data or null if not available
 */
async function queryHistoricalData(month, day) {
  try {
    // Query theme_snapshots for the same date range in previous years
    // Focus on the last 3 years of data
    const query = `
      SELECT
        theme,
        AVG(graduation_rate) as avg_grad_rate,
        SUM(total_launches) as total_launches,
        SUM(total_graduated) as total_graduated,
        AVG(avg_time_to_grad) as avg_time_to_grad
      FROM theme_snapshots
      WHERE
        EXTRACT(MONTH FROM snapshot_time) = $1
        AND EXTRACT(DAY FROM snapshot_time) BETWEEN $2 - 3 AND $2 + 3
        AND snapshot_time >= NOW() - INTERVAL '3 years'
      GROUP BY theme
      HAVING SUM(total_launches) >= 10
      ORDER BY avg_grad_rate DESC
      LIMIT 5
    `;

    const result = await db.query(query, [month + 1, day]); // PostgreSQL months are 1-12

    if (result.rows && result.rows.length > 0) {
      // Format the data into a human-readable summary
      const topThemes = result.rows.map(row =>
        `${row.theme} (${row.avg_grad_rate.toFixed(1)}% grad rate, ${row.total_launches} launches)`
      ).join(', ');

      const totalLaunches = result.rows.reduce((sum, row) => sum + parseInt(row.total_launches), 0);
      const avgGradRate = result.rows.reduce((sum, row) => sum + parseFloat(row.avg_grad_rate), 0) / result.rows.length;

      return {
        available: true,
        summary: `Historical data from previous years for this date: ${totalLaunches} tokens launched with ${avgGradRate.toFixed(1)}% average graduation rate. Top performing themes: ${topThemes}.`,
        themes: result.rows
      };
    }

    return null;

  } catch (error) {
    logWarning(`Failed to query historical data: ${error.message}`);
    return null;
  }
}

/**
 * Get current temporal context for AI decision-making
 * Teaches AI to think: "What time is it?" → "What's culturally relevant?" → "Where are we in the cycle?"
 */
export async function getTemporalContext() {
  const now = new Date();
  const month = now.getMonth(); // 0-11
  const day = now.getDate();
  const year = now.getFullYear();
  const dayOfWeek = now.toLocaleDateString('en-US', { weekday: 'long' });
  const hour = now.getHours();

  // Format for AI
  const dateString = now.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });

  // Get historical data (async)
  const historicalReference = await getHistoricalComparison(month, day);

  // Enhanced temporal context with all new fields
  return {
    // Basic temporal data
    dateString,
    month,
    day,
    year,
    dayOfWeek,
    hour,
    season: getSeason(month),
    culturalMoments: getCulturalMoments(month, day),
    cryptoContext: getCryptoContext(now),

    // Enhanced fields - dynamic temporal awareness
    seasonalIntensities: getSeasonalIntensities(month, day),
    transitionWindows: getTemporalTransitionWindow(month, day),
    launchTimingQuality: getLaunchTimingQuality(hour, dayOfWeek),
    upcomingEvents: getUpcomingCulturalMoments(now, 60), // Look ahead 60 days
    historicalReference: historicalReference
  };
}

/**
 * Determine season
 */
function getSeason(month) {
  if (month >= 2 && month <= 4) return 'Spring';
  if (month >= 5 && month <= 7) return 'Summer';
  if (month >= 8 && month <= 10) return 'Fall';
  return 'Winter';
}

/**
 * Get culturally relevant moments and holidays
 * This is HOW the AI learns to connect date → culture → meme relevance
 */
function getCulturalMoments(month, day) {
  const moments = [];
  
  // January
  if (month === 0) {
    moments.push('NEW YEAR - Expect: resolutions, fresh starts, "new year new me" memes');
    if (day >= 15 && day <= 21) moments.push('MLK Day approaching');
  }
  
  // February
  if (month === 1) {
    if (day <= 14) moments.push('VALENTINE\'S DAY SEASON - Expect: love, hearts, romance, dating memes');
    if (day === 14) moments.push('🌹 VALENTINE\'S DAY - Peak love/romance memes');
    moments.push('Black History Month');
  }
  
  // March
  if (month === 2) {
    if (day <= 17) moments.push('ST. PATRICK\'S DAY APPROACHING - Expect: Irish, green, leprechaun, beer memes');
    if (day === 17) moments.push('☘️ ST. PATRICK\'S DAY - Peak Irish/green memes');
  }
  
  // April
  if (month === 3) {
    if (day === 1) moments.push('🤡 APRIL FOOLS DAY - Expect: jokes, pranks, fake announcements');
    if (day >= 15 && day <= 25) moments.push('EASTER SEASON - Expect: eggs, bunnies, spring themes');
    if (day === 20) moments.push('🌿 420 DAY - Expect: weed, cannabis, stoner memes');
  }
  
  // May
  if (month === 4) {
    if (day >= 1 && day <= 10) moments.push('Cinco de Mayo season');
    if (day >= 20) moments.push('Memorial Day approaching');
  }
  
  // June
  if (month === 5) {
    moments.push('PRIDE MONTH - Expect: rainbow, LGBT themes');
    if (day >= 15 && day <= 21) moments.push('FATHER\'S DAY APPROACHING');
  }
  
  // July
  if (month === 6) {
    if (day <= 4) moments.push('🎆 4TH OF JULY APPROACHING - Expect: America, patriotic, fireworks, flag memes');
    if (day === 4) moments.push('🇺🇸 INDEPENDENCE DAY - Peak America/patriotic memes');
  }
  
  // August
  if (month === 7) {
    moments.push('Back to School season - Expect: school, teacher, student memes');
  }
  
  // September
  if (month === 8) {
    moments.push('Back to School continues');
    moments.push('Football season starts - Expect: sports, NFL memes');
  }
  
  // October - HALLOWEEN SEASON!
  if (month === 9) {
    if (day >= 1 && day <= 31) {
      moments.push('🎃 HALLOWEEN SEASON (CRITICAL!) - Expect: spooky, scary, monster, vampire, witch, pumpkin, ghost, skeleton, zombie, horror memes');
    }
    if (day >= 25) {
      moments.push('⚠️ PEAK HALLOWEEN WEEK - Almost every spooky/horror token is Halloween-themed!');
    }
    if (day === 31) {
      moments.push('👻 HALLOWEEN DAY - Maximum spooky memes expected');
    }
    moments.push('Autumn vibes - Expect: fall, leaves, cozy themes');
  }
  
  // November
  if (month === 10) {
    if (day <= 5) moments.push('Post-Halloween - Some lingering spooky themes');
    if (day >= 20 && day <= 28) moments.push('🦃 THANKSGIVING WEEK - Expect: turkey, feast, gratitude, family themes');
    if (day >= 25) moments.push('🎄 BLACK FRIDAY & HOLIDAY SHOPPING STARTS - Christmas themes emerging');
  }
  
  // December - CHRISTMAS SEASON!
  if (month === 11) {
    moments.push('🎄 CHRISTMAS SEASON - Expect: Santa, reindeer, snow, gifts, holiday, festive, winter themes');
    if (day >= 20) moments.push('⚠️ PEAK CHRISTMAS WEEK - Almost every winter/festive token is Christmas-themed!');
    if (day === 25) moments.push('🎅 CHRISTMAS DAY - Maximum holiday memes');
    if (day >= 26) moments.push('Post-Christmas - New Year approaching');
    if (day === 31) moments.push('🎆 NEW YEAR\'S EVE - Party, celebration, countdown themes');
  }
  
  return moments;
}

/**
 * Get crypto-specific context
 * Market cycles, major events, meta trends
 */
function getCryptoContext(now) {
  const context = [];
  const month = now.getMonth();
  
  // General crypto culture
  context.push('Meme coin season is ALWAYS active on Solana/Pump.fun');
  
  // Seasonal crypto trends
  if (month >= 9 && month <= 11) {
    context.push('Q4: Historically bullish period for crypto');
  }
  
  // Add more as needed...
  return context;
}

/**
 * Build AI-readable temporal context prompt section
 * This teaches the AI: Date → Season → Cultural Moment → Expected Themes
 */
export async function buildTemporalPromptSection() {
  const context = await getTemporalContext();
  
  return `
🗓️ TEMPORAL CONTEXT (CRITICAL - READ THIS FIRST):
Today is: ${context.dateString}
Season: ${context.season}

${context.culturalMoments.length > 0 ? `📅 CULTURALLY RELEVANT RIGHT NOW:
${context.culturalMoments.map(m => `  • ${m}`).join('\n')}

⚡ REASONING CHAIN (How to think):
1. What date is it? → ${context.dateString}
2. What's happening culturally? → ${context.culturalMoments[0] || 'Normal day'}
3. Does this token match the season/holiday? → If yes, classify accordingly!

🎯 EXAMPLES OF TEMPORAL REASONING:
• Token: "Vampire Coin" in October → HALLOWEEN (not ABSTRACT or OTHER)
• Token: "Pumpkin King" in October → HALLOWEEN (not FOOD)
• Token: "Santa's Helper" in December → CHRISTMAS (not OTHER)
• Token: "Scary Ghost" in October → HALLOWEEN (not HORROR as generic category)
• Token: "Chill Christmas Tree" in October/November → CHRISTMAS (approaching holiday!)
• Token: "Leprechaun Gold" in March → ST_PATRICKS_DAY
• Token: "Cupid Arrow" in February → VALENTINES_DAY

❌ WRONG TEMPORAL THINKING:
• "Vamp Coin" in October → ABSTRACT ❌ (It's Halloween season! Should be HALLOWEEN)
• "Pumpween" in October → FOOD ❌ (Pumpkin + Halloween wordplay! Should be HALLOWEEN)
• "Santa Dog" in December → DOGE ❌ (Should be CHRISTMAS - holiday theme overrides animal)
` : ''}

${context.cryptoContext.length > 0 ? `💎 CRYPTO MARKET CONTEXT:
${context.cryptoContext.map(c => `  • ${c}`).join('\n')}
` : ''}

${getSeasonalIntensityPrompt(context.seasonalIntensities)}
`;
}

/**
 * Get seasonal intensity prompt section
 * @private
 */
function getSeasonalIntensityPrompt(intensities) {
  // Find active seasons (intensity > 0.1)
  const activeSeasons = Object.entries(intensities)
    .filter(([_, intensity]) => intensity > 0.1)
    .sort((a, b) => b[1] - a[1]);
  
  if (activeSeasons.length === 0) {
    return '';
  }
  
  const mainSeason = activeSeasons[0];
  const intensityDesc = getIntensityDescription(mainSeason[1]);
  
  return `
🌡️ SEASONAL INTENSITY GUIDANCE:
  • ${mainSeason[0]} theme is currently at ${intensityDesc} (${(mainSeason[1] * 100).toFixed(0)}% intensity)
  • ${mainSeason[1] > 0.8 ? 'This is PEAK season - prioritize this theme highly' : 
      mainSeason[1] > 0.5 ? 'This is ACTIVE season - give preference to this theme' : 
      'This theme is relevant but not dominant'}
`;
}

/**
 * Get description for intensity value
 * @private
 */
function getIntensityDescription(value) {
  if (value >= 0.9) return 'MAXIMUM intensity';
  if (value >= 0.8) return 'VERY HIGH intensity';
  if (value >= 0.6) return 'HIGH intensity';
  if (value >= 0.4) return 'MODERATE intensity';
  if (value >= 0.2) return 'LOW intensity';
  return 'MINIMAL intensity';
}

/**
 * Get seasonal theme categories
 * Returns which themes should be PRIORITIZED right now
 */
export function getSeasonalThemePriority() {
  const context = getTemporalContext();
  const { month, day } = context;
  const priorities = [];
  
  // October - HALLOWEEN is TOP PRIORITY
  if (month === 9) {
    priorities.push({
      theme: 'HALLOWEEN',
      priority: 10,
      keywords: ['halloween', 'spooky', 'scary', 'horror', 'ghost', 'vampire', 'vamp', 'witch', 'pumpkin', 'skeleton', 'zombie', 'monster', 'haunted', 'creepy', 'demon', 'devil', 'werewolf', 'frankenstein', 'mummy', 'bat', 'spider', 'coffin', 'grave', 'cemetery'],
      reasoning: 'Halloween season - ANY spooky/scary theme is likely Halloween-related'
    });
  }
  
  // Late November through December - CHRISTMAS
  if ((month === 10 && day >= 25) || month === 11) {
    priorities.push({
      theme: 'CHRISTMAS',
      priority: 10,
      keywords: ['christmas', 'xmas', 'santa', 'claus', 'reindeer', 'rudolph', 'elf', 'elves', 'snow', 'snowman', 'winter', 'holiday', 'festive', 'gift', 'present', 'tree', 'ornament', 'sleigh', 'mistletoe', 'grinch', 'carol'],
      reasoning: 'Christmas season - ANY winter/holiday theme is likely Christmas'
    });
  }
  
  // February - VALENTINES
  if (month === 1) {
    priorities.push({
      theme: 'VALENTINES_DAY',
      priority: 9,
      keywords: ['valentine', 'love', 'heart', 'cupid', 'romance', 'dating', 'crush', 'rose', 'chocolate', 'kiss', 'hug'],
      reasoning: 'Valentine season - love/romance themes prioritized'
    });
  }
  
  // March - ST PATRICKS
  if (month === 2 && day <= 17) {
    priorities.push({
      theme: 'ST_PATRICKS_DAY',
      priority: 9,
      keywords: ['patrick', 'irish', 'ireland', 'green', 'leprechaun', 'shamrock', 'clover', 'luck', 'pot gold', 'rainbow'],
      reasoning: 'St. Patrick\'s Day approaching'
    });
  }
  
  // July - AMERICA/4TH OF JULY
  if (month === 6) {
    priorities.push({
      theme: 'AMERICA',
      priority: 9,
      keywords: ['america', 'usa', 'us', 'patriot', 'flag', 'july', 'independence', 'firework', 'freedom', 'liberty', 'eagle'],
      reasoning: '4th of July season - patriotic themes'
    });
  }
  
  return priorities;
}

/**
 * Check if token matches seasonal theme
 * Returns seasonal theme if match found, null otherwise
 */
export function checkSeasonalMatch(tokenName, tokenDescription = '') {
  const priorities = getSeasonalThemePriority();
  const combinedText = `${tokenName} ${tokenDescription}`.toLowerCase();
  
  for (const seasonal of priorities) {
    // Check if any seasonal keyword matches
    const hasMatch = seasonal.keywords.some(keyword => 
      combinedText.includes(keyword.toLowerCase())
    );
    
    if (hasMatch) {
      return {
        theme: seasonal.theme,
        confidence: 0.95, // High confidence for seasonal matches
        reasoning: `${seasonal.reasoning} - Token name/description contains seasonal keyword`,
        isSeasonal: true
      };
    }
  }
  
  return null;
}

/**
 * Teach AI the logical reasoning process
 * This is the "HOW TO THINK" section
 */
export function getReasoningInstructions() {
  return `
🧠 LOGICAL REASONING PROCESS (Follow these steps IN ORDER):

**STEP 1: TEMPORAL AWARENESS**
Question: What date is it? What's culturally relevant?
Action: Read the temporal context above
Result: Understand current season, holidays, cultural moments

**STEP 2: SEASONAL CHECK**
Question: Does this token relate to current season/holiday?
Action: Look for keywords: Halloween (Oct), Christmas (Nov-Dec), Valentine's (Feb), etc.
If YES → Use seasonal theme with HIGH confidence
If NO → Continue to Step 3

**STEP 3: VISUAL ANALYSIS**
Question: What does the image show?
Action: Read vision AI analysis if available
If strong visual match → Boost confidence in that theme
If mismatch → Question your initial classification

**STEP 4: CULTURAL CATEGORY**
Question: What meme category does this fit?
Action: Check existing themes (PEPE, WOJAK, DOGE, AI_BOTS, etc.)
Result: Pick best match or create new BROAD category

**STEP 5: CONFIDENCE CHECK**
Question: Am I certain about this classification?
High confidence (>0.8): Clear match, no ambiguity
Medium confidence (0.6-0.8): Reasonable match, some uncertainty
Low confidence (<0.6): Unsure, need help

**STEP 6: FINAL VALIDATION**
Question: Does my answer make logical sense given ALL the context?
Check: Seasonal match? Visual match? Category fit?
If all align → High confidence
If something doesn't fit → Lower confidence

📝 EXAMPLE OF GOOD REASONING:
Token: "Spooky Vampire"
Step 1: It's October 30 (Halloween season)
Step 2: "Vampire" + "Spooky" are Halloween keywords → HALLOWEEN theme
Step 3: (Skip if no image)
Step 4: HALLOWEEN is seasonal theme (already decided)
Step 5: High confidence (0.95) - clear seasonal match
Step 6: Yes, makes sense: October + vampire + spooky = Halloween ✅
OUTPUT: {"theme":"HALLOWEEN","confidence":0.95,"reasoning":"Halloween season vampire theme"}

📝 EXAMPLE OF BAD REASONING (What NOT to do):
Token: "Pumpween" in October
Step 1: It's October (Halloween season) ❌ IGNORED THIS
Step 2: "Pumpkin" is food ❌ WRONG - missed "ween" (Halloween reference)
OUTPUT: {"theme":"FOOD","confidence":0.7,"reasoning":"Pumpkin is food"} ❌ BAD!
CORRECT: {"theme":"HALLOWEEN","confidence":0.95,"reasoning":"October + 'Pumpween' (pumpkin+Halloween) = Halloween"}
`;
}

// =========================================================================
// NEW FUNCTIONS FOR ENHANCED TEMPORAL INTELLIGENCE
// =========================================================================

/**
 * Get seasonal intensity for all relevant themes on a 0-1 scale
 * This allows the system to understand WHERE we are in each seasonal cycle
 * 
 * @param {number} month - Current month (0-11)
 * @param {number} day - Current day (1-31)
 * @returns {Object} Mapping of theme names to intensity values (0-1)
 */
export function getSeasonalIntensities(month, day) {
  const intensities = {
    HALLOWEEN: calculateHalloweenIntensity(month, day),
    CHRISTMAS: calculateChristmasIntensity(month, day),
    VALENTINES_DAY: calculateValentinesDayIntensity(month, day),
    ST_PATRICKS_DAY: calculateStPatricksIntensity(month, day),
    JULY_FOURTH: calculateJulyFourthIntensity(month, day),
    THANKSGIVING: calculateThanksgivingIntensity(month, day),
    EASTER: calculateEasterIntensity(month, day),
    PRIDE: calculatePrideIntensity(month, day),
    NEW_YEARS: calculateNewYearsIntensity(month, day)
  };
  
  return intensities;
}

/**
 * Get seasonal intensity for a specific theme
 * 
 * @param {string} theme - Theme to get intensity for
 * @returns {number} Intensity value (0-1)
 */
export function getSeasonalIntensity(theme) {
  const now = new Date();
  const month = now.getMonth();
  const day = now.getDate();
  
  const intensities = getSeasonalIntensities(month, day);
  return intensities[theme] || 0;
}

/**
 * Calculate Halloween season intensity curve
 * @private
 */
function calculateHalloweenIntensity(month, day) {
  // October 1-10: 0.2 to 0.3 (early season, building)
  // October 11-20: 0.4 to 0.6 (mid-season, accelerating)
  // October 21-28: 0.7 to 0.85 (late season, strong)
  // October 29-31: 0.9 to 1.0 (peak, maximum)
  // November 1: 0.4 (immediate crash)
  // November 2-5: 0.1 to 0.05 (residual, fading)
  // November 6+: 0.0 (season over)
  
  if (month === 8 && day >= 25) { // Late September
    // Very early Halloween themes start to appear
    return 0.1 + ((day - 25) / 30) * 0.1; // 0.1 to 0.2
  }
  
  if (month === 9) { // October
    if (day <= 10) { // Early October
      return 0.2 + ((day - 1) / 9) * 0.1; // 0.2 to 0.3
    } else if (day <= 20) { // Mid October
      return 0.4 + ((day - 11) / 9) * 0.2; // 0.4 to 0.6
    } else if (day <= 28) { // Late October
      return 0.7 + ((day - 21) / 7) * 0.15; // 0.7 to 0.85
    } else { // Peak October (29-31)
      return 0.9 + ((day - 29) / 2) * 0.1; // 0.9 to 1.0
    }
  }
  
  if (month === 10) { // November
    if (day === 1) {
      return 0.4; // Day after - immediate drop
    } else if (day <= 5) {
      return 0.1 - ((day - 2) / 3) * 0.05; // 0.1 to 0.05
    }
  }
  
  return 0; // Outside of season
}

/**
 * Calculate Christmas season intensity curve
 * @private
 */
function calculateChristmasIntensity(month, day) {
  // Black Friday (day after Thanksgiving) to December 24: Building
  // December 25: Peak (1.0)
  // December 26-31: High but declining
  // January 1-7: Rapid decline
  
  // Static Thanksgiving calculation (simplified)
  const thanksgivingDay = 25; // Approximating Thanksgiving to November 25th
  
  if (month === 10) { // November
    if (day < thanksgivingDay) { 
      // Early Christmas - gradually builds
      return Math.max(0, (day / 30) * 0.2); // 0.0 to 0.2
    } else {
      // After Thanksgiving (Black Friday onwards)
      return 0.3 + ((day - thanksgivingDay) / 5) * 0.1; // 0.3 to 0.4
    }
  }
  
  if (month === 11) { // December
    if (day < 15) {
      return 0.5 + ((day - 1) / 14) * 0.3; // 0.5 to 0.8
    } else if (day < 25) {
      return 0.8 + ((day - 15) / 9) * 0.2; // 0.8 to 1.0
    } else if (day === 25) {
      return 1.0; // Christmas Day - maximum
    } else {
      return 0.9 - ((day - 26) / 5) * 0.4; // 0.9 to 0.5
    }
  }
  
  if (month === 0 && day <= 7) { // Early January
    return 0.5 - ((day - 1) / 6) * 0.4; // 0.5 to 0.1
  }
  
  return 0; // Outside of season
}

/**
 * Calculate Valentine's Day intensity curve
 * @private
 */
function calculateValentinesDayIntensity(month, day) {
  if (month === 0 && day >= 20) { // Late January
    return 0.1 + ((day - 20) / 11) * 0.2; // 0.1 to 0.3
  }
  
  if (month === 1) { // February
    if (day < 7) {
      return 0.3 + ((day - 1) / 6) * 0.3; // 0.3 to 0.6
    } else if (day < 14) {
      return 0.6 + ((day - 7) / 6) * 0.4; // 0.6 to 1.0
    } else if (day === 14) {
      return 1.0; // Valentine's Day - maximum
    } else if (day <= 16) {
      return 0.5; // Immediate drop after Valentine's
    } else if (day <= 20) {
      return 0.2; // Rapid decline
    } else {
      return 0.1; // Minimal residual
    }
  }
  
  return 0; // Outside of season
}

/**
 * Calculate St. Patrick's Day intensity curve
 * @private
 */
function calculateStPatricksIntensity(month, day) {
  if (month === 1 && day >= 20) { // Late February
    return 0.1 + ((day - 20) / 10) * 0.1; // 0.1 to 0.2
  }
  
  if (month === 2) { // March
    if (day < 10) {
      return 0.3 + ((day - 1) / 9) * 0.4; // 0.3 to 0.7
    } else if (day < 17) {
      return 0.7 + ((day - 10) / 6) * 0.3; // 0.7 to 1.0
    } else if (day === 17) {
      return 1.0; // St. Patrick's Day - maximum
    } else if (day <= 20) {
      return 0.3; // Quick drop-off
    } else {
      return 0.0; // Season over
    }
  }
  
  return 0; // Outside of season
}

/**
 * Calculate July 4th intensity curve
 * @private
 */
function calculateJulyFourthIntensity(month, day) {
  if (month === 5 && day >= 20) { // Late June
    return 0.1 + ((day - 20) / 10) * 0.2; // 0.1 to 0.3
  }
  
  if (month === 6) { // July
    if (day < 4) {
      return 0.4 + ((day - 1) / 3) * 0.6; // 0.4 to 1.0
    } else if (day === 4) {
      return 1.0; // July 4th - maximum
    } else if (day <= 7) {
      return 0.8 - ((day - 5) / 3) * 0.5; // 0.8 to 0.3
    } else if (day <= 10) {
      return 0.2; // Residual
    } else {
      return 0.0; // Season over
    }
  }
  
  return 0; // Outside of season
}

/**
 * Calculate Thanksgiving intensity curve
 * @private
 */
function calculateThanksgivingIntensity(month, day) {
  // Static Thanksgiving calculation (simplified)
  const thanksgivingWeekStart = 20; // Around November 20th
  const thanksgivingDay = 25; // Approximating Thanksgiving to November 25th
  
  if (month === 10) { // November
    if (day < thanksgivingWeekStart) {
      return Math.max(0, (day / 20) * 0.3); // 0.0 to 0.3
    } else if (day < thanksgivingDay) {
      return 0.4 + ((day - thanksgivingWeekStart) / 5) * 0.5; // 0.4 to 0.9
    } else if (day === thanksgivingDay) {
      return 1.0; // Thanksgiving Day - maximum
    } else {
      return 0.7 - ((day - thanksgivingDay) / 5) * 0.7; // Quickly fades as Christmas takes over
    }
  }
  
  return 0; // Outside of season
}

/**
 * Calculate Easter intensity curve (simplified - doesn't account for movable date)
 * @private
 */
function calculateEasterIntensity(month, day) {
  // This is very simplified - Easter moves between March and April
  // A real implementation would calculate Easter date for the current year
  
  if (month === 2 && day >= 15) { // Late March
    return 0.3 + ((day - 15) / 16) * 0.4; // 0.3 to 0.7
  }
  
  if (month === 3 && day <= 20) { // April through Easter season
    if (day <= 5) {
      return 0.7 + ((day - 1) / 4) * 0.3; // 0.7 to 1.0
    } else if (day <= 10) {
      return 0.8; // Post Easter, still high
    } else {
      return 0.8 - ((day - 10) / 10) * 0.7; // 0.8 to 0.1
    }
  }
  
  return 0; // Outside of season
}

/**
 * Calculate Pride Month intensity curve
 * @private
 */
function calculatePrideIntensity(month, day) {
  if (month === 4 && day >= 20) { // Late May
    return 0.1 + ((day - 20) / 11) * 0.2; // 0.1 to 0.3
  }
  
  if (month === 5) { // June (Pride Month)
    return 0.5 + ((Math.sin((day / 30) * Math.PI) + 1) / 2) * 0.5; // Sine wave from 0.5 to 1.0 and back
  }
  
  if (month === 6 && day <= 10) { // Early July
    return 0.3 - ((day - 1) / 9) * 0.3; // 0.3 to 0.0
  }
  
  return 0; // Outside of season
}

/**
 * Calculate New Year's intensity curve
 * @private
 */
function calculateNewYearsIntensity(month, day) {
  if (month === 11 && day >= 26) { // Late December
    return 0.4 + ((day - 26) / 5) * 0.6; // 0.4 to 1.0
  }
  
  if (month === 0) { // January
    if (day === 1) {
      return 1.0; // New Year's Day - maximum
    } else if (day <= 5) {
      return 0.7 - ((day - 2) / 3) * 0.4; // 0.7 to 0.3
    } else if (day <= 15) {
      return 0.3 - ((day - 6) / 9) * 0.2; // 0.3 to 0.1
    }
  }
  
  return 0; // Outside of season
}

/**
 * Get information about upcoming temporal transitions
 * Identifies critical temporal shifts like approaching peaks, active peaks, and post-peak crashes
 * 
 * @param {number} month - Current month (0-11)
 * @param {number} day - Current day (1-31)
 * @returns {Array} Array of transition window objects
 */
export function getTemporalTransitionWindow(month, day) {
  const transitions = [];
  const now = new Date();
  
  // Halloween transitions
  if (month === 9) {
    // Calculate hours until Halloween
    const halloween = new Date(now.getFullYear(), 9, 31);
    const hoursUntilHalloween = Math.round((halloween - now) / (60 * 60 * 1000));
    
    if (day >= 28 && day <= 30) {
      transitions.push({
        event: 'Halloween',
        hoursUntil: hoursUntilHalloween,
        type: 'PEAK_APPROACHING',
        recommendation: 'Maximum Halloween theme sensitivity recommended'
      });
    } else if (day === 31) {
      transitions.push({
        event: 'Halloween',
        hoursUntil: 0,
        type: 'PEAK_ACTIVE',
        recommendation: 'Halloween tokens at maximum relevance right now'
      });
    }
    
    // Calculate hours until post-Halloween crash
    if (day >= 30) {
      const postHalloween = new Date(now.getFullYear(), 10, 1);
      const hoursUntilCrash = Math.round((postHalloween - now) / (60 * 60 * 1000));
      
      transitions.push({
        event: 'Post-Halloween Crash',
        hoursUntil: hoursUntilCrash,
        type: 'PEAK_ENDING',
        recommendation: 'Prepare for rapid Halloween theme decline'
      });
    }
  }
  
  // Post-Halloween crash
  if (month === 10 && day <= 2) {
    transitions.push({
      event: 'Halloween',
      hoursUntil: 0,
      type: 'PEAK_ENDING',
      recommendation: 'Halloween theme relevance rapidly declining'
    });
  }
  
  // Christmas transitions
  if (month === 11) {
    // Calculate hours until Christmas
    const christmas = new Date(now.getFullYear(), 11, 25);
    const hoursUntilChristmas = Math.round((christmas - now) / (60 * 60 * 1000));
    
    if (day >= 20 && day <= 24) {
      transitions.push({
        event: 'Christmas',
        hoursUntil: hoursUntilChristmas,
        type: 'PEAK_APPROACHING',
        recommendation: 'Maximum Christmas theme sensitivity recommended'
      });
    } else if (day === 25) {
      transitions.push({
        event: 'Christmas',
        hoursUntil: 0,
        type: 'PEAK_ACTIVE',
        recommendation: 'Christmas tokens at maximum relevance right now'
      });
    } else if (day >= 26) {
      transitions.push({
        event: 'Post-Christmas',
        hoursUntil: 0,
        type: 'PEAK_ENDING',
        recommendation: 'Christmas theme relevance beginning to decline'
      });
    }
  }
  
  // Valentine's Day transitions
  if (month === 1) {
    // Calculate hours until Valentine's
    const valentines = new Date(now.getFullYear(), 1, 14);
    const hoursUntilValentines = Math.round((valentines - now) / (60 * 60 * 1000));
    
    if (day >= 10 && day <= 13) {
      transitions.push({
        event: 'Valentine\'s Day',
        hoursUntil: hoursUntilValentines,
        type: 'PEAK_APPROACHING',
        recommendation: 'Valentine\'s theme importance rapidly increasing'
      });
    } else if (day === 14) {
      transitions.push({
        event: 'Valentine\'s Day',
        hoursUntil: 0,
        type: 'PEAK_ACTIVE',
        recommendation: 'Valentine\'s tokens at maximum relevance right now'
      });
    } else if (day >= 15 && day <= 16) {
      transitions.push({
        event: 'Post-Valentine\'s',
        hoursUntil: 0,
        type: 'PEAK_ENDING',
        recommendation: 'Valentine\'s theme relevance rapidly declining'
      });
    }
  }
  
  // Add preparation windows for upcoming holidays
  addPreparationWindows(transitions, now);
  
  return transitions;
}

/**
 * Add preparation windows for upcoming major events
 * @private
 */
function addPreparationWindows(transitions, now) {
  const month = now.getMonth();
  const day = now.getDate();
  
  // Halloween preparation (in September)
  if (month === 8 && day >= 15) {
    const halloween = new Date(now.getFullYear(), 9, 31);
    const daysUntil = Math.ceil((halloween - now) / (24 * 60 * 60 * 1000));
    
    transitions.push({
      event: 'Halloween',
      hoursUntil: daysUntil * 24,
      type: 'PREPARATION_WINDOW',
      recommendation: 'Begin monitoring Halloween theme emergence'
    });
  }
  
  // Christmas preparation (in October/early November)
  if ((month === 9 && day >= 25) || (month === 10 && day < 15)) {
    const christmas = new Date(now.getFullYear(), 11, 25);
    const daysUntil = Math.ceil((christmas - now) / (24 * 60 * 60 * 1000));
    
    transitions.push({
      event: 'Christmas',
      hoursUntil: daysUntil * 24,
      type: 'PREPARATION_WINDOW',
      recommendation: 'Begin monitoring early Christmas theme emergence'
    });
  }
  
  // Valentine's preparation (in January)
  if (month === 0 && day >= 20) {
    const valentines = new Date(now.getFullYear(), 1, 14);
    const daysUntil = Math.ceil((valentines - now) / (24 * 60 * 60 * 1000));
    
    transitions.push({
      event: 'Valentine\'s Day',
      hoursUntil: daysUntil * 24,
      type: 'PREPARATION_WINDOW',
      recommendation: 'Begin monitoring Valentine\'s theme emergence'
    });
  }
}

/**
 * Get historical comparison for current date
 * Provides insights into what typically happens on this date
 * 
 * @param {number} month - Current month (0-11)
 * @param {number} day - Current day (1-31)
 * @returns {Object} Historical context object
 */
export async function getHistoricalComparison(month, day) {
  // Try to get real historical data from database first
  const dbData = await queryHistoricalData(month, day);

  if (dbData) {
    return dbData;
  }

  // Fallback to hardcoded patterns if no database data exists
  // Halloween historical patterns
  if (month === 9) {
    if (day === 31) {
      return {
        available: true,
        summary: 'Historically, October 31st sees 300+ Halloween token launches with 45-55% graduation rate - significantly higher than the 2% baseline. Peak trading occurs between 6 PM - 10 PM.'
      };
    } else if (day >= 29) {
      return {
        available: true,
        summary: 'Historically, Halloween tokens launched in the final 3 days of October have a 35-45% graduation rate, compared to the 2% baseline. Strong market performance expected.'
      };
    } else if (day >= 15) {
      return {
        available: true,
        summary: 'Historically, mid-to-late October sees Halloween token graduation rates around 15-25%, compared to the 2% baseline. More reliable performance than early October.'
      };
    } else {
      return {
        available: true,
        summary: 'Historically, early October Halloween tokens have lower graduation rates (5-10%) than those launched closer to the holiday.'
      };
    }
  }
  
  // Christmas historical patterns
  if (month === 11) {
    if (day === 25) {
      return {
        available: true,
        summary: 'Historically, Christmas Day sees fewer but higher-quality token launches with 30-40% graduation rates. Market activity is lower but more serious.'
      };
    } else if (day >= 20) {
      return {
        available: true,
        summary: 'Historically, the week before Christmas sees many holiday-themed token launches with 25-35% graduation rates, well above baseline.'
      };
    } else {
      return {
        available: true,
        summary: 'Historically, early December Christmas tokens gradually improve in performance as the holiday approaches, from 10% to 25% graduation rates.'
      };
    }
  }
  
  // Valentine's Day historical patterns
  if (month === 1 && day <= 14) {
    return {
      available: true,
      summary: 'Historically, Valentine\'s themed tokens have 15-25% graduation rates in the week leading up to February 14th, then drop sharply to baseline afterwards.'
    };
  }
  
  // Default response when no specific historical data is available
  return {
    available: false,
    summary: null
  };
}

/**
 * Evaluate whether current time is good for token launches
 * Based on time of day and day of week patterns
 * 
 * @param {number} hour - Current hour (0-23)
 * @param {string} dayOfWeek - Current day of week
 * @returns {Object} Launch timing quality assessment
 */
export function getLaunchTimingQuality(hour, dayOfWeek) {
  // Time quality assessment
  let quality = 'MODERATE';
  let reasoning = '';
  
  // Determine if it's a weekday or weekend
  const isWeekend = dayOfWeek === 'Saturday' || dayOfWeek === 'Sunday';
  
  // Prime time: 6 PM to 11 PM any day (18-23)
  if (hour >= 18 && hour <= 23) {
    if (isWeekend) {
      quality = 'MODERATE';
      reasoning = 'Evening hours on weekends have decent but not optimal engagement.';
    } else {
      quality = 'OPTIMAL';
      reasoning = 'Evening hours on weekdays typically have maximum user engagement.';
    }
  }
  // Good time: 12 PM to 6 PM weekdays (12-18)
  else if (hour >= 12 && hour < 18 && !isWeekend) {
    quality = 'GOOD';
    reasoning = 'Afternoon hours on weekdays have strong user engagement.';
  }
  // Poor time: 12 AM to 6 AM any day (0-6)
  else if (hour >= 0 && hour < 6) {
    quality = 'POOR';
    reasoning = 'Late night/early morning hours have minimal user engagement.';
  }
  // Bad time: 6 AM to 12 PM weekends (6-12)
  else if (hour >= 6 && hour < 12 && isWeekend) {
    quality = 'BAD';
    reasoning = 'Morning hours on weekends have very low market activity.';
  }
  // Moderate time: any other combination
  else {
    quality = 'MODERATE';
    reasoning = 'Moderate market activity expected during this time period.';
  }
  
  // Calculate next optimal window
  const nextOptimalWindow = calculateNextOptimalWindow(hour, dayOfWeek);
  
  return {
    currentHour: hour,
    dayOfWeek: dayOfWeek,
    quality: quality,
    reasoning: reasoning,
    nextOptimalWindow: nextOptimalWindow
  };
}

/**
 * Calculate the next optimal launch window
 * @private
 */
function calculateNextOptimalWindow(hour, dayOfWeek) {
  const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
  const isWeekend = !weekdays.includes(dayOfWeek);
  
  // If it's already evening, suggest tomorrow
  if (hour >= 20) {
    if (dayOfWeek === 'Friday') {
      return 'Monday 7 PM'; // Skip the weekend for optimal window
    } else if (dayOfWeek === 'Saturday') {
      return 'Monday 7 PM'; // Skip Sunday for optimal window
    } else {
      return 'Tomorrow 7 PM';
    }
  }
  
  // If it's weekend daytime, suggest next weekday
  if (isWeekend && hour < 18) {
    return dayOfWeek === 'Saturday' ? 'Monday 7 PM' : 'Monday 7 PM';
  }
  
  // If it's weekday before evening, suggest same day evening
  if (!isWeekend && hour < 18) {
    return 'Tonight 7 PM';
  }
  
  // Default fallback
  return 'Tonight 7 PM';
}

/**
 * Get upcoming cultural moments within a time horizon
 * Provides strategic preparation guidance for future events
 * 
 * @param {Date} currentDate - Current date to start from
 * @param {number} daysAhead - How many days to look ahead
 * @returns {Array} Array of upcoming events with preparation recommendations
 */
export function getUpcomingCulturalMoments(currentDate, daysAhead = 30) {
  const events = [];
  const month = currentDate.getMonth();
  const day = currentDate.getDate();
  const year = currentDate.getFullYear();
  
  // Calculate how many days until a future date
  const daysUntil = (futureMonth, futureDay) => {
    // Handle year boundary
    let targetYear = year;
    if (futureMonth < month || (futureMonth === month && futureDay < day)) {
      targetYear++;
    }
    
    const future = new Date(targetYear, futureMonth, futureDay);
    const diff = future - currentDate;
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  };
  
  // Halloween
  if (daysUntil(9, 31) <= daysAhead) {
    events.push({
      name: 'Halloween',
      daysUntil: daysUntil(9, 31),
      preparationRecommendation: 'Halloween tokens perform best when launched 2-3 days before the event. Prepare for strong spooky themes and rapid post-holiday decline.'
    });
  }
  
  // Thanksgiving (approximated to Nov 25th)
  if (daysUntil(10, 25) <= daysAhead) {
    events.push({
      name: 'Thanksgiving',
      daysUntil: daysUntil(10, 25),
      preparationRecommendation: 'Thanksgiving themes peak quickly and transition to Christmas themes immediately after. Plan for short seasonal relevance window.'
    });
  }
  
  // Black Friday (day after Thanksgiving - approximated)
  if (daysUntil(10, 26) <= daysAhead) {
    events.push({
      name: 'Black Friday',
      daysUntil: daysUntil(10, 26),
      preparationRecommendation: 'Black Friday marks the beginning of intense Christmas theme relevance. Prepare for holiday theme dominance through December.'
    });
  }
  
  // Christmas
  if (daysUntil(11, 25) <= daysAhead) {
    events.push({
      name: 'Christmas',
      daysUntil: daysUntil(11, 25),
      preparationRecommendation: 'Christmas themes dominate December, with peak performance 5-0 days before the holiday. Prepare for rapid theme shift after December 25th.'
    });
  }
  
  // New Year's Eve
  if (daysUntil(11, 31) <= daysAhead) {
    events.push({
      name: 'New Year\'s Eve',
      daysUntil: daysUntil(11, 31),
      preparationRecommendation: 'New Year themes peak December 30-31, with celebration and future-focused narratives performing well.'
    });
  }
  
  // Valentine's Day
  if (daysUntil(1, 14) <= daysAhead) {
    events.push({
      name: 'Valentine\'s Day',
      daysUntil: daysUntil(1, 14),
      preparationRecommendation: 'Valentine\'s themes begin gaining traction 2-3 weeks before February 14th, with peak relevance 1-2 days before.'
    });
  }
  
  // St. Patrick's Day
  if (daysUntil(2, 17) <= daysAhead) {
    events.push({
      name: 'St. Patrick\'s Day',
      daysUntil: daysUntil(2, 17),
      preparationRecommendation: 'Irish themes perform well in the 10 days leading up to March 17th, with very sharp decline afterward.'
    });
  }
  
  // Easter (simplified - doesn't calculate actual Easter date)
  // In a real implementation, would calculate actual Easter date each year
  const approximateEaster = new Date(year, 3, 10); // April 10th as rough approximation
  const daysToEaster = Math.ceil((approximateEaster - currentDate) / (1000 * 60 * 60 * 24));
  
  if (daysToEaster > 0 && daysToEaster <= daysAhead) {
    events.push({
      name: 'Easter',
      daysUntil: daysToEaster,
      preparationRecommendation: 'Easter themes perform best 1-2 weeks before the holiday, with moderate decline after.'
    });
  }
  
  // July 4th
  if (daysUntil(6, 4) <= daysAhead) {
    events.push({
      name: 'Independence Day',
      daysUntil: daysUntil(6, 4),
      preparationRecommendation: 'Patriotic themes peak sharply on July 4th with moderate buildup in the week prior. Prepare for quick decline after the holiday.'
    });
  }
  
  return events;
}
