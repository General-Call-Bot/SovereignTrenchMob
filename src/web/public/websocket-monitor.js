// websocket-monitor.js - Monitor and display WebSocket connection health

/**
 * Initialize WebSocket status monitoring
 * Checks the connection status every 5 seconds and displays it in the dashboard
 */
function initWebSocketMonitor() {
    // Create status indicator element if it doesn't exist
    if (!document.getElementById('ws-status-indicator')) {
        createStatusIndicator();
    }
    
    // Start periodic status checking
    fetchAndUpdateStatus();
    setInterval(fetchAndUpdateStatus, 5000);
}

/**
 * Create the status indicator UI element
 */
function createStatusIndicator() {
    const header = document.querySelector('header') || document.body;
    
    // Create container
    const container = document.createElement('div');
    container.id = 'ws-status-container';
    container.style.position = 'fixed';
    container.style.top = '10px';
    container.style.right = '15px';
    container.style.zIndex = '1000';
    container.style.display = 'flex';
    container.style.alignItems = 'center';
    container.style.backgroundColor = 'rgba(0, 0, 0, 0.7)';
    container.style.padding = '5px 10px';
    container.style.borderRadius = '4px';
    container.style.color = 'white';
    container.style.fontSize = '14px';
    
    // Create indicator dot
    const indicator = document.createElement('span');
    indicator.id = 'ws-status-indicator';
    indicator.style.display = 'inline-block';
    indicator.style.width = '10px';
    indicator.style.height = '10px';
    indicator.style.borderRadius = '50%';
    indicator.style.backgroundColor = '#999'; // Gray default
    indicator.style.marginRight = '8px';
    
    // Create status text
    const statusText = document.createElement('span');
    statusText.id = 'ws-status-text';
    statusText.textContent = 'Checking...';
    
    // Add tooltip for detailed info
    const tooltip = document.createElement('div');
    tooltip.id = 'ws-status-tooltip';
    tooltip.style.position = 'absolute';
    tooltip.style.top = '100%';
    tooltip.style.right = '0';
    tooltip.style.width = '250px';
    tooltip.style.backgroundColor = 'rgba(0, 0, 0, 0.85)';
    tooltip.style.color = 'white';
    tooltip.style.padding = '10px';
    tooltip.style.borderRadius = '4px';
    tooltip.style.fontSize = '12px';
    tooltip.style.display = 'none';
    tooltip.style.zIndex = '1001';
    tooltip.style.marginTop = '5px';
    tooltip.style.boxShadow = '0 2px 5px rgba(0,0,0,0.2)';
    tooltip.innerHTML = 'Loading details...';
    
    // Add hover behavior
    container.addEventListener('mouseenter', () => {
        tooltip.style.display = 'block';
    });
    
    container.addEventListener('mouseleave', () => {
        tooltip.style.display = 'none';
    });
    
    // Assemble the components
    container.appendChild(indicator);
    container.appendChild(statusText);
    container.appendChild(tooltip);
    
    // Add to the page
    header.appendChild(container);
}

/**
 * Fetch status from API and update the UI
 */
function fetchAndUpdateStatus() {
    fetch('/api/websocket-status')
        .then(response => response.json())
        .then(status => {
            updateStatusUI(status);
        })
        .catch(error => {
            console.error('Error fetching WebSocket status:', error);
            updateStatusUI({
                status: 'ERROR',
                isConnected: false,
                healthy: false,
                error: error.message
            });
        });
}

/**
 * Update the status indicator UI based on current status
 */
function updateStatusUI(status) {
    const indicator = document.getElementById('ws-status-indicator');
    const statusText = document.getElementById('ws-status-text');
    const tooltip = document.getElementById('ws-status-tooltip');
    
    if (!indicator || !statusText || !tooltip) return;
    
    // Update color and status text
    if (status.healthy) {
        indicator.style.backgroundColor = '#2ecc71'; // Green
        statusText.textContent = 'Connected';
    } else if (status.isConnected) {
        indicator.style.backgroundColor = '#f39c12'; // Orange/Yellow
        statusText.textContent = 'Connected (Stale)';
    } else if (status.isReconnecting) {
        indicator.style.backgroundColor = '#3498db'; // Blue
        statusText.textContent = 'Reconnecting...';
    } else {
        indicator.style.backgroundColor = '#e74c3c'; // Red
        statusText.textContent = 'Disconnected';
    }
    
    // Update tooltip with detailed information
    let tooltipHtml = '';
    
    if (status.status === 'ERROR') {
        tooltipHtml = `<strong>Error: </strong>${status.error || 'Unknown error'}`;
    } else {
        tooltipHtml = `
            <strong>Status:</strong> ${status.status}<br>
            <strong>Connected:</strong> ${status.isConnected ? 'Yes' : 'No'}<br>
            <strong>Reconnecting:</strong> ${status.isReconnecting ? 'Yes' : 'No'}<br>
            <strong>Reconnect Attempts:</strong> ${status.reconnectAttempts || 0}<br>
            <strong>Last Message:</strong> ${status.lastMessageAgeSeconds} seconds ago<br>
        `;
        
        if (status.isReconnecting) {
            tooltipHtml += `<br><em>System is automatically reconnecting...</em>`;
        } else if (!status.isConnected && status.status !== 'SHUTDOWN') {
            tooltipHtml += `<br><em>Connection lost. Automatic reconnection in progress...</em>`;
        }
    }
    
    tooltip.innerHTML = tooltipHtml;
}

// Initialize when the page loads
document.addEventListener('DOMContentLoaded', initWebSocketMonitor);

// Export for potential reuse
window.WebSocketMonitor = {
    init: initWebSocketMonitor,
    checkStatus: fetchAndUpdateStatus
};
