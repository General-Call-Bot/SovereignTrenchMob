import React from 'react';

/**
 * Dashboard header - persistent system status bar
 */

function Header({ connected, systemStatus }) {
  if (!systemStatus) return <div className="header loading">Loading...</div>;
  
  return (
    <div className="header">
      <div className="header-left">
        <h1>🎯 Pump Trend Analyzer</h1>
        <div className={`connection-status ${connected ? 'connected' : 'disconnected'}`}>
          <span className="status-dot"></span>
          {connected ? 'Live' : 'Disconnected'}
        </div>
      </div>
      
      <div className="header-stats">
        <div className="stat">
          <span className="stat-label">Meta Trends</span>
          <span className="stat-value">
            {systemStatus.metaTrends.active}
            {systemStatus.metaTrends.critical > 0 && (
              <span className="critical-badge">{systemStatus.metaTrends.critical} Critical</span>
            )}
          </span>
        </div>
        
        <div className="stat">
          <span className="stat-label">Monitoring</span>
          <span className="stat-value">{systemStatus.filtering.activeMonitoring}</span>
        </div>
        
        <div className="stat">
          <span className="stat-label">Positions</span>
          <span className={`stat-value ${systemStatus.portfolio.totalPnLPercent >= 0 ? 'positive' : 'negative'}`}>
            {systemStatus.portfolio.activePositions}
            {systemStatus.portfolio.activePositions > 0 && (
              <span className="pl-badge">
                {systemStatus.portfolio.totalPnLPercent >= 0 ? '+' : ''}
                {systemStatus.portfolio.totalPnLPercent.toFixed(1)}%
              </span>
            )}
          </span>
        </div>
      </div>
      
      <div className="header-controls">
        <div className="control-item">
          <span className="control-label">Capital Allocated</span>
          <div className="progress-bar capital-bar">
            <div 
              className="progress-fill"
              style={{ 
                width: `${systemStatus.portfolio.allocatedCapital}%`,
                background: systemStatus.portfolio.allocatedCapital > 80 
                  ? 'var(--accent-red)' 
                  : systemStatus.portfolio.allocatedCapital > 60 
                    ? 'var(--accent-orange)' 
                    : 'var(--accent-green)'
              }}
            ></div>
          </div>
          <span className="control-value">{systemStatus.portfolio.allocatedCapital.toFixed(0)}%</span>
        </div>
        <button className="btn btn-primary">Dashboard</button>
      </div>
    </div>
  );
}

export default Header;
