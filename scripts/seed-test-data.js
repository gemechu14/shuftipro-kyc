require('dotenv').config();
const ScyllaDb = require('../src/utils/ScyllaDb');
const tableSchemas = require('../src/configs/tableSchemas');
const { STATUS_TYPES } = require('../src/configs/constants');

/**
 * Seed test data for KYC testing
 * Creates multiple test users with various verification states
 */

const TEST_USERS = [
  {
    userId: 'test_user_001',
    userEmail: 'test001@example.com',
    status: STATUS_TYPES.VERIFICATION_ACCEPTED,
    country: 'US',
    verificationData: {
      firstName: 'John',
      lastName: 'Doe',
      fullName: 'John Doe',
      country: 'US',
      documentType: 'passport',
      documentNumber: 'TEST123456',
      dob: '1990-01-15'
    }
  },
  {
    userId: 'test_user_002',
    userEmail: 'test002@example.com',
    status: STATUS_TYPES.VERIFICATION_DECLINED,
    country: 'GB',
    verificationData: null
  },
  {
    userId: 'test_user_003',
    userEmail: 'test003@example.com',
    status: STATUS_TYPES.REQUEST_PENDING,
    country: 'CA',
    verificationData: null
  },
  {
    userId: 'test_user_004',
    userEmail: 'test004@example.com',
    status: STATUS_TYPES.REQUEST_TIMEOUT,
    country: 'AU',
    verificationData: null
  },
  {
    userId: 'test_user_005',
    userEmail: 'test005@example.com',
    status: STATUS_TYPES.VERIFICATION_CANCELLED,
    country: 'DE',
    verificationData: null
  },
  {
    userId: 'test_user_006',
    userEmail: 'test006@example.com',
    status: STATUS_TYPES.VERIFICATION_PENDING,
    country: 'FR',
    verificationData: null
  }
];

async function seedTestData() {
  console.log('\n========================================');
  console.log('  Seeding Test Data for KYC');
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
    
    console.log('[1/3] Checking table existence...');
    const tables = await ScyllaDb.listTables();
    if (!tables.includes(table)) {
      console.error(`❌ Table "${table}" does not exist. Run "npm run init-db" first.`);
      process.exit(1);
    }
    console.log('✅ Table exists\n');

    console.log('[2/3] Creating test data...\n');

    let createdCount = 0;

    for (const testUser of TEST_USERS) {
      const reference = `ref-test-${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
      const now = new Date().toISOString();
      const verificationUrl = `https://app.shuftipro.com/verification/process/TEST${Math.random().toString(36).substring(2, 15)}`;

      console.log(`Creating test user: ${testUser.userId} (${testUser.status})`);

      // Write verification_request record
      await ScyllaDb.putItem(table, {
        pk: `user_${testUser.userId}`,
        sk: now,
        type: 'verification_request',
        created_at: now,
        ppk: reference,
        userId: testUser.userId,
        userEmail: testUser.userEmail,
        reference,
        verificationUrl,
        appLocale: 'en',
        userCountry: testUser.country,
        verificationMode: 'image_only',
        testing: true,  // Mark as test data
        apiResponse: { event: testUser.status, reference, verification_url: verificationUrl },
        requestPayload: JSON.stringify({ reference, email: testUser.userEmail }),
        apiResponseRaw: JSON.stringify({ event: testUser.status, reference })
      });

      // Write meta record
      await ScyllaDb.putItem(table, {
        pk: `meta_${reference}`,
        sk: 'meta',
        type: 'meta',
        created_at: now,
        ppk: reference,
        reference,
        userId: testUser.userId,
        userEmail: testUser.userEmail,
        status: testUser.status,
        lastEvent: testUser.status,
        lastEventAt: now,
        verificationUrl,
        testing: true,  // Mark as test data
        requestPayload: JSON.stringify({ reference, email: testUser.userEmail }),
        apiResponseRaw: JSON.stringify({ event: testUser.status, reference }),
        verificationData: testUser.verificationData ? JSON.stringify(testUser.verificationData) : undefined
      });

      // If accepted, add webhook_event
      if (testUser.status === STATUS_TYPES.VERIFICATION_ACCEPTED && testUser.verificationData) {
        const webhookTime = new Date(Date.now() + 1000).toISOString();
        await ScyllaDb.putItem(table, {
          pk: `user_${testUser.userId}`,
          sk: webhookTime,
          type: 'webhook_event',
          created_at: webhookTime,
          ppk: reference,
          reference,
          event: STATUS_TYPES.VERIFICATION_ACCEPTED,
          testing: true,  // Mark as test data
          payload: {
            reference,
            event: STATUS_TYPES.VERIFICATION_ACCEPTED,
            verification_data: { document: testUser.verificationData }
          },
          receivedAt: webhookTime
        });
      }

      createdCount++;
      
      // Small delay to ensure unique timestamps
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    console.log(`\n[3/3] Seed complete!`);
    console.log(`✅ Created ${createdCount} test users with verification data\n`);

    console.log('Test Users:');
    TEST_USERS.forEach(user => {
      console.log(`  - ${user.userId}: ${user.status}`);
    });

    console.log('\n========================================');
    console.log('  Seed Complete!');
    console.log('========================================');
    console.log('\nTo view test data:');
    console.log('  - Open: http://localhost:3000/admin-sessions.html');
    console.log('  - Or run: node scripts/view-db.js test_user_001');
    console.log('\nTo cleanup test data:');
    console.log('  - Run: node scripts/cleanup-test-data.js\n');

  } catch (error) {
    console.error('\n❌ Error seeding test data:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

// Run if called directly
if (require.main === module) {
  seedTestData().then(() => process.exit(0));
}

module.exports = seedTestData;









