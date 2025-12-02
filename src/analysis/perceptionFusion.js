// perceptionFusion.js - Multi-modal signal integration for unified token perception
// Combines theme, vision, market, social and temporal signals into coherent understanding

import { logInfo, logWarning } from '../utils/logger.js';

/**
 * PerceptionFusion integrates all available signals about a token into a unified
 * coherent perception. This is the system's "understanding" layer - taking disconnected
 * data points from various analyzers and synthesizing them into a comprehensive
 * understanding of what the token is and how the market is perceiving it.
 * 
 * This fusion process is analogous to how human perception works - combining sight, 
 * sound, touch, etc. into one coherent experience rather than separate sensory inputs.
 */

/**
 * Fuse multiple analysis signals into a unified perception
 * @param {Object} tokenData - Basic token data (name, symbol, description)
 * @param {Object} themeResult - Theme classification from AI/keyword analysis
 * @param {Object} marketSignals - Market activity and heat analysis
 * @param {Object} socialAnalysis - Social legitimacy scores and links
 * @param {Object} visionAnalysis - Image analysis results (optional)
 * @param {Object} temporalContext - Seasonal and temporal relevance data (optional)
 * @returns {Object} Unified perception object
 */
export function fusePerception(
  tokenData,
  themeResult,
  marketSignals,
  socialAnalysis = null,
  visionAnalysis = null,
  temporalContext = null
) {
  // Initialize base perception with theme data
  const primaryTheme = themeResult?.theme || 'UNKNOWN';
  let baseConfidence = themeResult?.confidence || 0.3;
  
  // Create standardized signal objects
  const themeSignal = createThemeSignal(themeResult);
  const visualSignal = createVisualSignal(visionAnalysis);
  const socialSignal = createSocialSignal(socialAnalysis);
  const marketSignal = createMarketSignal(marketSignals);
  const temporalSignal = createTemporalSignal(temporalContext, primaryTheme);
  
  // Analyze signal agreement and conflicts
  const signalAgreement = analyzeSignalAgreement(
    primaryTheme,
    themeSignal,
    visualSignal,
    socialSignal,
    marketSignal,
    temporalSignal
  );
  
  // Synthesize confidence based on signal agreement
  const adjustedConfidence = synthesizeConfidence(
    baseConfidence,
    signalAgreement,
    visualSignal,
    socialSignal,
    marketSignal,
    temporalSignal
  );
  
  // Calculate data completeness
  const dataCompleteness = calculateDataCompleteness(
    themeSignal,
    visualSignal,
    socialSignal,
    marketSignal,
    temporalSignal
  );
  
  // Determine confidence calibration level
  const confidenceCalibration = determineConfidenceCalibration(
    adjustedConfidence,
    signalAgreement.score,
    dataCompleteness
  );
  
  // Determine recommended action based on overall assessment
  const recommendedAction = determineRecommendedAction(
    adjustedConfidence,
    signalAgreement.score,
    signalAgreement.conflicts.length,
    dataCompleteness
  );
  
  // Generate a natural language perception summary
  const perceptionSummary = generatePerceptionSummary(
    primaryTheme,
    adjustedConfidence,
    signalAgreement,
    visualSignal,
    socialSignal,
    marketSignal,
    temporalSignal,
    tokenData?.name
  );
  
  // Construct unified perception object
  const unifiedPerception = {
    // Core unified understanding
    primaryTheme,
    confidence: adjustedConfidence,
    perceptionSummary,
    
    // Signal breakdown for transparency
    signals: {
      themeClassification: themeSignal,
      visualConfirmation: visualSignal,
      socialLegitimacy: socialSignal,
      marketReception: marketSignal,
      temporalRelevance: temporalSignal
    },
    
    // Analysis of signal agreement
    signalAgreement,
    
    // Quality indicators
    qualityAssessment: {
      dataCompleteness,
      confidenceCalibration,
      recommendedAction
    }
  };
  
  return unifiedPerception;
}

/**
 * Create standardized theme signal object
 * @private
 */
function createThemeSignal(themeResult) {
  if (!themeResult) {
    return {
      theme: 'UNKNOWN',
      confidence: 0,
      source: 'none',
      reasoning: 'No theme data available'
    };
  }
  
  return {
    theme: themeResult.theme || 'UNKNOWN',
    confidence: themeResult.confidence || 0,
    source: themeResult.source || 'unknown',
    reasoning: themeResult.reasoning || 'No reasoning provided'
  };
}

/**
 * Create standardized visual signal object
 * @private
 */
