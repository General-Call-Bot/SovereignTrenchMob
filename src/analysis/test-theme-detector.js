// test-theme-detector.js - Quick test of the enhanced theme detector
// Run this with: node src/analysis/test-theme-detector.js

import { detectTheme } from './themeDetector.js';

// Test tokens from your screenshot that were labeled as "OTHER"
const testTokens = [
  "Almost Intelligent",       // Should be AI
  "IACOIN",                   // Should be AI  
  "Humanoid Robot Markets",   // Should be AI
  "prediction market on BNB Chain", // Should be DEGEN
  "Dump.fun",                 // Should be PUMP
  "100 bagger vs 1 Robot",    // Should be AI or DEGEN
  "Temple Coin",              // Probably still OTHER
  "Baby Spark",               // Probably still OTHER
  "ElonPepe",                 // Should be ELON
  "DogeMoon",                 // Should be DOGE
  "TrumpCoin"                 // Should be TRUMP
];

console.log('Testing Enhanced Theme Detector...\n');
console.log('Format: Token Name → Detected Theme\n');

// Test each token
for (const tokenName of testTokens) {
  const theme = await detectTheme(tokenName);
  const icon = theme !== 'OTHER' ? '✅' : '⚠️';
  console.log(`${icon} "${tokenName}" → ${theme}`);
}

console.log('\n✅ = Categorized');
console.log('⚠️ = Still OTHER (might need AI or just truly random)\n');
