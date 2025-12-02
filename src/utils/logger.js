// logger.js - Handles all terminal output and logging
// Makes it easy to display clean, formatted messages

import chalk from 'chalk';

// Get current time in readable format (e.g., "3:47:23 PM")
function getTimestamp() {
  return new Date().toLocaleTimeString('en-US', { 
    hour: 'numeric', 
    minute: '2-digit', 
    second: '2-digit',
    hour12: true 
  });
}

// Display a new token launch event
export function logNewToken(token) {
  const time = getTimestamp();
  const shortMint = `${token.mint.slice(0, 8)}...`;
  const shortCreator = `${token.creator_address.slice(0, 8)}...`;
  
  console.log(
    chalk.gray(time) + ' | ' +
    chalk.green('NEW') + ': ' +
    chalk.white(token.name) + ' | ' +
    chalk.yellow('Theme: ' + token.theme) + ' | ' +
    chalk.cyan('Creator: ' + shortCreator) + ' | ' +
    chalk.gray('Mint: ' + shortMint)
  );
}

// Display a graduation event
export function logGraduation(token, timeToGrad) {
  const time = getTimestamp();
  const shortMint = `${token.mint_address.slice(0, 8)}...`;
  
  console.log(
    chalk.gray(time) + ' | ' +
    chalk.magenta('🎓 GRADUATED') + ': ' +
    chalk.white(token.name) + ' | ' +
    chalk.yellow('Theme: ' + token.theme) + ' | ' +
    chalk.blue(`Time to Grad: ${timeToGrad} min`) + ' | ' +
    chalk.gray('Mint: ' + shortMint)
  );
}

// Display general info messages
export function logInfo(message) {
  console.log(chalk.blue('ℹ️  ' + message));
}

// Display success messages
export function logSuccess(message) {
  console.log(chalk.green('✅ ' + message));
}

// Display warning messages
export function logWarning(message) {
  console.log(chalk.yellow('⚠️  ' + message));
}

// Display error messages
export function logError(message, error = null) {
  console.log(chalk.red('❌ ' + message));
  if (error) {
    console.log(chalk.red('   Details: ' + error.message));
  }
}

// Display system status
export function logStatus(component, status) {
  const statusColor = status === 'connected' || status === 'running' ? chalk.green : chalk.yellow;
  console.log(chalk.gray(`[${component}]`) + ' ' + statusColor(status));
}

// Clear the console
export function clearConsole() {
  console.clear();
}

// Display a separator line
export function logSeparator() {
  console.log(chalk.gray('═'.repeat(80)));
}