function createVisualSignal(visionAnalysis) {
  if (!visionAnalysis) {
    return {
      hasImage: false,
      visualTheme: null,
      confidence: 0,
      description: 'No image analysis available'
    };
  }
  
  return {
    hasImage: true,
    visualTheme: visionAnalysis.visualTheme || null,
    confidence: visionAnalysis.confidence || 0,
    description: visionAnalysis.description || 'No visual description available'
  };
}

/**
 * Create standardized social signal object
 * @private
 */
function createSocialSignal(socialAnalysis) {
  if (!socialAnalysis) {
    return {
      score: 0,
      hasWebsite: false,
      hasTelegram: false,
      hasTwitter: false,
      assessment: 'absent'
    };
  }
  
  const score = socialAnalysis.score || 0;
  let assessment = 'absent';
  
  if (score >= 75) assessment = 'strong';
  else if (score >= 50) assessment = 'moderate';
  else if (score > 0) assessment = 'weak';
  
  return {
    score,
    hasWebsite: Boolean(socialAnalysis.website),
    hasTelegram: Boolean(socialAnalysis.telegram),
    hasTwitter: Boolean(socialAnalysis.twitter),
    assessment
  };
}

/**
 * Create standardized market signal object
 * @private
 */
function createMarketSignal(marketSignals) {
  if (!marketSignals) {
    return {
      heat: 0,
      uniqueBuyers: 0,
      transactionsPerMinute: 0,
      interpretation: 'No market data'
    };
  }
  
  return {
    heat: marketSignals.marketHeat || 0,
    uniqueBuyers: marketSignals.uniqueBuyers || 0,
    transactionsPerMinute: marketSignals.transactionsPerMinute || 0,
    interpretation: marketSignals.interpretation || 'No interpretation available'
  };
}

/**
 * Create standardized temporal signal object
 * @private
 */
function createTemporalSignal(temporalContext, theme) {
  if (!temporalContext) {
    return {
      isSeasonal: false,
      relevantEvent: null,
      seasonalBoost: 0
    };
  }
  
  // Calculate seasonal boost (0-1) based on theme and current season
  let seasonalBoost = 0;
  if (temporalContext.isSeasonal && temporalContext.relevantEvent) {
    // Strong boost if currently in peak season
    if (temporalContext.isCurrentSeason) {
      seasonalBoost = 0.8;
    } else if (temporalContext.isUpcoming) {
      // Moderate boost if season is upcoming (within next 14 days)
      seasonalBoost = 0.4;
    } else {
      // Small boost if season is relevant but not imminent
      seasonalBoost = 0.1;
    }
  }
  
  return {
    isSeasonal: temporalContext.isSeasonal || false,
    relevantEvent: temporalContext.relevantEvent || null,
    seasonalBoost
  };
}

/**
 * Analyze agreement and conflicts between different signals
 * @private
 */
