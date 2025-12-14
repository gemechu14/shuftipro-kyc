/**
 * Create Keyspace Script
 * Creates the 'my_app' keyspace in ScyllaDB
 * 
 * Run with: node scripts/create-keyspace.js
 */

require('dotenv').config();
const { Client } = require('cassandra-driver');

async function createKeyspace() {
  console.log('\n' + '='.repeat(60));
  console.log('ScyllaDB Keyspace Creation');
  console.log('='.repeat(60) + '\n');

  const contactPoints = (process.env.SCYLLA_CONTACT_POINTS || '127.0.0.1:19042').split(',');
  const localDataCenter = process.env.SCYLLA_LOCAL_DC || 'datacenter1';
  const keyspace = process.env.SCYLLA_KEYSPACE || 'my_app';

  console.log('Configuration:');
  console.log(`  Contact Points: ${contactPoints.join(', ')}`);
  console.log(`  Local Data Center: ${localDataCenter}`);
  console.log(`  Keyspace: ${keyspace}\n`);

  const client = new Client({
    contactPoints: contactPoints.map(cp => {
      const [host, port] = cp.split(':');
      return { host: host || '127.0.0.1', port: parseInt(port || '19042', 10) };
    }),
    localDataCenter: localDataCenter,
  });

  try {
    console.log('[1/3] Connecting to ScyllaDB...');
    await client.connect();
    console.log('✅ Connected successfully\n');

    console.log('[2/3] Checking if keyspace exists...');
    const result = await client.execute(
      `SELECT keyspace_name FROM system_schema.keyspaces WHERE keyspace_name = ?`,
      [keyspace],
      { prepare: true }
    );

    if (result.rows.length > 0) {
      console.log(`✅ Keyspace '${keyspace}' already exists\n`);
    } else {
      console.log(`[3/3] Creating keyspace '${keyspace}'...`);
      
      // Create keyspace with replication strategy
      const createKeyspaceQuery = `
        CREATE KEYSPACE IF NOT EXISTS ${keyspace}
        WITH REPLICATION = {
          'class': 'SimpleStrategy',
          'replication_factor': 1
        }
      `;

      await client.execute(createKeyspaceQuery);
      console.log(`✅ Keyspace '${keyspace}' created successfully\n`);
    }

    console.log('='.repeat(60));
    console.log('✅ KEYSpace CREATION COMPLETE');
    console.log('='.repeat(60));
    console.log(`\nKeyspace '${keyspace}' is ready!\n`);
    console.log('Next steps:');
    console.log('  1. Run: npm run init-db (to create kyc_shufti table)');
    console.log('  2. Run: npm start (to start the server)\n');

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    console.error('\nTroubleshooting:');
    console.error('  1. Check if ScyllaDB is running: docker ps | Select-String scylla');
    console.error('  2. Verify CQL port is accessible: telnet localhost 19042');
    console.error('  3. Check connection details in .env file\n');
    process.exit(1);
  } finally {
    await client.shutdown();
  }
}

// Run
createKeyspace().catch(console.error);














