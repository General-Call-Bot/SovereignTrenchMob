// formatters.js - Formats data for display (percentages, numbers, etc.)

// Format a decimal number as percentage (e.g., 0.154 -> "15.4%")
export function formatPercent(value) {
  return `${(value * 100).toFixed(1)}%`;
}

// Format a large number with commas (e.g., 1000 -> "1,000")
export function formatNumber(value) {
  return value.toLocaleString('en-US');
}

// Format minutes into readable time (e.g., 125 -> "2h 5m" or 45 -> "45m")
export function formatTime(minutes) {
  if (minutes < 60) {
    return `${Math.round(minutes)} min`;
  }
  
  const hours = Math.floor(minutes / 60);
  const mins = Math.round(minutes % 60);
  return `${hours}h ${mins}m`;
}

// Truncate a long string to specific length (e.g., for mint addresses)
export function truncate(str, maxLength = 12) {
  if (str.length <= maxLength) return str;
  return `${str.slice(0, maxLength)}...`;
}

// Get trend arrow based on change
export function getTrendArrow(currentValue, previousValue) {
  if (!previousValue) return '';
  if (currentValue > previousValue) return '⬆️';
  if (currentValue < previousValue) return '⬇️';
  return '';
}

// Get fire emoji if graduation rate is high
export function getFireEmoji(graduationRate) {
  return graduationRate > 0.10 ? '🔥' : '';
}
