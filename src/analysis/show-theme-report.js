// show-theme-report.js - Display theme discovery report
// Run this with: node src/analysis/show-theme-report.js

import { generateThemeDiscoveryReport } from './themeDiscovery.js';

console.log('Loading theme discovery data...\n');

generateThemeDiscoveryReport();

console.log('💡 TIP: Let the analyzer run for a few hours to collect more data!');
console.log('💡 Run this command periodically to see new theme discoveries.\n');

process.exit(0);
