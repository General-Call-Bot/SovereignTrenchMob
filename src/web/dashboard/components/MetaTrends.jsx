import React, { useState } from 'react';

/**
 * Meta Trends - displays active market meta trends
 */

function MetaTrends({ trends }) {
  const [expandedTrend, setExpandedTrend] = useState(null);
  
  if (!trends || trends.length === 0) {
    return (
      <div className="card meta-trends">
        <div className="card-header">
          <div className="card-title">
            <span className="icon">🌊</span>
            Meta Trends
          </div>
        </div>
        <div className="card-empty">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 12a9 9 0 0 1-9 9m9-9a9 9 0 0 0-9-9m9 9H3m9 9a9 9 0 0 1-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9"/>
          </svg>
          <p>No active meta trends detected</p>
          <p className="secondary-text">Market trends will appear here when detected</p>
        </div>
      </div>
    );
  }
  
  // Filter and sort trends by status (critical -> hot -> emerging -> cooling)
  const sortedTrends = [...trends].sort((a, b) => {
    const statusOrder = { critical: 0, hot: 1, emerging: 2, cooling: 3, weak: 4 };
    return statusOrder[a.status] - statusOrder[b.status];
  });
  
  const handleExpandTrend = (trendName) => {
    if (expandedTrend === trendName) {
      setExpandedTrend(null); // Collapse if already expanded
    } else {
      setExpandedTrend(trendName); // Expand this trend
    }
  };
  
  return (
    <div className="card meta-trends">
      <div className="card-header">
        <div className="card-title">
          <span className="icon">🌊</span>
          Meta Trends
        </div>
        <div className="trend-stats">
          <span className="trend-stat critical">{trends.filter(t => t.status === 'critical').length}</span>
          <span className="trend-stat hot">{trends.filter(t => t.status === 'hot').length}</span>
          <span className="trend-stat emerging">{trends.filter(t => t.status === 'emerging').length}</span>
        </div>
      </div>
      
      <div className="card-body trend-list">
        {sortedTrends.map((trend, index) => (
          <div 
            key={trend.name} 
            className={`trend-item ${trend.status} ${expandedTrend === trend.name ? 'expanded' : ''}`}
            onClick={() => handleExpandTrend(trend.name)}
          >
            <div className="trend-header">
              <div className="trend-name">
                <span className="badge small-badge">{trend.status}</span>
                {trend.name}
              </div>
              <div className="trend-metrics">
                <span className="token-count">{trend.tokenCount} tokens</span>
                <span className="trend-velocity">{trend.velocity?.toFixed(1) || '0.0'}/min</span>
                <span className="trend-age">{trend.ageMinutes}m</span>
                <span className="expand-icon">▼</span>
              </div>
            </div>
            
            {expandedTrend === trend.name && trend.tokens && (
              <div className="trend-tokens fade-in">
                <div className="trend-description">{trend.description || 'No description available'}</div>
                <div className="tokens-title">Recent Tokens</div>
                <div className="tokens-list">
                  {trend.tokens.map((token, i) => (
                    <div key={i} className="token-item">
                      <span className="token-name">{token.name}</span>
                      <span className="token-time">
                        {new Date(token.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default MetaTrends;
