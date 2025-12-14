require('dotenv').config();
const ScyllaDb = require('../src/utils/ScyllaDb');
const tableSchemas = require('../src/configs/tableSchemas');
const readline = require('readline');

/**
 * Cleanup test data from KYC database
 * Removes all records where testing: true
 */

async function cleanupTestData(dryRun = false) {
  console.log('\n========================================');
  console.log('  Cleanup Test Data');
  console.log('========================================\n');

  try {
    // Configure ScyllaDB
    ScyllaDb.configure({
      endpoint: process.env.SCYLLA_ALTERNATOR_ENDPOINT || 'http://localhost:8000/',
      port: 8000,
      region: process.env.SCYLLA_ACCESS_REGION || 'us-east-1',
      key: process.env.SCYLLA_ACCESS_KEY || '',
      secret: process.env.SCYLLA_ACCESS_PASSWORD || ''
    });

    // Load table schemas
    await ScyllaDb.loadTableConfigs(require.resolve('../src/configs/tableSchemas.js'));
    
    const table = 'kyc_shufti';
    
    console.log('[1/4] Checking table existence...');
    const tables = await ScyllaDb.listTables();
    if (!tables.includes(table)) {
      console.error(`❌ Table "${table}" does not exist.`);
      process.exit(1);
    }
    console.log('✅ Table exists\n');

    console.log('[2/4] Scanning for test data (testing: true)...');
    
    // Scan for all items with testing flag
    const allItems = await ScyllaDb.scan(table, {
      FilterExpression: '#testing = :true',
      ExpressionAttributeNames: {
        '#testing': 'testing'
      },
      ExpressionAttributeValues: {
        ':true': true
      }
    });

    console.log(`✅ Found ${allItems.length} test records\n`);

    if (allItems.length === 0) {
      console.log('No test data found. Nothing to cleanup.');
      return;
    }

    // Group by type
    const byType = {
      verification_request: [],
      meta: [],
      webhook_event: [],
      status_change: [],
      rate_limit: []
    };

    allItems.forEach(item => {
      if (byType[item.type]) {
        byType[item.type].push(item);
      }
    });

    console.log('[3/4] Test records breakdown:');
    console.log(`  - verification_request: ${byType.verification_request.length}`);
    console.log(`  - meta: ${byType.meta.length}`);
    console.log(`  - webhook_event: ${byType.webhook_event.length}`);
    console.log(`  - status_change: ${byType.status_change.length}`);
    console.log(`  - rate_limit: ${byType.rate_limit.length}`);
    console.log('');

    // Show sample records
    console.log('Sample test records:');
    const sampleCount = Math.min(5, allItems.length);
    for (let i = 0; i < sampleCount; i++) {
      const item = allItems[i];
      console.log(`  ${i + 1}. [${item.type}] ${item.pk} / ${item.sk}`);
      if (item.userId) console.log(`     userId: ${item.userId}`);
      if (item.reference) console.log(`     reference: ${item.reference}`);
      if (item.status) console.log(`     status: ${item.status}`);
    }
    if (allItems.length > sampleCount) {
      console.log(`  ... and ${allItems.length - sampleCount} more records`);
    }
    console.log('');

    if (dryRun) {
      console.log('🔍 DRY RUN - No records will be deleted');
      console.log(`Would delete ${allItems.length} test records`);
      console.log('\nTo actually delete, run: node scripts/cleanup-test-data.js --confirm\n');
      return;
    }

    // Ask for confirmation
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });

    const answer = await new Promise(resolve => {
      rl.question(`\n⚠️  Delete ${allItems.length} test records? (yes/no): `, resolve);
    });
    rl.close();

    if (answer.toLowerCase() !== 'yes') {
      console.log('\n❌ Cleanup cancelled by user\n');
      return;
    }

    console.log('\n[4/4] Deleting test records...');

    let deletedCount = 0;
    for (const item of allItems) {
      try {
        const key = { pk: item.pk, sk: item.sk };
        await ScyllaDb.deleteItem(table, key);
        deletedCount++;
        
        if (deletedCount % 10 === 0) {
          process.stdout.write(`  Deleted ${deletedCount}/${allItems.length} records...\r`);
        }
      } catch (error) {
        console.error(`\n  ⚠️  Failed to delete ${item.pk}/${item.sk}:`, error.message);
      }
    }

    console.log(`\n✅ Deleted ${deletedCount} test records\n`);

    console.log('========================================');
    console.log('  Cleanup Complete!');
    console.log('========================================\n');

  } catch (error) {
    console.error('\n❌ Error cleaning up test data:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

// Parse command line arguments
const args = process.argv.slice(2);
const dryRun = !args.includes('--confirm');

// Run if called directly
if (require.main === module) {
  cleanupTestData(dryRun).then(() => process.exit(0));
}

module.exports = cleanupTestData;









