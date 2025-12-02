import React from 'react';

/**
 * LearningInsights - displays performance statistics and learning from trades
 */

function LearningInsights({ learning }) {
  if (!learning || learning.insufficient_data) {
    return (
      <div className="card learning-insights">
        <div className="card-header">
          <div className="card-title">
            <span className="icon">🧠</span>
            Learning Insights
          </div>
        </div>
        <div className="card-empty">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="18" cy="18" r="3" />
            <circle cx="6" cy="6" r="3" />
            <path d="M13 6h3a2 2 0 0 1 2 2v7" />
            <line x1="6" y1="9" x2="6" y2="21" />
          </svg>
          <p>Insufficient trading data</p>
          <p className="secondary-text">Learning insights will appear after 10+ completed trades</p>
        </div>
      </div>
    );
  }
  
  // Calculate performance color
  const getPerformanceColor = (value) => {
    if (value >= 70) return 'var(--accent-green)';
    if (value >= 50) return 'var(--accent-blue)';
    if (value >= 30) return 'var(--accent-orange)';
    return 'var(--accent-red)';
  };
  
  // Format percentage
  const formatPercent = (value) => {
    if (value === undefined || value === null) return 'N/A';
    return `${value.toFixed(1)}%`;
  };
  
  return (
    <div className="card learning-insights">
      <div className="card-header">
        <div className="card-title">
          <span className="icon">🧠</span>
          Learning Insights
        </div>
        <div className="trade-count">
          {learning.totalTrades} trades
        </div>
      </div>
      
      <div className="card-body">
        <div className="learning-grid">
          {/* Performance Section */}
          <div className="learning-section performance-section">
            <h4>Performance</h4>
            <div 
              className="win-rate-circle"
              style={{ 
                background: `conic-gradient(
                  ${getPerformanceColor(learning.winRate)} 0%, 
                  ${getPerformanceColor(learning.winRate)} ${learning.winRate}%, 
                  rgba(255,255,255,0.1) ${learning.winRate}%, 
                  rgba(255,255,255,0.1) 100%
                )` 
              }}
            >
              <div className="win-rate-inner">
                <div className="win-rate-value">{learning.winRate.toFixed(1)}%</div>
                <div className="win-rate-label">Win Rate</div>
              </div>
            </div>
            
            <div className="performance-stats">
              <div className="stat-row">
                <span className="stat-label">Total Trades</span>
                <span className="stat-value">{learning.totalTrades}</span>
              </div>
              <div className="stat-row">
                <span className="stat-label">Avg. Score (Winners)</span>
                <span className="stat-value">{learning.avgScoreWinners?.toFixed(1) || 'N/A'}</span>
              </div>
              <div className="stat-row">
                <span className="stat-label">Avg. Score (Losers)</span>
                <span className="stat-value">{learning.avgScoreLosers?.toFixed(1) || 'N/A'}</span>
              </div>
              <div className="stat-row">
                <span className="stat-label">Avg. Position (Winners)</span>
                <span className="stat-value">{learning.avgPositionWinners?.toFixed(1) || 'N/A'}</span>
              </div>
            </div>
          </div>
          
          {/* Buyer Quality Section */}
          <div className="learning-section quality-section">
            <h4>Buyer Quality Win Rates</h4>
            <div className="quality-bars">
              <div className="quality-bar">
                <div className="quality-label">Excellent</div>
                <div className="progress-bar">
                  <div 
                    className="progress-fill" 
                    style={{ 
                      width: `${learning.buyerQualityWinRates?.excellent || 0}%`,
                      background: 'var(--accent-green)'
                    }}
                  ></div>
                </div>
                <div className="quality-value">
                  {formatPercent(learning.buyerQualityWinRates?.excellent)}
                </div>
              </div>
              <div className="quality-bar">
                <div className="quality-label">Good</div>
                <div className="progress-bar">
                  <div 
                    className="progress-fill" 
                    style={{ 
                      width: `${learning.buyerQualityWinRates?.good || 0}%`,
                      background: 'var(--accent-blue)'
                    }}
                  ></div>
                </div>
                <div className="quality-value">
                  {formatPercent(learning.buyerQualityWinRates?.good)}
                </div>
              </div>
              <div className="quality-bar">
                <div className="quality-label">Mixed</div>
                <div className="progress-bar">
                  <div 
                    className="progress-fill" 
                    style={{ 
                      width: `${learning.buyerQualityWinRates?.mixed || 0}%`,
                      background: 'var(--accent-orange)'
                    }}
                  ></div>
                </div>
                <div className="quality-value">
                  {formatPercent(learning.buyerQualityWinRates?.mixed)}
                </div>
              </div>
              <div className="quality-bar">
                <div className="quality-label">Poor</div>
                <div className="progress-bar">
                  <div 
                    className="progress-fill" 
                    style={{ 
                      width: `${learning.buyerQualityWinRates?.poor || 0}%`,
                      background: 'var(--accent-red)'
                    }}
                  ></div>
                </div>
                <div className="quality-value">
                  {formatPercent(learning.buyerQualityWinRates?.poor)}
                </div>
              </div>
            </div>
          </div>
          
          {/* Meta Performance Section */}
          {learning.bestMetas && learning.bestMetas.length > 0 && (
            <div className="learning-section meta-section">
              <h4>Meta Performance</h4>
              <div className="meta-lists">
                <div className="best-metas">
                  <h5>Best Metas</h5>
                  <ul className="meta-list">
                    {learning.bestMetas.map((meta, i) => (
                      <li key={i} className="meta-item">
                        <span className="meta-name">{meta.name}</span>
                        <span className="meta-win-rate">{formatPercent(meta.winRate)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                
                {learning.worstMetas && learning.worstMetas.length > 0 && (
                  <div className="worst-metas">
                    <h5>Worst Metas</h5>
                    <ul className="meta-list">
                      {learning.worstMetas.map((meta, i) => (
                        <li key={i} className="meta-item">
                          <span className="meta-name">{meta.name}</span>
                          <span className="meta-win-rate">{formatPercent(meta.winRate)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
        
        {/* Key Insights Section */}
        <div className="key-insights">
          <h4>Key Insights</h4>
          <div className="insights-list">
            {learning.avgScoreWinners > learning.avgScoreLosers + 10 && (
              <div className="insight-item">
                <div className="insight-icon">💡</div>
                <div className="insight-text">
                  <strong>Opportunity Scores Are Predictive</strong>
                  <p>Winners average {learning.avgScoreWinners?.toFixed(1)} vs losers at {learning.avgScoreLosers?.toFixed(1)}</p>
                </div>
              </div>
            )}
            
            {learning.buyerQualityWinRates?.excellent > 70 && (
              <div className="insight-item">
                <div className="insight-icon">💡</div>
                <div className="insight-text">
                  <strong>Smart Money Matters</strong>
                  <p>Excellent buyer quality has a {learning.buyerQualityWinRates.excellent.toFixed(1)}% win rate</p>
                </div>
              </div>
            )}
            
            {learning.avgPositionWinners < learning.avgPositionLosers && (
              <div className="insight-item">
                <div className="insight-icon">💡</div>
                <div className="insight-text">
                  <strong>Earlier Trend Entry = Higher Success</strong>
                  <p>Winners average position #{learning.avgPositionWinners?.toFixed(1)} vs losers at #{learning.avgPositionLosers?.toFixed(1)}</p>
                </div>
              </div>
            )}
            
            {learning.bestMetas && learning.bestMetas.length > 0 && (
              <div className="insight-item">
                <div className="insight-icon">💡</div>
                <div className="insight-text">
                  <strong>Best Performing Meta: {learning.bestMetas[0].name}</strong>
                  <p>{learning.bestMetas[0].winRate.toFixed(1)}% win rate across {learning.bestMetas[0].trades} trades</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default LearningInsights;