function analyzeSignalAgreement(
  primaryTheme,
  themeSignal,
  visualSignal,
  socialSignal,
  marketSignal,
  temporalSignal
) {
  const agreements = [];
  const conflicts = [];
  const uncertainties = [];
  
  // Check theme vs. visual agreement
  if (visualSignal.hasImage && visualSignal.visualTheme) {
    if (visualSignal.visualTheme === primaryTheme) {
      agreements.push('Visual imagery confirms AI theme classification');
    } else if (visualSignal.confidence > 0.7) {
      conflicts.push(`Visual theme (${visualSignal.visualTheme}) conflicts with classified theme (${primaryTheme})`);
    } else {
      uncertainties.push(`Visual analysis uncertain, weak connection to classified theme (${primaryTheme})`);
    }
  }
  
  // Check social signals vs. theme
  if (socialSignal.score > 0) {
    if (socialSignal.score >= 75) {
      agreements.push(`Strong social presence supports token legitimacy`);
    } else if (socialSignal.score < 30 && themeSignal.confidence > 0.7) {
      conflicts.push(`Weak social signals despite high-confidence theme classification`);
    } else if (socialSignal.score < 15) {
      uncertainties.push('Very limited social presence raises questions about legitimacy');
    }
  } else {
    uncertainties.push('No social data available for verification');
  }
  
  // Check market heat vs. theme confidence
  if (marketSignal.heat > 0) {
    if (marketSignal.heat >= 70 && themeSignal.confidence > 0.7) {
      agreements.push(`Strong market response aligns with high-confidence theme`);
    } else if (marketSignal.heat >= 70 && themeSignal.confidence < 0.5) {
      conflicts.push(`Strong market response despite low-confidence theme classification`);
    } else if (marketSignal.heat < 30 && themeSignal.confidence > 0.8) {
      conflicts.push(`Weak market response despite very high-confidence theme`);
    }
    
    // Check unique buyers ratio to heat
    if (marketSignal.heat > 60 && marketSignal.uniqueBuyers < 10) {
      conflicts.push(`High market heat with few unique buyers suggests potential manipulation`);
    }
  }
  
  // Check temporal/seasonal relevance
  if (temporalSignal.isSeasonal && temporalSignal.relevantEvent) {
    if (temporalSignal.seasonalBoost > 0.6) {
      agreements.push(`Token theme aligns with current seasonal event (${temporalSignal.relevantEvent})`);
    } else if (temporalSignal.seasonalBoost > 0.3) {
      agreements.push(`Token theme aligns with upcoming seasonal event (${temporalSignal.relevantEvent})`);
    }
  }
  
  // Calculate agreement score based on balance of agreements vs. conflicts
  let agreementScore = 0.5; // Start with neutral score
  
  // Boost score for each agreement (diminishing returns)
  agreementScore += Math.min(0.4, agreements.length * 0.1);
  
  // Reduce score for each conflict (more impactful)
  agreementScore -= Math.min(0.6, conflicts.length * 0.15);
  
  // Small reduction for uncertainties
  agreementScore -= Math.min(0.2, uncertainties.length * 0.05);
  
  // Ensure score stays in 0-1 range
  agreementScore = Math.max(0, Math.min(1, agreementScore));
  
  return {
    score: agreementScore,
    agreements,
    conflicts,
    uncertainties
  };
}

/**
 * Synthesize final confidence based on all signals
 * @private
 */
function synthesizeConfidence(
  baseConfidence,
  signalAgreement,
  visualSignal,
  socialSignal,
  marketSignal,
  temporalSignal
) {
  let adjustedConfidence = baseConfidence;
  
  // Adjust based on visual confirmation
  if (visualSignal.hasImage && visualSignal.visualTheme) {
    // Visual confirmation boost - very powerful signal when it agrees
    if (visualSignal.confidence > 0.7) {
      adjustedConfidence += 0.15;
    } else if (visualSignal.confidence > 0.5) {
      adjustedConfidence += 0.1;
    } else {
      adjustedConfidence += 0.05;
    }
  }
  
  // Adjust based on social signals
  if (socialSignal.score >= 75) {
    adjustedConfidence += 0.1; // Strong social presence
  } else if (socialSignal.score >= 50) {
    adjustedConfidence += 0.05; // Moderate social presence
  } else if (socialSignal.score <= 15 && socialSignal.score > 0) {
    adjustedConfidence -= 0.05; // Very weak social presence
  }
  
  // Adjust based on market heat
  if (marketSignal.heat >= 80) {
    adjustedConfidence += 0.08; // Very hot market response
  } else if (marketSignal.heat >= 60) {
    adjustedConfidence += 0.05; // Strong market response
  } else if (marketSignal.heat <= 20 && marketSignal.heat > 0) {
    adjustedConfidence -= 0.05; // Very cold market response
  }
  
  // Adjust based on seasonal/temporal relevance
  adjustedConfidence += temporalSignal.seasonalBoost * 0.2;
  
  // Apply adjustment based on signal agreement score
  // This has a significant impact - we trust more when signals agree
  const agreementAdjustment = (signalAgreement.score - 0.5) * 0.3;
  adjustedConfidence += agreementAdjustment;
  
  // Apply conflict penalty
  adjustedConfidence -= Math.min(0.3, signalAgreement.conflicts.length * 0.1);
  
  // Cap confidence at reasonable bounds
  // High cap of 0.98 maintains epistemic humility
  // Low floor of 0.1 prevents complete dismissal
  return Math.max(0.1, Math.min(0.98, adjustedConfidence));
}

/**
 * Calculate data completeness score based on available signals
 * @private
 */
function calculateDataCompleteness(themeSignal, visualSignal, socialSignal, marketSignal, temporalSignal) {
  let completeness = 0;
  
  // Theme data (most essential)
  if (themeSignal.theme !== 'UNKNOWN' && themeSignal.confidence > 0) {
    completeness += 0.3;
  }
  
  // Visual data
  if (visualSignal.hasImage) {
    completeness += 0.2;
  }
  
  // Social data
  if (socialSignal.score > 0) {
    completeness += 0.2;
  }
  
  // Market data
  if (marketSignal.heat > 0) {
    completeness += 0.2;
  }
  
  // Temporal data
  if (temporalSignal.isSeasonal) {
    completeness += 0.1;
  }
  
  return Math.min(1, completeness);
}

