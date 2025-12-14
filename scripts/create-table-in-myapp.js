/**
 * Create Table in my_app Keyspace
 * Creates kyc_shufti table structure in my_app keyspace using CQL
 * Note: This creates a CQL table, not an Alternator table
 */

require('dotenv').config();
const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

async function createTableInMyApp() {
  console.log('\n' + '='.repeat(60));
  console.log('Create Table in my_app Keyspace');
  console.log('='.repeat(60) + '\n');

  const keyspace = process.env.SCYLLA_KEYSPACE || 'my_app';

  console.log(`Creating table structure in keyspace: ${keyspace}\n`);

  // CQL to create table in my_app keyspace
  // Note: This creates a CQL table compatible with our data structure
  const cqlCommand = `
    USE ${keyspace};
    
    CREATE TABLE IF NOT EXISTS kyc_shufti (
      pk text,
      sk text,
      ppk text,
      created_at text,
      type text,
      reference text,
      userId text,
      userEmail text,
      status text,
      lastEvent text,
      lastEventAt text,
      verificationUrl text,
      appLocale text,
      userCountry text,
      verificationMode text,
      event text,
      payload text,
      receivedAt text,
      oldStatus text,
      newStatus text,
      changedAt text,
      manual boolean,
      count int,
      limit int,
      apiResponse text,
      lastWebhookPayload text,
      updated_at text,
      test_status text,
      PRIMARY KEY (pk, sk)
    ) WITH CLUSTERING ORDER BY (sk ASC);
    
    CREATE MATERIALIZED VIEW IF NOT EXISTS kyc_shufti_gsi1 AS
      SELECT *
      FROM kyc_shufti
      WHERE ppk IS NOT NULL AND created_at IS NOT NULL
      PRIMARY KEY (ppk, created_at, pk, sk)
      WITH CLUSTERING ORDER BY (created_at ASC, pk ASC, sk ASC);
  `.trim();

  try {
    console.log('[1/2] Creating table structure in my_app keyspace...');
    
    // Use docker exec to run cqlsh
    const command = `docker exec -i scylla cqlsh -e "${cqlCommand.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`;
    
    const { stdout, stderr } = await execPromise(command, {
      shell: true,
      maxBuffer: 1024 * 1024
    });

    if (stderr && !stderr.includes('Warnings')) {
      console.log('Output:', stderr);
    }

    console.log('✅ Table creation command executed\n');

    // Verify table was created
    console.log('[2/2] Verifying table exists...');
    const verifyCommand = `docker exec -i scylla cqlsh -e "USE ${keyspace}; DESCRIBE TABLES;"`;
    const { stdout: verifyOutput } = await execPromise(verifyCommand, {
      shell: true,
      maxBuffer: 1024 * 1024
    });

    if (verifyOutput.includes('kyc_shufti')) {
      console.log(`✅ Table 'kyc_shufti' verified in '${keyspace}' keyspace\n`);
    } else {
      console.log(`⚠️  Table might not exist. Output: ${verifyOutput}\n`);
    }

    console.log('='.repeat(60));
    console.log('✅ TABLE CREATION COMPLETE');
    console.log('='.repeat(60));
    console.log(`\nTable 'kyc_shufti' is now in '${keyspace}' keyspace!\n`);
    console.log('⚠️  IMPORTANT NOTE:');
    console.log('   This creates a CQL table, not an Alternator table.');
    console.log('   Alternator API will still use alternator_kyc_shufti keyspace.');
    console.log('   For TablePlus, connect to my_app keyspace to see this table.\n');

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    
    if (error.message.includes('No such container')) {
      console.error('\nTroubleshooting:');
      console.error('  1. Make sure ScyllaDB container is running: docker ps');
      console.error('  2. Container name should be "scylla"');
      console.error('  3. Start container: docker-compose up -d\n');
    } else {
      console.error('\nTroubleshooting:');
      console.error('  1. Check if ScyllaDB is running: docker ps | Select-String scylla');
      console.error('  2. Try manual creation:');
      console.error(`     docker exec -it scylla cqlsh -e "USE ${keyspace}; CREATE TABLE kyc_shufti (...);"`);
      console.error('  3. Check container logs: docker logs scylla\n');
    }
    process.exit(1);
  }
}

// Run
createTableInMyApp().catch(console.error);














