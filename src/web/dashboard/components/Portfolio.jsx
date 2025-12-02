import React, { useState } from 'react';

/**
 * Portfolio - displays active positions with P&L
 */

function Portfolio({ positions, summary }) {
  const [expandedPosition, setExpandedPosition] = useState(null);
  
  if (!positions || positions.length === 0) {
    return (
      <div className="card portfolio">
        <div className="card-header">
          <div className="card-title">
            <span className="icon">💼</span>
            Portfolio
          </div>
          <div className="portfolio-allocation">
            <span className="allocation-text">{summary?.allocatedCapital.toFixed(0)}% allocated</span>
          </div>
        </div>
        <div className="card-empty">
          <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect>
            <line x1="8" y1="12" x2="16" y2="12"></line>
          </svg>
          <p>No active positions</p>
          <p className="secondary-text">Start a position from Opportunities or Recommendations</p>
        </div>
      </div>
    );
  }
  
  const formatHoldTime = (ms) => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const days = Math.floor(hours / 24);
    
    if (days > 0) return `${days}d ${hours % 24}h`;
    if (hours > 0) return `${hours}h ${minutes % 60}m`;
    if (minutes > 0) return `${minutes}m`;
    return `${seconds}s`;
  };
  
  const handleExpandPosition = (id) => {
    if (expandedPosition === id) {
      setExpandedPosition(null);
    } else {
      setExpandedPosition(id);
    }
  };
  
  // Sort positions by P&L (best performers first)
  const sortedPositions = [...positions].sort((a, b) => b.plPercent - a.plPercent);
  
  return (
    <div className="card portfolio">
      <div className="card-header">
        <div className="card-title">
          <span className="icon">💼</span>
          Portfolio
        </div>
        <div className="portfolio-metrics">
          <div className="portfolio-allocation">
            <span className="allocation-text">
              {summary?.allocatedCapital.toFixed(0)}% allocated
            </span>
            <div className="allocation-bar">
              <div 
                className="allocation-fill" 
                style={{ 
                  width: `${summary?.allocatedCapital || 0}%`,
                  background: summary?.allocatedCapital > 80 
                    ? 'var(--accent-red)' 
                    : summary?.allocatedCapital > 60 
                      ? 'var(--accent-orange)'
                      : 'var(--accent-green)'
                }}
              ></div>
            </div>
          </div>
          
          {summary?.totalPnLPercent !== 0 && (
            <div 
              className={`portfolio-pnl ${summary?.totalPnLPercent > 0 
                ? 'pl-positive' 
                : summary?.totalPnLPercent < 0 
                  ? 'pl-negative' 
                  : ''
              }`}
            >
              {summary?.totalPnLPercent > 0 ? '+' : ''}
              {summary?.totalPnLPercent.toFixed(2)}%
            </div>
          )}
        </div>
      </div>
      
      <div className="card-body">
        <div className="position-list">
          {sortedPositions.map((position) => (
            <div 
              key={position.id}
              className={`position-item ${expandedPosition === position.id ? 'expanded' : ''}`}
              onClick={() => handleExpandPosition(position.id)}
            >
              <div className="position-header">
                <div className="position-name-section">
                  <div className="position-name">{position.tokenName}</div>
                  <div className="position-meta">
                    {position.metaTrend && (
                      <span className="badge">{position.metaTrend}</span>
                    )}
                    <span className="hold-time">
                      {formatHoldTime(position.holdTime || 0)}
                    </span>
                  </div>
                </div>
                
                <div 
                  className={`position-pl ${
                    position.plPercent > 0 
                      ? 'pl-positive' 
                      : position.plPercent < 0 
                        ? 'pl-negative' 
                        : 'pl-neutral'
                  }`}
                >
                  {position.plPercent > 0 ? '+' : ''}
                  {position.plPercent.toFixed(2)}%
                </div>
              </div>
              
              {expandedPosition === position.id && (
                <div className="position-details fade-in">
                  <div className="detail-grid">
                    <div className="detail-section">
                      <h4>Entry Details</h4>
                      <div className="detail-row">
                        <span className="detail-label">Entry Price</span>
                        <span className="detail-value">${position.entryPrice?.toFixed(8) || 'N/A'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Current Price</span>
                        <span className="detail-value">${position.currentPrice?.toFixed(8) || 'N/A'}</span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Allocation</span>
                        <span className="detail-value">{position.positionSize?.toFixed(1) || 'N/A'}%</span>
                      </div>
                    </div>
                    
                    <div className="detail-section">
                      <h4>Targets</h4>
                      <div className="detail-row">
                        <span className="detail-label">Stop Loss</span>
                        <span className={`detail-value ${position.stopLossPrice > position.currentPrice ? 'alert' : ''}`}>
                          ${position.stopLossPrice?.toFixed(8) || 'N/A'}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">Take Profit</span>
                        <span className={`detail-value ${position.takeProfitPrice < position.currentPrice ? 'success' : ''}`}>
                          ${position.takeProfitPrice?.toFixed(8) || 'N/A'}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="detail-label">P&L Amount</span>
                        <span className={`detail-value ${position.plAmount > 0 ? 'pl-positive' : position.plAmount < 0 ? 'pl-negative' : ''}`}>
                          {position.plAmount > 0 ? '+' : ''}${position.plAmount?.toFixed(2) || 'N/A'}
                        </span>
                      </div>
                    </div>
                  </div>
                  
                  {/* Price progress bar showing entry, current, and targets */}
                  <div className="price-progress">
                    <div className="price-bar">
                      <div 
                        className="entry-marker"
                        title={`Entry: $${position.entryPrice?.toFixed(8)}`}
                        style={{
                          left: `${((position.entryPrice - position.stopLossPrice) / 
                                    (position.takeProfitPrice - position.stopLossPrice)) * 100}%`
                        }}
                      ></div>
                      <div 
                        className="current-marker"
                        title={`Current: $${position.currentPrice?.toFixed(8)}`}
                        style={{
                          left: `${((position.currentPrice - position.stopLossPrice) / 
                                    (position.takeProfitPrice - position.stopLossPrice)) * 100}%`
                        }}
                      ></div>
                      <div 
                        className="price-range"
                        style={{ 
                          left: 0, 
                          width: '100%',
                          background: 'linear-gradient(to right, var(--accent-red), var(--accent-green))'
                        }}
                      ></div>
                    </div>
                    <div className="price-labels">
                      <span className="price-min">${position.stopLossPrice?.toFixed(8)}</span>
                      <span className="price-max">${position.takeProfitPrice?.toFixed(8)}</span>
                    </div>
                  </div>
                  
                  <div className="position-actions">
                    <button className="btn">Adjust Stop</button>
                    <button className="btn btn-warning">Trail Profit</button>
                    <button className="btn btn-danger">Close Position</button>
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

export default Portfolio;
