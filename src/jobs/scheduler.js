// scheduler.js - Manages all scheduled jobs (cleanup, snapshots, dashboard)
// Uses cron to run tasks at specific intervals

import cron from 'node-cron';
import config from '../config.js';
import { runCleanup } from './cleanup.js';
import { generateSnapshot } from '../analysis/snapshotGenerator.js';
import { displayDashboard } from '../analysis/dashboardDisplay.js';
import { checkWellness, sendMarketUpdate } from '../analysis/notificationEngine.js';
import { logInfo } from '../utils/logger.js';

let jobs = [];

/**
 * Start all scheduled jobs
 */
export function startScheduledJobs() {
  logInfo('Starting scheduled jobs...');
  
  // Cleanup job - runs every 30 minutes
  const cleanupJob = cron.schedule('*/30 * * * *', async () => {
    await runCleanup();
  });
  jobs.push(cleanupJob);
  
  // Snapshot job - runs every 5 minutes
  const snapshotJob = cron.schedule('*/5 * * * *', async () => {
    await generateSnapshot(60); // 60 minute window
  });
  jobs.push(snapshotJob);
  
  // Dashboard job - runs every 5 minutes
  const dashboardJob = cron.schedule('*/5 * * * *', async () => {
    await displayDashboard(60); // 60 minute window
  });
  jobs.push(dashboardJob);
  
  // Wellness check - runs every 15 minutes
  const wellnessJob = cron.schedule('*/15 * * * *', () => {
    checkWellness();
  });
  jobs.push(wellnessJob);
  
  // Market update - runs every 10 minutes
  const marketUpdateJob = cron.schedule('*/10 * * * *', () => {
    sendMarketUpdate();
  });
  jobs.push(marketUpdateJob);
  
  logInfo('Scheduled jobs started ✅');
}

/**
 * Stop all scheduled jobs
 */
export function stopScheduledJobs() {
  logInfo('Stopping scheduled jobs...');
  
  jobs.forEach(job => job.stop());
  jobs = [];
  
  logInfo('Scheduled jobs stopped');
}

export default { startScheduledJobs, stopScheduledJobs };
