import { logInfo, logWarning, logError } from '../utils/logger.js';

/**
 * Monitor health of market data sources
 */

class DataHealthMonitor {
  constructor() {
    this.stats = {
      helius: { success: 0, failure: 0, lastError: null },
      solscan: { success: 0, failure: 0, lastError: null },
      totalFetches: 0,
      cacheHits: 0
    };
  }
  
  recordSuccess(source) {
    this.stats[source].success++;
    this.stats.totalFetches++;
  }
  
  recordFailure(source, error) {
    this.stats[source].failure++;
    this.stats[source].lastError = error;
    this.stats.totalFetches++;
  }
  
  recordCacheHit() {
    this.stats.cacheHits++;
  }
  
  getHealthReport() {
    const heliusHealth = this.calculateHealth('helius');
    const solscanHealth = this.calculateHealth('solscan');
    
    return {
      helius: {
        health: heliusHealth.toFixed(1) + '%',
        success: this.stats.helius.success,
        failure: this.stats.helius.failure
      },
      solscan: {
        health: solscanHealth.toFixed(1) + '%',
        success: this.stats.solscan.success,
        failure: this.stats.solscan.failure
      },
      cacheEfficiency: this.calculateCacheEfficiency().toFixed(1) + '%',
      totalFetches: this.stats.totalFetches
    };
  }
  
  calculateHealth(source) {
    const total = this.stats[source].success + this.stats[source].failure;
    if (total === 0) return 100; // No failures yet
    return (this.stats[source].success / total) * 100;
  }
  
  calculateCacheEfficiency() {
    if (this.stats.totalFetches === 0) return 0;
    return (this.stats.cacheHits / this.stats.totalFetches) * 100;
  }
  
  logHealth() {
    const report = this.getHealthReport();
    logInfo('📊 Data Health Report:');
    logInfo(`   Helius: ${report.helius.health} (${report.helius.success} success, ${report.helius.failure} failure)`);
    logInfo(`   Solscan: ${report.solscan.health} (${report.solscan.success} success, ${report.solscan.failure} failure)`);
    logInfo(`   Cache efficiency: ${report.cacheEfficiency}`);
    logInfo(`   Total fetches: ${report.totalFetches}`);
  }
}

export const dataHealthMonitor = new DataHealthMonitor();
export default dataHealthMonitor;