/**
 * Determine confidence calibration level
 * @private
 */
function determineConfidenceCalibration(confidence, agreementScore, dataCompleteness) {
  // High calibration requires good agreement, sufficient data, and moderate-to-high confidence
  if (agreementScore > 0.7 && dataCompleteness > 0.8 && confidence > 0.7) {
    return 'high';
  }
  
  // Low calibration when we have conflicts, missing data, or very low confidence
  if (agreementScore < 0.4 || dataCompleteness < 0.5 || confidence < 0.4) {
    return 'low';
  }
  
  // Medium for everything else
  return 'medium';
}

/**
 * Determine recommended action based on overall assessment
 * @private
 */
function determineRecommendedAction(confidence, agreementScore, conflictCount, dataCompleteness) {
  // Need human review if we have significant conflicts or very low confidence
  if (conflictCount > 1 || confidence < 0.3) {
    return 'requires_human_review';
  }
  
  // High confidence case - good for decision making
  if (confidence > 0.7 && agreementScore > 0.7 && dataCompleteness > 0.7) {
    return 'high_confidence_trade';
  }
  
  // Default to monitoring when we're not certain enough
  return 'needs_monitoring';
}

/**
 * Generate a natural language perception summary
 * @private
 */
function generatePerceptionSummary(
  theme,
  confidence,
  signalAgreement,
  visualSignal,
  socialSignal,
  marketSignal,
  temporalSignal,
  tokenName
) {
  // Determine confidence level description
  let confidenceDesc = 'Moderate-confidence';
  if (confidence >= 0.8) {
    confidenceDesc = 'High-confidence';
  } else if (confidence < 0.5) {
    confidenceDesc = 'Low-confidence';
  }
  
  // Determine market reception description
  let marketDesc = 'unclear market reception';
  if (marketSignal.heat >= 80) {
    marketDesc = 'exceptional market interest';
  } else if (marketSignal.heat >= 65) {
    marketDesc = 'strong market interest';
  } else if (marketSignal.heat >= 50) {
    marketDesc = 'moderate market interest';
  } else if (marketSignal.heat >= 30) {
    marketDesc = 'mild market interest';
  } else if (marketSignal.heat > 0) {
    marketDesc = 'minimal market interest';
  }
  
  // Determine social presence description
  let socialDesc = '';
  if (socialSignal.score >= 75) {
    socialDesc = ' with strong social presence';
  } else if (socialSignal.score >= 50) {
    socialDesc = ' with moderate social presence';
  } else if (socialSignal.score >= 25) {
    socialDesc = ' with basic social presence';
  } else if (socialSignal.score > 0) {
    socialDesc = ' with minimal social presence';
  } else {
    socialDesc = ' with no verifiable social presence';
  }
  
  // Add visual confirmation if available
  let visualDesc = '';
  if (visualSignal.hasImage) {
    if (visualSignal.visualTheme === theme) {
      visualDesc = ', visual theme confirmed by imagery';
    } else if (visualSignal.visualTheme) {
      visualDesc = `, imagery suggests ${visualSignal.visualTheme} theme`;
    } else {
      visualDesc = ', imagery analysis inconclusive';
    }
  }
  
  // Add seasonal context if relevant
  let seasonalDesc = '';
  if (temporalSignal.isSeasonal && temporalSignal.seasonalBoost > 0.6) {
    seasonalDesc = ` during peak ${temporalSignal.relevantEvent} season`;
  } else if (temporalSignal.isSeasonal && temporalSignal.seasonalBoost > 0.3) {
    seasonalDesc = ` ahead of upcoming ${temporalSignal.relevantEvent} season`;
  }
  
  // Add signal conflict warning if present
  let conflictDesc = '';
  if (signalAgreement.conflicts.length > 0) {
    conflictDesc = ' (note: conflicting signals detected)';
  }
  
  // Construct the summary
  let summary = `${confidenceDesc} ${theme} token${socialDesc} with ${marketDesc}${visualDesc}${seasonalDesc}${conflictDesc}`;
  
  // Special case for unknown themes
  if (theme === 'UNKNOWN') {
    summary = `Unable to classify token "${tokenName}" with confidence - insufficient or conflicting signals`;
  }
  
  return summary;
}

export default { fusePerception };
