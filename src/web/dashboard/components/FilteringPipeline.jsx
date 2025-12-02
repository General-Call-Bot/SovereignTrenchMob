import React from 'react';

/**
 * Filtering Pipeline - visualizes token progression through filtering stages
 */

function FilteringPipeline({ viabilityQueue, lightMonitoring, activeMonitoring }) {
  // Calculate pipeline metrics
  const totalTokens = viabilityQueue + lightMonitoring + activeMonitoring;
  const viabilityPercent = totalTokens > 0 ? (viabilityQueue / totalTokens) * 100 : 0;
  const lightPercent = totalTokens > 0 ? (lightMonitoring / totalTokens) * 100 : 0;
  const activePercent = totalTokens > 0 ? (activeMonitoring / totalTokens) * 100 : 0;
  
  return (
    <div className="card filtering-pipeline">
      <div className="card-header">
        <div className="card-title">
          <span className="icon">🔍</span>
          Filtering Pipeline
        </div>
        <div className="total-count">
          {totalTokens} tokens
        </div>
      </div>
      
      <div className="card-body">
        <div className="pipeline-visualization">
          <div className="pipeline-flow">
            {/* Arrows connecting stages */}
            <div className="pipeline-arrow"></div>
            <div className="pipeline-arrow"></div>
          </div>
          
          <div className="pipeline-stages">
            {/* Stage 1: Viability Queue */}
            <div className="pipeline-stage">
              <div className="stage-header">
                <div className="stage-name">Viability Check</div>
                <div className="stage-count">{viabilityQueue}</div>
              </div>
              <div className="stage-description">
                Checking on-chain data for newly detected tokens
              </div>
              <div className="stage-timer">30 second validation</div>
            </div>
            
            {/* Stage 2: Light Monitoring */}
            <div className="pipeline-stage">
              <div className="stage-header">
                <div className="stage-name">Light Monitoring</div>
                <div className="stage-count">{lightMonitoring}</div>
              </div>
              <div className="stage-description">
                Tracking initial momentum and metrics
              </div>
              <div className="stage-timer">2 minute assessment</div>
            </div>
            
            {/* Stage 3: Active Monitoring */}
            <div className="pipeline-stage">
              <div className="stage-header">
                <div className="stage-name">Active Monitoring</div>
                <div className="stage-count">{activeMonitoring}</div>
              </div>
              <div className="stage-description">
                Full metric tracking with opportunity scoring
              </div>
              <div className="stage-timer">Real-time updates</div>
            </div>
          </div>
          
          <div className="pipeline-progress">
            <div className="progress-bar pipeline-bar">
              <div 
                className="progress-fill viability-fill" 
                style={{ width: `${viabilityPercent}%` }}
              ></div>
              <div 
                className="progress-fill light-fill" 
                style={{ 
                  width: `${lightPercent}%`,
                  left: `${viabilityPercent}%`  
                }}
              ></div>
              <div 
                className="progress-fill active-fill" 
                style={{ 
                  width: `${activePercent}%`,
                  left: `${viabilityPercent + lightPercent}%`  
                }}
              ></div>
            </div>
          </div>
        </div>
        
        {/* Token Flow Animation */}
        <div className="token-flow-animation">
          {activeMonitoring > 0 && (
            <div className="token-particle active"></div>
          )}
          {lightMonitoring > 0 && (
            <div className="token-particle light"></div>
          )}
          {viabilityQueue > 0 && (
            <div className="token-particle viability"></div>
          )}
        </div>
      </div>
    </div>
  );
}

export default FilteringPipeline;
