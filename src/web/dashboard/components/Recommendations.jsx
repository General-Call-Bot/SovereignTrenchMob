import React, { useState } from 'react';

/**
 * Recommendations - displays active trade recommendations
 */

function Recommendations({ recommendations }) {
  const [expandedRec, setExpandedRec] = useState(null);
  
  if (!recommendations || recommendations.length === 0) {
    return (
      <div className="card recommendations">
        <div className="card-header">
          <div className="card-title">
            <span className="icon">📝</span>
            Recommendations
          </div>
        </div>
        <div className="card-empty">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="8" y1="19" x2="8" y2="21" />
            <line x1="8" y1="13" x2="8" y2="15" />
            <line x1="16" y1="19" x2="16" y2="21" />
            <line x1="16" y1="13" x2="16" y2="15" />
            <line x1="12" y1="21" x2="12" y2="23" />
            <line x1="12" y1="15" x2="12" y2="17" />
            <path d="M20 16.58A5 5 0 0 0 18 7h-1.26A8 8 0 1 0 4 15.25" />
          </svg>
          <p>No active trade recommendations</p>
          <p className="secondary-text">Recommendations appear when exceptional opportunities are detected</p>
        </div>
      </div>
    );
  }
  
  // Sort recommendations by confidence and score
  const sortedRecommendations = [...recommendations].sort((a, b) => {
    const confidenceOrder = { 'VERY HIGH': 0, 'HIGH': 1, 'MODERATE': 2, 'LOW': 3 };
    const confDiff = confidenceOrder[a.confidence] - confidenceOrder[b.confidence];
    if (confDiff !== 0) return confDiff;
    return b.opportunityScore - a.opportunityScore;
  });
  
  // Get recommendation confidence badge color
  const getConfidenceColor = (confidence) => {
    switch (confidence) {
      case 'VERY HIGH': return 'var(--accent-green)';
      case 'HIGH': return 'var(--accent-blue)';
      case 'MODERATE': return 'var(--accent-orange)';
      case 'LOW': 
      default: return 'var(--text-secondary)';
    }
  };
  
  const handleExpandRec = (id) => {
    if (expandedRec === id) {
      setExpandedRec(null);
    } else {
      setExpandedRec(id);
    }
  };
  
  // Format timestamp to readable time
  const formatTime = (timestamp) => {
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };
  
  return (
    <div className="card recommendations">
      <div className="card-header">
        <div className="card-title">
          <span className="icon">📝</span>
          Recommendations
        </div>
        <div className="rec-count">
          {recommendations.length} active
        </div>
      </div>
      
      <div className="card-body">
        <div className="recommendations-list">
          {sortedRecommendations.map((rec) => (
            <div 
              key={rec.id}
              className={`recommendation-item ${expandedRec === rec.id ? 'expanded' : ''}`}
              onClick={() => handleExpandRec(rec.id)}
            >
              <div className="rec-header">
                <div className="rec-identity">
                  <div className="rec-title">
                    <span className="rec-id">#{rec.id}</span>
                    {rec.tokenName}
                  </div>
                  <div className="rec-meta">
                    <span 
                      className="confidence-badge"
                      style={{ backgroundColor: `${getConfidenceColor(rec.confidence)}20`, color: getConfidenceColor(rec.confidence) }}
                    >
                      {rec.confidence}
                    </span>
                    <span className="score-badge">
                      {rec.opportunityScore} / 100
                    </span>
                    {rec.metaTrend && (
                      <span className="meta-badge">
                        {rec.metaTrend}
                      </span>
                    )}
                  </div>
                </div>
                
                <div className="rec-action">
                  {rec.action}
                  <span className="rec-time">{formatTime(rec.timestamp)}</span>
                </div>
              </div>
              
              {expandedRec === rec.id && (
                <div className="rec-details fade-in">
                  <div className="detail-grid">
                    <div className="detail-section">
                      <h4>Entry Details</h4>
                      <div className="detail-row">
                        <span className="detail-label">Entry Price</span>
                        <span className="detail-value">${rec.currentPrice?.toFixed(8) || 'N/A'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Position Size</span>
                        <span className="detail-value">{rec.suggestedPositionSize?.toFixed(1) || 'N/A'}%</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Grade</span>
                        <span className={`detail-value grade-${rec.scoreGrade?.toLowerCase() || 'c'}`}>
                          {rec.scoreGrade || 'C'}
                        </span>
                      </div>
                    </div>
                    
                    <div className="detail-section">
                      <h4>Targets</h4>
                      <div className="detail-row">
                        <span className="detail-label">Stop Loss</span>
                        <span className="detail-value">${rec.stopLoss?.toFixed(8) || 'N/A'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Take Profit</span>
                        <span className="detail-value">${rec.takeProfit?.toFixed(8) || 'N/A'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Risk/Reward</span>
                        <span className="detail-value">
                          {rec.takeProfit && rec.stopLoss && rec.currentPrice
                            ? ((rec.takeProfit - rec.currentPrice) / (rec.currentPrice - rec.stopLoss)).toFixed(1)
                            : 'N/A'
                          }
                        </span>
                      </div>
                    </div>
                  </div>
                  
                  {/* Reasons and Risks */}
                  <div className="rec-insights">
                    {rec.reasons && rec.reasons.length > 0 && (
                      <div className="rec-reasons">
                        <h4>Reasons</h4>
                        <ul>
                          {rec.reasons.map((reason, i) => (
                            <li key={i}>
                              <span className="reason-bullet">✓</span>
                              {reason}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                    
                    {rec.risks && rec.risks.length > 0 && (
                      <div className="rec-risks">
                        <h4>Risks</h4>
                        <ul>
                          {rec.risks.map((risk, i) => (
                            <li key={i}>
                              <span className="risk-bullet">!</span>
                              {risk}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                  
                  <div className="rec-actions">
                    <button className="btn">Ignore</button>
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

export default Recommendations;
