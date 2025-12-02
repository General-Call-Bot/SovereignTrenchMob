import React, { useState } from 'react';

/**
 * Opportunities - displays high-scoring token opportunities
 */

function Opportunities({ opportunities }) {
  const [expandedOpportunity, setExpandedOpportunity] = useState(null);
  
  if (!opportunities || opportunities.length === 0) {
    return (
      <div className="card opportunities">
        <div className="card-header">
          <div className="card-title">
            <span className="icon">🎯</span>
            Opportunities
          </div>
        </div>
        <div className="card-empty">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <line x1="12" y1="8" x2="12" y2="12"/>
            <line x1="12" y1="16" x2="12" y2="16"/>
          </svg>
          <p>No high-value opportunities detected</p>
          <p className="secondary-text">Opportunities will appear as tokens show strong signals</p>
        </div>
      </div>
    );
  }
  
  // Sort opportunities by score (highest first)
  const sortedOpportunities = [...opportunities].sort((a, b) => b.opportunityScore - a.opportunityScore);
  
  // Get color for score
  const getScoreColor = (score) => {
    if (score >= 85) return 'var(--accent-green)';
    if (score >= 75) return 'var(--accent-blue)';
    if (score >= 65) return 'var(--accent-orange)';
    return 'var(--text-secondary)';
  };
  
  // Get color for progress circle
  const getCircleFill = (score) => {
    if (score >= 85) return 'url(#gradient-a)';
    if (score >= 75) return 'url(#gradient-b)';
    if (score >= 65) return 'url(#gradient-c)';
    return 'var(--text-secondary)';
  };
  
  // Get stroke-dashoffset for progress circle (283 is circumference of circle with r=45)
  const getCircleOffset = (score) => {
    return 283 - (283 * score / 100);
  };
  
  const handleExpandOpportunity = (mintAddress) => {
    if (expandedOpportunity === mintAddress) {
      setExpandedOpportunity(null);
    } else {
      setExpandedOpportunity(mintAddress);
    }
  };
  
  return (
    <div className="card opportunities">
      <div className="card-header">
        <div className="card-title">
          <span className="icon">🎯</span>
          Opportunities
        </div>
        <div className="opportunity-count">
          {opportunities.length} tokens
        </div>
      </div>
      
      <div className="card-body">
        <svg style={{ position: 'absolute', width: 0, height: 0 }}>
          <defs>
            <linearGradient id="gradient-a" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#34a853" />
              <stop offset="100%" stopColor="#23733a" />
            </linearGradient>
            <linearGradient id="gradient-b" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#4285f4" />
              <stop offset="100%" stopColor="#2a56c6" />
            </linearGradient>
            <linearGradient id="gradient-c" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#fbbc04" />
              <stop offset="100%" stopColor="#d69c03" />
            </linearGradient>
          </defs>
        </svg>
        
        <div className="opportunity-list">
          {sortedOpportunities.map((opportunity) => (
            <div 
              key={opportunity.mintAddress}
              className={`opportunity-item ${expandedOpportunity === opportunity.mintAddress ? 'expanded' : ''}`}
              onClick={() => handleExpandOpportunity(opportunity.mintAddress)}
            >
              <div className="opportunity-header">
                <div className="opportunity-name-section">
                  <div className="opportunity-name">{opportunity.tokenName}</div>
                  <div className="opportunity-meta">
                    {opportunity.metaTrend && (
                      <span className={`badge ${opportunity.trendStatus || ''}`}>
                        {opportunity.metaTrend}
                      </span>
                    )}
                    {opportunity.positionInTrend && (
                      <span className="position-badge">
                        #{opportunity.positionInTrend}
                      </span>
                    )}
                  </div>
                </div>
                
                <div className="opportunity-score">
                  <div className="score-indicator">
                    <div className="score-circle">
                      <svg viewBox="0 0 100 100">
                        <circle
                          cx="50"
                          cy="50"
                          r="45"
                          fill="transparent"
                          stroke="rgba(255,255,255,0.1)"
                          strokeWidth="10"
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r="45"
                          fill="transparent"
                          stroke={getCircleFill(opportunity.opportunityScore)}
                          strokeWidth="10"
                          strokeDasharray="283"
                          strokeDashoffset={getCircleOffset(opportunity.opportunityScore)}
                          strokeLinecap="round"
                        />
                      </svg>
                      <div 
                        className="score-value"
                        style={{ color: getScoreColor(opportunity.opportunityScore) }}
                      >
                        {opportunity.opportunityScore}
                      </div>
                    </div>
                    <div className={`grade-badge grade-${opportunity.grade?.toLowerCase() || 'c'}`}>
                      {opportunity.grade || 'C'}
                    </div>
                  </div>
                </div>
              </div>
              
              {expandedOpportunity === opportunity.mintAddress && (
                <div className="opportunity-details fade-in">
                  <div className="detail-grid">
                    <div className="detail-section">
                      <h4>Market Data</h4>
                      <div className="detail-row">
                        <span className="detail-label">Price</span>
                        <span className="detail-value">${opportunity.currentPrice?.toFixed(8) || 'N/A'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Market Cap</span>
                        <span className="detail-value">${opportunity.marketCap?.toFixed(2) || 'N/A'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Holders</span>
                        <span className="detail-value">{opportunity.holderCount || 'N/A'}</span>
                      </div>
                    </div>
                    
                    <div className="detail-section">
                      <h4>Quality Indicators</h4>
                      <div className="detail-row">
                        <span className="detail-label">Buyer Quality</span>
                        <span className="detail-value">{opportunity.buyerQuality || 'N/A'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Bot %</span>
                        <span className="detail-value">{opportunity.botPercentage ? `${opportunity.botPercentage}%` : 'N/A'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Capital Rotations</span>
                        <span className="detail-value">{opportunity.rotationCount || '0'}</span>
                      </div>
                    </div>
                  </div>
                  
                  {opportunity.scoreBreakdown && (
                    <div className="score-breakdown">
                      <h4>Score Breakdown</h4>
                      <div className="breakdown-bars">
                        <div className="breakdown-bar">
                          <span className="breakdown-label">Momentum</span>
                          <div className="progress-bar">
                            <div 
                              className="progress-fill" 
                              style={{ 
                                width: `${opportunity.scoreBreakdown.momentum || 0}%`,
                                background: 'var(--accent-blue)'
                              }}
                            ></div>
                          </div>
                          <span className="breakdown-value">{opportunity.scoreBreakdown.momentum || 0}</span>
                        </div>
                        <div className="breakdown-bar">
                          <span className="breakdown-label">Meta</span>
                          <div className="progress-bar">
                            <div 
                              className="progress-fill" 
                              style={{ 
                                width: `${opportunity.scoreBreakdown.meta || 0}%`,
                                background: 'var(--accent-orange)'
                              }}
                            ></div>
                          </div>
                          <span className="breakdown-value">{opportunity.scoreBreakdown.meta || 0}</span>
                        </div>
                        <div className="breakdown-bar">
                          <span className="breakdown-label">Position</span>
                          <div className="progress-bar">
                            <div 
                              className="progress-fill" 
                              style={{ 
                                width: `${opportunity.scoreBreakdown.position || 0}%`,
                                background: 'var(--accent-green)'
                              }}
                            ></div>
                          </div>
                          <span className="breakdown-value">{opportunity.scoreBreakdown.position || 0}</span>
                        </div>
                        <div className="breakdown-bar">
                          <span className="breakdown-label">Buyers</span>
                          <div className="progress-bar">
                            <div 
                              className="progress-fill" 
                              style={{ 
                                width: `${opportunity.scoreBreakdown.buyers || 0}%`,
                                background: 'var(--accent-red)'
                              }}
                            ></div>
                          </div>
                          <span className="breakdown-value">{opportunity.scoreBreakdown.buyers || 0}</span>
                        </div>
                      </div>
                    </div>
                  )}
                  
                  <div className="opportunity-actions">
                    <button className="btn">View Token</button>
                    <button className="btn btn-primary">Execute Trade</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default Opportunities;
