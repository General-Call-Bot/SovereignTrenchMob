// Quick keyword test (no AI)
import { detectThemeSync } from './src/analysis/themeDetector.js';

const tests = [
  "Almost Intelligent",
  "IACOIN", 
  "Humanoid Robot Markets",
  "ElonPepe",
  "DogeMoon",
  "TrumpCoin",
  "prediction market"
];

console.log('🔍 KEYWORD MATCHING TEST (No AI)\n');

tests.forEach(name => {
  const theme = detectThemeSync(name);
  console.log(`"${name}" → ${theme}`);
});
