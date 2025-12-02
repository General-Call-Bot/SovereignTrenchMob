import React, { useState, useEffect } from 'react';
import './App.css';
import Header from './components/Header';
import MetaTrends from './components/MetaTrends';
import FilteringPipeline from './components/FilteringPipeline';
import Opportunities from './components/Opportunities';
import Portfolio from './components/Portfolio';
import Recommendations from './components/Recommendations';
import LearningInsights from './components/LearningInsights';

/**
 * Main Dashboard Application
 * Single-page comprehensive view of all intelligence
 */

function App() {
  // WebSocket connection
  const [ws, setWs] = useState(null);
  const [connected, setConnected] = useState(false);
  
  // Dashboard state
  const [systemStatus, setSystemStatus] = useState(null);
  const [metaTrends, setMetaTrends] = useState([]);
  const [opportunities, setOpportunities] = useState([]);
  const [positions, setPositions] = useState([]);
  const [recommendations, setRecommendations] = useState([]);
  const [learning, setLearning] = useState(null);
  
  // Initialize WebSocket connection
  useEffect(() => {
    const websocket = new WebSocket(`ws://${window.location.hostname}:${window.location.port}`);
    
    websocket.onopen = () => {
      console.log('Connected to dashboard WebSocket');
      setConnected(true);
      setWs(websocket);
    };
    
    websocket.onclose = () => {
      console.log('Disconnected from dashboard');
      setConnected(false);
      
      // Attempt reconnection after 3 seconds
      setTimeout(() => {
        window.location.reload();
      }, 3000);
    };
    
    websocket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      handleWebSocketMessage(message);
    };
    
    return () => {
      if (websocket) websocket.close();
    };
  }, []);
  
  // Handle real-time WebSocket messages
  const handleWebSocketMessage = (message) => {
    switch (message.type) {
      case 'connected':
        console.log('WebSocket handshake complete');
        fetchInitialData();
        break;
        
      case 'meta_detected':
        // New meta trend - refresh meta list
        fetchMetaTrends();
        break;
        
      case 'meta_status_change':
        // Meta status changed - update in place
        setMetaTrends(prev => prev.map(meta => 
          meta.name === message.data.name 
            ? { ...meta, status: message.data.newStatus }
            : meta
        ));
        break;
        
      case 'opportunity_detected':
        // High-value opportunity - refresh opportunities
        fetchOpportunities();
        break;
        
      case 'recommendation':
        // New recommendation - refresh list
        fetchRecommendations();
        break;
        
      case 'position_entered':
        // Position entered - refresh portfolio
        fetchPositions();
        break;
        
      case 'position_update':
        // Position P&L changed - update in place
        setPositions(prev => prev.map(pos =>
          pos.mintAddress === message.data.mintAddress
            ? { ...pos, 
                currentPrice: message.data.currentPrice,
                plPercent: message.data.plPercent
              }
            : pos
        ));
        break;
        
      case 'position_alert':
        // Position alert - visual/audio notification
        showPositionAlert(message.data);
        break;
        
      case 'position_closed':
        // Position closed - refresh portfolio and learning
        fetchPositions();
        fetchLearningInsights();
        break;

      case 'system_status':
        // System status update
        setSystemStatus(message.data);
        break;
        
      case 'portfolio_update':
        // Portfolio updated
        fetchPositions();
        break;
        
      default:
        console.log('Unknown message type:', message.type);
    }
  };
  
  // Fetch initial data on connection
  const fetchInitialData = async () => {
    await Promise.all([
      fetchSystemStatus(),
      fetchMetaTrends(),
      fetchOpportunities(),
      fetchPositions(),
      fetchRecommendations(),
      fetchLearningInsights()
    ]);
  };
  
  // API fetch functions
  const fetchSystemStatus = async () => {
    try {
      const response = await fetch('/api/dashboard/status');
      if (!response.ok) throw new Error(`HTTP error ${response.status}`);
      const data = await response.json();
      setSystemStatus(data);
    } catch (error) {
      console.error('Failed to fetch system status:', error);
    }
  };
  
  const fetchMetaTrends = async () => {
    try {
      const response = await fetch('/api/dashboard/meta-trends');
      if (!response.ok) throw new Error(`HTTP error ${response.status}`);
      const data = await response.json();
      setMetaTrends(data.trends);
    } catch (error) {
      console.error('Failed to fetch meta trends:', error);
    }
  };
  
  const fetchOpportunities = async () => {
    try {
      const response = await fetch('/api/dashboard/opportunities');
      if (!response.ok) throw new Error(`HTTP error ${response.status}`);
      const data = await response.json();
      setOpportunities(data.opportunities);
    } catch (error) {
      console.error('Failed to fetch opportunities:', error);
    }
  };
  
  const fetchPositions = async () => {
    try {
      const response = await fetch('/api/dashboard/positions');
      if (!response.ok) throw new Error(`HTTP error ${response.status}`);
      const data = await response.json();
      setPositions(data.positions);
    } catch (error) {
      console.error('Failed to fetch positions:', error);
    }
  };
  
  const fetchRecommendations = async () => {
    try {
      const response = await fetch('/api/dashboard/recommendations');
      if (!response.ok) throw new Error(`HTTP error ${response.status}`);
      const data = await response.json();
      setRecommendations(data.recommendations);
    } catch (error) {
      console.error('Failed to fetch recommendations:', error);
    }
  };
  
  const fetchLearningInsights = async () => {
    try {
      const response = await fetch('/api/dashboard/learning');
      if (!response.ok) throw new Error(`HTTP error ${response.status}`);
      const data = await response.json();
      setLearning(data);
    } catch (error) {
      console.error('Failed to fetch learning insights:', error);
    }
  };
  
  const showPositionAlert = (alertData) => {
    // Create a toast notification
    const alertElement = document.createElement('div');
    alertElement.className = `position-alert ${alertData.alertType}`;
    
    alertElement.innerHTML = `
      <div class="alert-header">${alertData.tokenName} Alert</div>
      <div class="alert-message">${alertData.message}</div>
      <div class="alert-pl">${alertData.plPercent > 0 ? '+' : ''}${alertData.plPercent.toFixed(2)}%</div>
    `;
    
    document.body.appendChild(alertElement);
    
    // Play sound for critical alerts
    if (['stop_hit', 'target_hit'].includes(alertData.alertType)) {
      const audio = new Audio('/alert.mp3');
      audio.play().catch(e => console.log('Audio play prevented:', e));
    }
    
    // Remove after 5 seconds
    setTimeout(() => {
      alertElement.classList.add('fade-out');
      setTimeout(() => alertElement.remove(), 500);
    }, 5000);
  };
  
  // Periodic refresh for non-real-time data (every 30 seconds)
  useEffect(() => {
    if (!connected) return;
    
    const interval = setInterval(() => {
      fetchSystemStatus();
      fetchLearningInsights();
    }, 30000);
    
    return () => clearInterval(interval);
  }, [connected]);

  return (
    <div className="App">
      <Header 
        connected={connected}
        systemStatus={systemStatus}
      />
      
      <div className="dashboard-content">
        <div className="top-row">
          <MetaTrends trends={metaTrends} />
          
          <FilteringPipeline 
            viabilityQueue={systemStatus?.filtering?.viabilityQueue || 0}
            lightMonitoring={systemStatus?.filtering?.lightMonitoring || 0}
            activeMonitoring={systemStatus?.filtering?.activeMonitoring || 0}
          />
        </div>
        
        <div className="main-grid">
          <div className="left-column">
            <Opportunities opportunities={opportunities} />
            <Recommendations recommendations={recommendations} />
          </div>
          
          <div className="right-column">
            <Portfolio 
              positions={positions}
              summary={systemStatus?.portfolio}
            />
            <LearningInsights learning={learning} />
          </div>
        </div>
      </div>
    </div>
  );
}

export default App;
