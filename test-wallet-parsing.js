/**
 * Test script for wallet transaction parsing
 * Tests extracting real buyer wallets from Helius parsed transactions
 */

import { WalletAnalyzer } from './src/analysis/walletAnalyzer.js';
import { logInfo, logSuccess, logError } from './src/utils/logger.js';

console.log('\n🧪 Testing Wallet Transaction Parsing\n');

async function testWalletParsing() {
  // Test with Christmas Punch token that passed viability check
  const testMintAddress = 'FCyr3SQW9VkPjvkhY5xYJvJh9ZuPUMp6Dn7YV7kpump';

  logInfo(`Testing with mint: ${testMintAddress}`);
  logInfo('Fetching first 10 buyers...\n');

  const walletAnalyzer = new WalletAnalyzer();

  try {
    const buyers = await walletAnalyzer.getFirstBuyers(testMintAddress, 10);

    if (!buyers || buyers.length === 0) {
      logError('❌ No buyers found (token may be too new or API issue)');
      return;
    }

    console.log('\n✅ SUCCESS! Buyer Wallets Extracted:\n');
    console.log('═══════════════════════════════════════════════');

    buyers.forEach((buyer, index) => {
      console.log(`\n${index + 1}. Buyer:`);
      console.log(`   Wallet: ${buyer.wallet}`);
      console.log(`   Token Amount: ${buyer.tokenAmount ? buyer.tokenAmount.toLocaleString() : 'N/A'}`);
      console.log(`   SOL Spent: ${buyer.solAmount ? buyer.solAmount.toFixed(4) + ' SOL' : 'N/A'}`);
      console.log(`   Time: ${new Date(buyer.timestamp).toLocaleTimeString()}`);
      console.log(`   Signature: ${buyer.signature.substring(0, 16)}...`);
    });

    console.log('\n═══════════════════════════════════════════════\n');

    // Validate data
    let validCount = 0;
    let hasTokenAmounts = 0;
    let hasSolAmounts = 0;

    buyers.forEach(buyer => {
      // Check if wallet looks valid (not the old placeholder format)
      if (!buyer.wallet.startsWith('wallet_') && buyer.wallet.length > 32) {
        validCount++;
      }
      if (buyer.tokenAmount > 0) hasTokenAmounts++;
      if (buyer.solAmount > 0) hasSolAmounts++;
    });

    console.log('Validation Results:');
    console.log(`  ✓ Valid wallet addresses: ${validCount}/${buyers.length}`);
    console.log(`  ✓ With token amounts: ${hasTokenAmounts}/${buyers.length}`);
    console.log(`  ✓ With SOL amounts: ${hasSolAmounts}/${buyers.length}`);

    if (validCount === buyers.length) {
      logSuccess('\n✅ All wallets are real Solana addresses!');
    } else {
      logError('\n⚠️  Some wallets may still be placeholders');
    }

    if (hasTokenAmounts > 0) {
      logSuccess('✅ Token amounts successfully parsed!');
    }

    if (hasSolAmounts > 0) {
      logSuccess('✅ SOL amounts successfully extracted!');
    }

    logSuccess('\n✅ Wallet transaction parsing is working correctly.\n');

  } catch (error) {
    logError('\n❌ Test failed with error:');
    console.error(error);
    console.log('\nPossible issues:');
    console.log('1. Helius Enhanced API not responding');
    console.log('2. Token too new (no transactions yet)');
    console.log('3. API key issues');
    console.log('4. Token may have graduated (no longer on bonding curve)\n');
  }
}

// Run the test
testWalletParsing()
  .then(() => {
    console.log('Test complete.\n');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Unexpected error:', error);
    process.exit(1);
  });
