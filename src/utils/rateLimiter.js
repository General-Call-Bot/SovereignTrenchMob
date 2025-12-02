/**
 * Simple rate limiter to prevent overwhelming APIs
 */

class RateLimiter {
  constructor(maxRequests, windowMs) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
    this.requests = new Map(); // service -> array of timestamps
  }
  
  async checkLimit(serviceName) {
    if (!this.requests.has(serviceName)) {
      this.requests.set(serviceName, []);
    }
    
    const now = Date.now();
    const serviceRequests = this.requests.get(serviceName);
    
    // Remove old requests outside the window
    const recentRequests = serviceRequests.filter(
      timestamp => now - timestamp < this.windowMs
    );
    
    this.requests.set(serviceName, recentRequests);
    
    if (recentRequests.length >= this.maxRequests) {
      // Hit rate limit - wait before allowing request
      const oldestRequest = recentRequests[0];
      const waitTime = this.windowMs - (now - oldestRequest);
      
      if (waitTime > 0) {
        await new Promise(resolve => setTimeout(resolve, waitTime));
      }
    }
    
    // Record this request
    recentRequests.push(now);
    this.requests.set(serviceName, recentRequests);
  }
}

// Create limiters for different services
export const heliusLimiter = new RateLimiter(100, 60000); // 100 req/min
export const solscanLimiter = new RateLimiter(50, 60000); // 50 req/min

export default RateLimiter;
