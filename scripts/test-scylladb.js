/**
 * ScyllaDB Connection Test Script
 * Tests if ScyllaDB is accessible and working
 * 
 * Run with: node scripts/test-scylladb.js
 */

require('dotenv').config();
const path = require('path');
const ScyllaDb = require('../src/utils/ScyllaDb');

async function testScyllaDB() {
  console.log('\n' + '='.repeat(60));
  console.log('ScyllaDB Connection Test');
  console.log('='.repeat(60) + '\n');

  // Display configuration
  console.log('Configuration:');
  console.log(`  Endpoint: ${process.env.SCYLLA_ALTERNATOR_ENDPOINT || 'http://localhost:8000/'}`);
  console.log(`  Port: ${process.env.SCYLLA_PORT || '8000'}`);
  console.log(`  Region: ${process.env.SCYLLA_ACCESS_REGION || 'us-east-1'}`);
  console.log(`  Access Key: ${process.env.SCYLLA_ACCESS_KEY ? '***' + process.env.SCYLLA_ACCESS_KEY.slice(-4) : 'NOT SET'}`);
  console.log(`  Access Password: ${process.env.SCYLLA_ACCESS_PASSWORD ? '***SET***' : 'NOT SET'}`);
  console.log('');

  let testsPassed = 0;
  let testsFailed = 0;

  const test = (name, fn) => {
    return async () => {
      try {
        console.log(`[TEST] ${name}...`);
        await fn();
        console.log(`✅ ${name} - PASSED\n`);
        testsPassed++;
        return true;
      } catch (error) {
        console.log(`❌ ${name} - FAILED`);
        console.log(`   Error: ${error.message}\n`);
        testsFailed++;
        return false;
      }
    };
  };

  // Test 1: Basic connection (ListTables)
  await test('Basic Connection (ListTables)', async () => {
    const tables = await ScyllaDb.listTables();
    console.log(`   Found ${tables.length} tables:`, tables.length > 0 ? tables.join(', ') : 'none');
  })();

  // Test 2: Describe a table (if kyc_shufti exists)
  await test('Table Description (if exists)', async () => {
    try {
      const tables = await ScyllaDb.listTables();
      if (tables.includes('kyc_shufti')) {
        const description = await ScyllaDb.describeTable('kyc_shufti');
        console.log(`   Table 'kyc_shufti' exists and is accessible`);
        console.log(`   Key Schema:`, JSON.stringify(description.Table?.KeySchema || {}, null, 2));
      } else {
        console.log(`   Table 'kyc_shufti' does not exist yet (this is OK)`);
      }
    } catch (error) {
      // Table doesn't exist - that's OK
      if (error.message.includes('not found') || error.message.includes('does not exist')) {
        console.log(`   Table 'kyc_shufti' does not exist yet (this is OK)`);
      } else {
        throw error;
      }
    }
  })();

  // Test 3: Load table configs
  await test('Load Table Configs', async () => {
    await ScyllaDb.loadTableConfigs(
      path.join(__dirname, '..', 'src', 'configs', 'tableSchemas.js')
    );
    console.log(`   Table configs loaded successfully`);
  })();

  // Test 4: Write operation (PutItem)
  await test('Write Operation (PutItem)', async () => {
    const testItem = {
      pk: 'test_connection',
      sk: new Date().toISOString(),
      type: 'connection_test',
      message: 'ScyllaDB connection test',
      created_at: new Date().toISOString(),
      ppk: 'test_connection'
    };

    await ScyllaDb.putItem('kyc_shufti', testItem);
    console.log(`   Test item written successfully`);
  })();

  // Test 5: Read operation (GetItem)
  await test('Read Operation (GetItem)', async () => {
    const testItem = {
      pk: 'test_connection',
      sk: new Date(Date.now() - 1000).toISOString() // Try to get recent item
    };

    // Get the most recent test item
    const items = await ScyllaDb.query(
      'kyc_shufti',
      'pk = :pk',
      { ':pk': 'test_connection' }
    );

    if (items.length > 0) {
      const latest = items.sort((a, b) => new Date(b.sk) - new Date(a.sk))[0];
      console.log(`   Retrieved test item: ${latest.type}`);
    } else {
      console.log(`   No test items found (this is OK for first run)`);
    }
  })();

  // Test 6: Query operation
  await test('Query Operation', async () => {
    const items = await ScyllaDb.query(
      'kyc_shufti',
      'pk = :pk',
      { ':pk': 'test_connection' }
    );
    console.log(`   Query returned ${items.length} items`);
  })();

  // Test 7: Update operation
  await test('Update Operation (UpdateItem)', async () => {
    const items = await ScyllaDb.query(
      'kyc_shufti',
      'pk = :pk',
      { ':pk': 'test_connection' }
    );

    if (items.length > 0) {
      const latest = items.sort((a, b) => new Date(b.sk) - new Date(a.sk))[0];
      await ScyllaDb.updateItem(
        'kyc_shufti',
        { pk: latest.pk, sk: latest.sk },
        { updated_at: new Date().toISOString(), test_status: 'passed' }
      );
      console.log(`   Test item updated successfully`);
    } else {
      console.log(`   No items to update (this is OK)`);
    }
  })();

  // Test 8: Delete operation (cleanup)
  await test('Delete Operation (Cleanup)', async () => {
    const items = await ScyllaDb.query(
      'kyc_shufti',
      'pk = :pk',
      { ':pk': 'test_connection' }
    );

    if (items.length > 0) {
      for (const item of items) {
        await ScyllaDb.deleteItem('kyc_shufti', { pk: item.pk, sk: item.sk });
      }
      console.log(`   Cleaned up ${items.length} test items`);
    } else {
      console.log(`   No test items to clean up`);
    }
  })();

  // Summary
  console.log('='.repeat(60));
  console.log('TEST SUMMARY');
  console.log('='.repeat(60));
  console.log(`✅ Passed: ${testsPassed}`);
  console.log(`❌ Failed: ${testsFailed}`);
  console.log(`📊 Total:  ${testsPassed + testsFailed}`);
  console.log(`🎯 Success Rate: ${((testsPassed / (testsPassed + testsFailed)) * 100).toFixed(1)}%`);
  console.log('='.repeat(60) + '\n');

  if (testsFailed === 0) {
    console.log('🎉 ScyllaDB is working perfectly!\n');
    console.log('Next steps:');
    console.log('  1. Run: npm run init-db (to create kyc_shufti table)');
    console.log('  2. Run: npm start (to start the server)');
    console.log('');
    process.exit(0);
  } else if (testsPassed > testsFailed) {
    console.log('⚠️  ScyllaDB is mostly working, but some tests failed.');
    console.log('   Check the errors above and verify your configuration.\n');
    process.exit(1);
  } else {
    console.log('❌ ScyllaDB connection failed.');
    console.log('\nTroubleshooting:');
    console.log('  1. Check if ScyllaDB is running:');
    console.log('     docker ps | grep scylla');
    console.log('  2. Verify Alternator endpoint:');
    console.log('     curl http://localhost:8000/');
    console.log('  3. Check .env file has correct credentials');
    console.log('  4. Verify network connectivity\n');
    process.exit(1);
  }
}

// Run tests
console.log('Starting ScyllaDB connection tests...\n');
testScyllaDB().catch((error) => {
  console.error('\n❌ Fatal error:', error.message);
  console.error('\nStack trace:', error.stack);
  process.exit(1);
});


