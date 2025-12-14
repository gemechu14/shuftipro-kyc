/**
 * Simple Keyspace Creation Script
 * Creates keyspace using docker exec (no dependencies needed)
 * 
 * Run with: node scripts/create-keyspace-simple.js
 */

const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

async function createKeyspace() {
  console.log('\n' + '='.repeat(60));
  console.log('ScyllaDB Keyspace Creation (Simple)');
  console.log('='.repeat(60) + '\n');

  const keyspace = process.env.SCYLLA_KEYSPACE || 'my_app';

  console.log(`Creating keyspace: ${keyspace}\n`);

  // CQL command to create keyspace
  const cqlCommand = `
    CREATE KEYSPACE IF NOT EXISTS ${keyspace}
    WITH REPLICATION = {
      'class': 'SimpleStrategy',
      'replication_factor': 1
    };
  `.trim();

  try {
    console.log('[1/2] Executing CQL command via docker...');
    
    // Use docker exec to run cqlsh
    const command = `docker exec -i scylla cqlsh -e "${cqlCommand.replace(/"/g, '\\"')}"`;
    
    const { stdout, stderr } = await execPromise(command, {
      shell: true,
      maxBuffer: 1024 * 1024
    });

    if (stderr && !stderr.includes('Warnings')) {
      console.error('Warning:', stderr);
    }

    console.log('✅ Keyspace creation command executed\n');

    // Verify keyspace was created
    console.log('[2/2] Verifying keyspace exists...');
    const verifyCommand = `docker exec -i scylla cqlsh -e "DESCRIBE KEYSPACES;"`;
    const { stdout: verifyOutput } = await execPromise(verifyCommand, {
      shell: true,
      maxBuffer: 1024 * 1024
    });

    if (verifyOutput.includes(keyspace)) {
      console.log(`✅ Keyspace '${keyspace}' verified and exists\n`);
    } else {
      console.log(`⚠️  Keyspace might not exist. Output: ${verifyOutput}\n`);
    }

    console.log('='.repeat(60));
    console.log('✅ KEYSpace CREATION COMPLETE');
    console.log('='.repeat(60));
    console.log(`\nKeyspace '${keyspace}' should now be available!\n`);
    console.log('Next steps:');
    console.log('  1. Run: npm run init-db (to create kyc_shufti table)');
    console.log('  2. Run: npm start (to start the server)\n');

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
      console.error(`     docker exec -it scylla cqlsh -e "CREATE KEYSPACE ${keyspace} WITH REPLICATION = {'class': 'SimpleStrategy', 'replication_factor': 1};"`);
      console.error('  3. Check container logs: docker logs scylla\n');
    }
    process.exit(1);
  }
}

// Run
createKeyspace().catch(console.error);














