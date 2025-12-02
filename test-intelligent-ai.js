// test-intelligent-ai.js - Test the new intelligent theme detection
// Run this to verify the AI is working and discovering themes properly

import { detectThemeIntelligent, getThemeMemoryStats } from './src/analysis/intelligentThemeAI.js';
import chalk from 'chalk';

console.log(chalk.cyan.bold('\n🧠 TESTING INTELLIGENT AI THEME DETECTION\n'));

// Test cases representing various crypto token types
const testTokens = [
  // AI/Bot related (should all consolidate to AI_BOTS)
  { name: 'Clanker Bot', symbol: 'CLANK', description: 'Autonomous AI agent on Clanker platform' },
  { name: 'ChatGPT Coin', symbol: 'GPT', description: 'AI powered trading assistant' },
  { name: 'Robot House', symbol: 'ROBOT', description: 'Automated trading bot system' },
  { name: 'Terminal Agent', symbol: 'TERM', description: 'AI agent making trades' },
  
  // Meme characters
  { name: 'Pepe King', symbol: 'PEPEK', description: 'The king of all Pepes, sad frog meme' },
  { name: 'Wojak Doomer', symbol: 'DOOM', description: 'Feels bad man, doomer wojak meme' },
  { name: 'Doge to the Moon', symbol: 'DOGE', description: 'Much wow, very moon' },
  { name: 'Grumpy Cat', symbol: 'GRUMP', description: 'Internet famous grumpy cat meme' },
  
  // Degen/Trading (should consolidate)
  { name: 'Diamond Hands', symbol: 'HODL', description: 'For degens who never sell, aping into everything' },
  { name: '100x Gem Hunter', symbol: 'GEM', description: 'Moon mission activated, pump it' },
  { name: 'Ape Together', symbol: 'APE', description: 'YOLO trades, gambling on shitcoins' },
  
  // Celebrities
  { name: 'Elon Mars Mission', symbol: 'ELON', description: 'To Mars with SpaceX and Tesla' },
  { name: 'Trump MAGA', symbol: 'MAGA', description: 'Make crypto great again' },
  
  // Other categories
  { name: 'Pizza Token', symbol: 'PIZZA', description: 'Delivering gains faster than pizza' },
  { name: 'Solana Speed', symbol: 'SOLSPD', description: 'Fast like Solana blockchain' },
  
  // Edge cases (should NOT be CLANKER or DENOUNCEMENT)
  { name: 'Meng The Lion', symbol: 'LION', description: 'King of the jungle vibes' },
  { name: 'uncle bot ceo', symbol: 'CEO', description: '' }
];

// Run tests
console.log(chalk.yellow('Testing tokens...\n'));

async function runTests() {
  for (const token of testTokens) {
    const result = await detectThemeIntelligent(token.name, token.description, token.symbol);
    
    // Color code by confidence
    let confidenceColor = chalk.green;
    if (result.confidence < 0.7) confidenceColor = chalk.yellow;
    if (result.confidence < 0.5) confidenceColor = chalk.red;
    
    console.log(chalk.white.bold(`📊 ${token.name} (${token.symbol})`));
    console.log(chalk.gray(`   Description: ${token.description || 'None'}`));
    console.log(confidenceColor(`   → Theme: ${result.theme} (${(result.confidence * 100).toFixed(0)}% confidence)`));
    console.log(chalk.gray(`   → Reasoning: ${result.reasoning}\n`));
  }
  
  // Show theme memory stats
  console.log(chalk.cyan.bold('\n📚 THEME MEMORY STATS:\n'));
  const stats = getThemeMemoryStats();
  
  console.log(chalk.white(`Total Themes Discovered: ${stats.totalThemes}`));
  console.log(chalk.white(`Recent Decisions: ${stats.recentDecisions.length}\n`));
  
  if (stats.topThemes.length > 0) {
    console.log(chalk.yellow('Discovered Themes (showing consolidation):\n'));
    stats.topThemes.slice(0, 15).forEach(theme => {
      console.log(chalk.white(`  ${theme.name.padEnd(20)} ${theme.count} tokens`));
      console.log(chalk.gray(`    Examples: ${theme.examples.slice(0, 3).join(', ')}\n`));
    });
  }
  
  // Check for consolidation success
  const hasAIBots = stats.topThemes.find(t => t.name === 'AI_BOTS');
  const hasDuplicateAI = stats.topThemes.find(t => 
    t.name === 'AI' || t.name === 'ROBOTS' || t.name === 'AI_AGENTS'
  );
  
  console.log(chalk.cyan.bold('🔍 CONSOLIDATION CHECK:\n'));
  if (hasAIBots && !hasDuplicateAI) {
    console.log(chalk.green('  ✅ AI themes properly consolidated to AI_BOTS'));
  } else if (hasDuplicateAI) {
    console.log(chalk.yellow('  ⚠️  Found duplicate AI themes - consolidation may need tuning'));
  }
  
  const hasDenouncement = stats.topThemes.find(t => t.name === 'DENOUNCEMENT');
  if (!hasDenouncement) {
    console.log(chalk.green('  ✅ No weird themes like DENOUNCEMENT'));
  } else {
    console.log(chalk.red('  ❌ Still creating DENOUNCEMENT theme'));
  }
  
  console.log(chalk.green.bold('\n✅ Test complete! Check results above.\n'));
}

runTests().catch(error => {
  console.error(chalk.red('❌ Test failed:'), error);
  process.exit(1);
});
