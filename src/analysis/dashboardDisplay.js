// dashboardDisplay.js - Displays the meta analysis dashboard
// Shows theme breakdown, graduation rates, and opportunities

import Table from 'cli-table3';
import chalk from 'chalk';
import { getThemeStats, getPreviousSnapshot } from '../database/queries.js';
import { formatPercent, getTrendArrow, getFireEmoji } from '../utils/formatters.js';
import { logSeparator } from '../utils/logger.js';

/**
 * Display the dashboard
 * @param {number} timeWindowMinutes - Time window to analyze (default: 60)
 * @param {number} maxRows - Maximum number of theme rows to display (default: 30)
 */
export async function displayDashboard(timeWindowMinutes = 60, maxRows = 30) {
  try {
    // Get current theme statistics
    const themeStats = await getThemeStats(timeWindowMinutes);
    
    if (themeStats.length === 0) {
      console.log(chalk.yellow('No data available for dashboard'));
      return;
    }
    
    // Sort by launch count and limit to maxRows
    const topThemes = themeStats
      .sort((a, b) => parseInt(b.total_launches) - parseInt(a.total_launches))
      .slice(0, maxRows);
    
    // Calculate total launches
    const totalLaunches = themeStats.reduce((sum, stat) => sum + parseInt(stat.total_launches), 0);
    
    // Create header
    logSeparator();
    const currentTime = new Date().toLocaleTimeString('en-US', { 
      hour: 'numeric', 
      minute: '2-digit',
      hour12: true 
    });
    console.log(chalk.bold.cyan(`CURRENT META ANALYSIS - Last ${timeWindowMinutes} Minutes (Updated: ${currentTime})`));
    console.log(chalk.white(`Total Tokens Launched: ${totalLaunches.toLocaleString()}`));
    console.log(chalk.gray(`Showing Top ${topThemes.length} Active Themes\n`));

    // Create dynamic table with flexible column widths
    const table = new Table({
      head: ['Theme', 'Launches', '% of Total', 'Graduated', 'Grad Rate', 'Avg Time'],
      colWidths: [20, 12, 14, 13, 16, 16],
      style: {
        head: ['cyan', 'bold'],
        border: ['gray']
      }
    });
    
    // Populate table rows with data and trend arrows
    for (const stat of topThemes) {
      const theme = stat.theme;
      const launches = parseInt(stat.total_launches);
      const graduated = parseInt(stat.total_graduated);
      const gradRate = graduated / launches;
      const avgTime = parseFloat(stat.avg_time_to_grad) || 0;
      const percentOfTotal = launches / totalLaunches;
      
      // Get previous snapshot for trend comparison
      const prevSnapshot = await getPreviousSnapshot(theme, `${timeWindowMinutes}min`);
      const trendArrow = prevSnapshot ? getTrendArrow(percentOfTotal, prevSnapshot.percent_of_total) : '';
      const fireEmoji = getFireEmoji(gradRate);
      
      // Format average time
      const avgTimeStr = avgTime > 0 ? `${Math.round(avgTime)} min` : '-';
      
      table.push([
        theme,
        launches.toLocaleString(),
        formatPercent(percentOfTotal) + ' ' + trendArrow,
        graduated.toLocaleString(),
        formatPercent(gradRate) + ' ' + fireEmoji,
        avgTimeStr
      ]);
    }

    console.log(table.toString());
    
    // Legend
    console.log(chalk.gray('\n⬆️⬇️ = Trend change from previous snapshot'));
    console.log(chalk.gray('🔥 = High graduation rate (>10%)\n'));
    
    // Find best opportunity (high grad rate, decent volume, fast)
    const opportunities = topThemes
      .filter(s => {
        const launches = parseInt(s.total_launches);
        const graduated = parseInt(s.total_graduated);
        const gradRate = graduated / launches;
        // Must have at least 3 launches and 1 graduation
        return launches >= 3 && graduated >= 1 && gradRate > 0;
      })
      .map(s => {
        const launches = parseInt(s.total_launches);
        const graduated = parseInt(s.total_graduated);
        const gradRate = graduated / launches;
        const avgTime = parseFloat(s.avg_time_to_grad) || 999;
        const percentOfTotal = launches / totalLaunches;
        
        return {
          theme: s.theme,
          gradRate,
          percentOfTotal,
          avgTime,
          launches,
          // Score formula: prioritize grad rate, but require volume
          score: (gradRate * 100) + (launches * 0.5) - (avgTime * 0.1)
        };
      })
      .sort((a, b) => b.score - a.score);
    
    if (opportunities.length > 0) {
      const best = opportunities[0];
      
      // Only show "AVOID" if there's a clearly bad performer (last place with low grad rate)
      const worst = opportunities[opportunities.length - 1];
      const shouldShowAvoid = worst.gradRate < 0.05 && opportunities.length > 3; // Less than 5% grad rate
      
      console.log(chalk.green.bold('🎯 BEST OPPORTUNITY: ') + 
        chalk.white(best.theme) + 
        chalk.gray(` (Grad: ${formatPercent(best.gradRate)}, Launches: ${best.launches}, Avg: ${Math.round(best.avgTime)}min)`));
      
      if (shouldShowAvoid) {
        console.log(chalk.red.bold('⚠️  AVOID: ') + 
          chalk.white(worst.theme) + 
          chalk.gray(` (Low grad rate: ${formatPercent(worst.gradRate)})`));
      }
    }
    
    logSeparator();
    
  } catch (error) {
    console.error('Error displaying dashboard:', error);
  }
}

export default { displayDashboard };
