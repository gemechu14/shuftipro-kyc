/**
 * Database Initialization Script
 * Creates the kyc_shufti table in ScyllaDB
 * 
 * Run with: node scripts/init-db.js
 */

require('dotenv').config();
const path = require('path');
const ScyllaDb = require('../src/utils/ScyllaDb');
const tableSchemas = require('../src/configs/tableSchemas');

async function initializeDatabase() {
  console.log('\n' + '='.repeat(60));
  console.log('ScyllaDB Initialization Script');
  console.log('='.repeat(60) + '\n');

  try {
    // Load table configs
    console.log('[1/4] Loading table configurations...');
    await ScyllaDb.loadTableConfigs(
      path.join(__dirname, '..', 'src', 'configs', 'tableSchemas.js')
    );
    console.log('✅ Table configs loaded\n');

    // List existing tables
    console.log('[2/4] Checking existing tables...');
    const existingTables = await ScyllaDb.listTables();
    console.log(`Found ${existingTables.length} existing tables:`, existingTables);

    const tableName = 'kyc_shufti';
    
    if (existingTables.includes(tableName)) {
      console.log(`⚠️  Table "${tableName}" already exists\n`);
      
      // Ask user if they want to recreate
      console.log('Options:');
      console.log('  1. Keep existing table (safe)');
      console.log('  2. Delete and recreate (⚠️  DANGER: All data will be lost!)\n');
      
      // For safety, default to keeping existing table
      console.log('Keeping existing table. To recreate, delete it manually first.\n');
      
      // Describe existing table
      console.log('[3/4] Describing existing table...');
      const tableInfo = await ScyllaDb.describeTable(tableName);
      console.log('Table info:', JSON.stringify(tableInfo, null, 2));
      console.log('✅ Table exists and is accessible\n');
      
    } else {
      // Create new table
      console.log(`[3/4] Creating table "${tableName}"...`);
      const schema = tableSchemas[tableName];
      
      if (!schema) {
        throw new Error(`Schema not found for table: ${tableName}`);
      }
      
      await ScyllaDb.createTable(schema);
      console.log(`✅ Table "${tableName}" created successfully\n`);
      
      // Wait a moment for table to be ready
      console.log('Waiting for table to be ready...');
      await new Promise(resolve => setTimeout(resolve, 2000));
      
      // Verify table creation
      const tableInfo = await ScyllaDb.describeTable(tableName);
      console.log('Table created with schema:', JSON.stringify(tableInfo, null, 2));
    }

    // Test basic operations
    console.log('[4/4] Testing basic operations...');
    
    // Test write
    const testItem = {
      pk: 'test_init',
      sk: new Date().toISOString(),
      type: 'test',
      message: 'Database initialization test',
      created_at: new Date().toISOString(),
      ppk: 'test_init'
    };
    
    console.log('Writing test item...');
    await ScyllaDb.putItem(tableName, testItem);
    console.log('✅ Write successful');
    
    // Test read
    console.log('Reading test item...');
    const retrieved = await ScyllaDb.getItem(tableName, {
      pk: testItem.pk,
      sk: testItem.sk
    });
    
    if (retrieved) {
      console.log('✅ Read successful');
      console.log('Retrieved item:', retrieved);
    } else {
      console.log('⚠️  Could not read test item');
    }
    
    // Test query
    console.log('Testing query...');
    const queryResults = await ScyllaDb.query(
      tableName,
      'pk = :pk',
      { ':pk': 'test_init' }
    );
    console.log(`✅ Query successful (found ${queryResults.length} items)`);
    
    // Clean up test item
    console.log('Cleaning up test item...');
    await ScyllaDb.deleteItem(tableName, {
      pk: testItem.pk,
      sk: testItem.sk
    });
    console.log('✅ Cleanup successful\n');

    // Success summary
    console.log('='.repeat(60));
    console.log('✅ DATABASE INITIALIZATION COMPLETE');
    console.log('='.repeat(60));
    console.log(`\nTable "${tableName}" is ready for use!`);
    console.log('\nNext steps:');
    console.log('  1. Start the server: npm start');
    console.log('  2. Open frontend: http://localhost:3000/kyc-iframe.html');
    console.log('  3. Test API: npm run test:harness\n');

  } catch (error) {
    console.error('\n❌ Initialization failed:', error.message);
    console.error('\nTroubleshooting:');
    console.error('  1. Check ScyllaDB is running: docker ps | grep scylla');
    console.error('  2. Verify Alternator endpoint: curl http://localhost:8000/');
    console.error('  3. Check .env configuration (SCYLLA_* variables)');
    console.error('  4. Review error details above\n');
    process.exit(1);
  }
}

// Run initialization
console.log('Starting database initialization...');
console.log(`\nConfiguration:`);
console.log(`  Endpoint: ${process.env.SCYLLA_ALTERNATOR_ENDPOINT || 'http://localhost:8000/'}`);
console.log(`  Region: ${process.env.SCYLLA_ACCESS_REGION || 'us-east-1'}`);
console.log(`  Keyspace: ${process.env.SCYLLA_KEYSPACE || 'my_app'}\n`);

initializeDatabase()
  .then(() => {
    console.log('Exiting...\n');
    process.exit(0);
  })
  .catch((error) => {
    console.error('Fatal error:', error);
    process.exit(1);
  });


