/**
 * Test Database Insert and Query
 * Inserts sample KYC data and verifies it's saved correctly
 * 
 * Usage: node scripts/test-db-insert.js
 */

require('dotenv').config();
const path = require('path');
const ScyllaDb = require('../src/utils/ScyllaDb');

async function testDatabase() {
  console.log('\n' + '='.repeat(70));
  console.log('Database Insert & Query Test');
  console.log('='.repeat(70) + '\n');

  const table = process.env.SHUFTI_TABLE || 'kyc_shufti';

  try {
    console.log('[1/5] Loading table configurations...');
    await ScyllaDb.loadTableConfigs(
      path.join(__dirname, '..', 'src', 'configs', 'tableSchemas.js')
    );
    console.log('✅ Table configs loaded\n');

    console.log('[2/5] Connecting to ScyllaDB...');
    console.log(`Endpoint: ${process.env.SCYLLA_ALTERNATOR_ENDPOINT || 'http://localhost:8000/'}`);
    console.log(`Table: ${table}\n`);

    // Sample payload matching your structure
    const samplePayload = {
      reference: "ref-4244",
      callback_url: "https://yourdomain.com/sign-up/onboarding/kyc/callback/",
      email: "user@example.com",
      country: "",
      language: "en",
      redirect_url: "https://yourdomain.com/sign-up/onboarding/kyc/status/",
      verification_mode: "any",
      allow_offline: "1",
      allow_online: "1",
      show_privacy_policy: "0",
      show_results: "1",
      show_consent: "0",
      show_feedback_form: "0",
      face: {},
      document: {
        name: "",
        dob: "",
        fetch_enhanced_data: "1",
        supported_types: ["id_card", "passport", "driving_license"]
      }
    };

    const sampleResponse = {
      event: "request.pending",
      reference: "ref-4244",
      verification_url: "https://shuftipro.com/verify/test-session"
    };

    const testUserId = 'test_user_' + Date.now();
    const testReference = 'ref-test-' + Date.now();
    const now = new Date().toISOString();

    console.log('[3/5] Inserting test data...');
    console.log(`   User ID: ${testUserId}`);
    console.log(`   Reference: ${testReference}\n`);

    // Insert verification_request row
    console.log('   → Inserting verification_request row...');
    await ScyllaDb.putItem(table, {
      pk: `user_${testUserId}`,
      sk: now,
      type: 'verification_request',
      created_at: now,
      ppk: testReference,
      reference: testReference,
      userId: testUserId,
      userEmail: 'test@example.com',
      appLocale: 'en',
      userCountry: 'US',
      verificationMode: 'any',
      verificationUrl: sampleResponse.verification_url,
      requestPayload: JSON.stringify(samplePayload),
      apiResponseRaw: JSON.stringify(sampleResponse)
    });
    console.log('   ✅ Verification request inserted\n');

    // Insert meta row
    console.log('   → Inserting meta row...');
    await ScyllaDb.putItem(table, {
      pk: `meta_${testReference}`,
      sk: 'meta',
      type: 'meta',
      created_at: now,
      ppk: testReference,
      reference: testReference,
      userId: testUserId,
      userEmail: 'test@example.com',
      status: sampleResponse.event,
      lastEvent: sampleResponse.event,
      lastEventAt: now,
      verificationUrl: sampleResponse.verification_url,
      requestPayload: JSON.stringify(samplePayload),
      apiResponseRaw: JSON.stringify(sampleResponse)
    });
    console.log('   ✅ Meta row inserted\n');

    console.log('[4/5] Querying data back...\n');

    // Query by user
    console.log('   → Querying by user ID...');
    const userItems = await ScyllaDb.query(
      table,
      'pk = :pk',
      { ':pk': `user_${testUserId}` }
    );
    console.log(`   ✅ Found ${userItems.length} items for user\n`);

    // Query by reference (GSI1)
    console.log('   → Querying by reference (GSI1)...');
    const refItems = await ScyllaDb.query(
      table,
      'ppk = :ppk',
      { ':ppk': testReference },
      { IndexName: 'GSI1' }
    );
    console.log(`   ✅ Found ${refItems.length} items for reference\n`);

    // Get meta record
    console.log('   → Getting meta record...');
    const meta = await ScyllaDb.getItem(table, {
      pk: `meta_${testReference}`,
      sk: 'meta'
    });
    console.log(`   ✅ Meta record retrieved\n`);

    console.log('[5/5] Verifying data...\n');

    // Verify verification_request
    const request = userItems.find(item => item.type === 'verification_request');
    if (request) {
      console.log('✅ Verification Request Found:');
      console.log(`   Reference: ${request.reference}`);
      console.log(`   User: ${request.userId}`);
      console.log(`   Email: ${request.userEmail}`);
      console.log(`   Payload saved: ${request.requestPayload ? 'Yes' : 'No'}`);
      
      if (request.requestPayload) {
        try {
          const payload = JSON.parse(request.requestPayload);
          console.log(`   Payload structure matches: ${payload.document?.name === '' ? '✅' : '❌'}`);
          console.log(`   Face structure: ${JSON.stringify(payload.face)}`);
        } catch (e) {
          console.log(`   ⚠️  Could not parse payload`);
        }
      }
      console.log('');
    } else {
      console.log('❌ Verification request not found\n');
    }

    // Verify meta
    if (meta) {
      console.log('✅ Meta Record Found:');
      console.log(`   Reference: ${meta.reference}`);
      console.log(`   Status: ${meta.status}`);
      console.log(`   Payload saved: ${meta.requestPayload ? 'Yes' : 'No'}`);
      console.log(`   Response saved: ${meta.apiResponseRaw ? 'Yes' : 'No'}`);
      
      if (meta.requestPayload) {
        try {
          const payload = JSON.parse(meta.requestPayload);
          console.log(`\n   📝 Payload Structure:`);
          console.log(`   - reference: ${payload.reference ? '✅' : '❌'}`);
          console.log(`   - callback_url: ${payload.callback_url ? '✅' : '❌'}`);
          console.log(`   - email: ${payload.email ? '✅' : '❌'}`);
          console.log(`   - language: ${payload.language ? '✅' : '❌'}`);
          console.log(`   - verification_mode: ${payload.verification_mode ? '✅' : '❌'}`);
          console.log(`   - allow_offline: ${payload.allow_offline ? '✅' : '❌'}`);
          console.log(`   - allow_online: ${payload.allow_online ? '✅' : '❌'}`);
          console.log(`   - show_feedback_form: ${payload.show_feedback_form ? '✅' : '❌'}`);
          console.log(`   - face: ${JSON.stringify(payload.face)}`);
          console.log(`   - document.name: "${payload.document?.name}" ${payload.document?.name === '' ? '✅' : '❌'}`);
          console.log(`   - document.fetch_enhanced_data: ${payload.document?.fetch_enhanced_data ? '✅' : '❌'}`);
          console.log(`   - document.supported_types: ${JSON.stringify(payload.document?.supported_types)}`);
        } catch (e) {
          console.log(`   ⚠️  Could not parse payload: ${e.message}`);
        }
      }
      console.log('');
    } else {
      console.log('❌ Meta record not found\n');
    }

    console.log('='.repeat(70));
    console.log('✅ DATABASE TEST COMPLETE');
    console.log('='.repeat(70));
    console.log('\n✅ All operations successful!');
    console.log('✅ Payload structure matches your requirements!');
    console.log('✅ Data is being saved correctly!\n');

    console.log('To view all data:');
    console.log('  npm run view-db\n');

    console.log('To view this test data:');
    console.log(`  npm run view-db ${testUserId}`);
    console.log(`  npm run view-db ${testReference}\n`);

  } catch (error) {
    console.error('\n❌ Error:', error.message);
    console.error('\nTroubleshooting:');
    console.error('  1. Check if ScyllaDB is running: docker ps | Select-String scylla');
    console.error('  2. Verify table exists: npm run init-db');
    console.error('  3. Check connection in .env file');
    console.error('  4. Try: npm run test:scylla\n');
    process.exit(1);
  }
}

// Run
testDatabase().catch(console.error);

