// ERROR HANDLING UTILITIES - Add these at the top of app.js after the state variables

// Safe DOM element getter - returns null instead of throwing error
function safeGetElement(id) {
  try {
    const element = document.getElementById(id);
    if (!element) {
      console.warn(`⚠️ Element not found: ${id}`);
    }
    return element;
  } catch (error) {
    console.error(`❌ Error getting element ${id}:`, error);
    return null;
  }
}

// Safe DOM query selector - returns null instead of throwing error
function safeQuerySelector(selector, context = document) {
  try {
    return context.querySelector(selector);
  } catch (error) {
    console.error(`❌ Error with selector ${selector}:`, error);
    return null;
  }
}

// Safe DOM query selector all - returns empty array instead of throwing error
function safeQuerySelectorAll(selector, context = document) {
  try {
    return Array.from(context.querySelectorAll(selector));
  } catch (error) {
    console.error(`❌ Error with selector ${selector}:`, error);
    return [];
  }
}

// Validate token data has minimum required fields
function isValidTokenData(tokenData) {
  if (!tokenData || typeof tokenData !== 'object') {
    console.warn('⚠️ Invalid token data: not an object');
    return false;
  }
  
  // Must have at least a mint address OR a name
  if (!tokenData.mint && !tokenData.name) {
    console.warn('⚠️ Invalid token data: missing both mint and name');
    return false;
  }
  
  return true;
}

// Safe data access with default value
function safeGet(obj, path, defaultValue = null) {
  try {
    const keys = path.split('.');
    let result = obj;
    
    for (const key of keys) {
      if (result === null || result === undefined) {
        return defaultValue;
      }
      result = result[key];
    }
    
    return result !== undefined ? result : defaultValue;
  } catch (error) {
    return defaultValue;
  }
}

// Show error toast notification to user
function showErrorToast(message, duration = 3000) {
  try {
    // Check if toast container exists, create if not
    let toastContainer = safeGetElement('error-toast-container');
    
    if (!toastContainer) {
      toastContainer = document.createElement('div');
      toastContainer.id = 'error-toast-container';
      toastContainer.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        z-index: 10000;
        display: flex;
        flex-direction: column;
        gap: 10px;
      `;
      document.body.appendChild(toastContainer);
    }
    
    // Create toast element
    const toast = document.createElement('div');
    toast.className = 'error-toast';
    toast.style.cssText = `
      background: var(--error, #ef4444);
      color: white;
      padding: 12px 20px;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      min-width: 250px;
      animation: slideIn 0.3s ease-out;
    `;
    toast.textContent = `❌ ${message}`;
    
    // Add animation keyframes if not already present
    if (!document.getElementById('toast-animations')) {
      const style = document.createElement('style');
      style.id = 'toast-animations';
      style.textContent = `
        @keyframes slideIn {
          from {
            transform: translateX(400px);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }
        @keyframes slideOut {
          from {
            transform: translateX(0);
            opacity: 1;
          }
          to {
            transform: translateX(400px);
            opacity: 0;
          }
        }
      `;
      document.head.appendChild(style);
    }
    
    // Add to container
    toastContainer.appendChild(toast);
    
    // Remove after duration
    setTimeout(() => {
      toast.style.animation = 'slideOut 0.3s ease-in';
      setTimeout(() => {
        if (toast.parentElement) {
          toast.remove();
        }
      }, 300);
    }, duration);
    
  } catch (error) {
    // If toast system fails, fall back to console
    console.error('Toast failed:', message);
  }
}

// Show success toast notification
function showSuccessToast(message, duration = 2000) {
  try {
    let toastContainer = safeGetElement('error-toast-container');
    
    if (!toastContainer) {
      toastContainer = document.createElement('div');
      toastContainer.id = 'error-toast-container';
      toastContainer.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        z-index: 10000;
        display: flex;
        flex-direction: column;
        gap: 10px;
      `;
      document.body.appendChild(toastContainer);
    }
    
    const toast = document.createElement('div');
    toast.style.cssText = `
      background: var(--success, #10b981);
      color: white;
      padding: 12px 20px;
      border-radius: 8px;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      min-width: 250px;
      animation: slideIn 0.3s ease-out;
    `;
    toast.textContent = `✅ ${message}`;
    
    toastContainer.appendChild(toast);
    
    setTimeout(() => {
      toast.style.animation = 'slideOut 0.3s ease-in';
      setTimeout(() => {
        if (toast.parentElement) {
          toast.remove();
        }
      }, 300);
    }, duration);
    
  } catch (error) {
    console.error('Success toast failed:', message);
  }
}

// Wrap async function with error handling
function withErrorHandling(fn, errorMessage = 'Operation failed') {
  return async function(...args) {
    try {
      return await fn.apply(this, args);
    } catch (error) {
      console.error(`❌ ${errorMessage}:`, error);
      console.error('Stack trace:', error.stack);
      showErrorToast(errorMessage);
      return null;
    }
  };
}
