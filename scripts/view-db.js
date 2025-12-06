/**
 * View Database Data
 * Script to view data from kyc_shufti table
 * 
 * Usage:
 *   node scripts/view-db.js                    # View all data
 *   node scripts/view-db.js user_123          # View data for specific user
 *   node scripts/view-db.js ref-123            # View data for specific reference
 */

require('dotenv').config();
const path = require('path');
const ScyllaDb = require('../src/utils/ScyllaDb');

async function viewDatabase() {
  console.log('\n' + '='.repeat(70));
  console.log('KYC Database Viewer');
  console.log('='.repeat(70) + '\n');

  const table = process.env.SHUFTI_TABLE || 'kyc_shufti';
  const filter = process.argv[2]; // Optional filter: userId or reference

  try {
    console.log(`[1/4] Loading table configurations...`);
    await ScyllaDb.loadTableConfigs(
      path.join(__dirname, '..', 'src', 'configs', 'tableSchemas.js')
    );
    console.log('✅ Table configs loaded\n');

    console.log(`[2/4] Connecting to ScyllaDB...`);
    console.log(`Endpoint: ${process.env.SCYLLA_ALTERNATOR_ENDPOINT || 'http://localhost:8000/'}`);
    console.log(`Table: ${table}\n`);

    let allItems = [];

    if (filter) {
      // Filter by user or reference
      if (filter.startsWith('user_')) {
        console.log(`[3/4] Querying data for user: ${filter}`);
        const items = await ScyllaDb.query(
          table,
          'pk = :pk',
          { ':pk': filter }
        );
        allItems = items;
      } else if (filter.startsWith('ref-') || filter.startsWith('meta_')) {
        console.log(`[3/4] Querying data for reference: ${filter}`);
        const reference = filter.startsWith('meta_') ? filter.replace('meta_', '') : filter;
        const items = await ScyllaDb.query(
          table,
          'ppk = :ppk',
          { ':ppk': reference },
          { IndexName: 'GSI1' }
        );
        allItems = items;
      } else {
        // Try as reference
        console.log(`[3/4] Querying data for reference: ${filter}`);
        const items = await ScyllaDb.query(
          table,
          'ppk = :ppk',
          { ':ppk': filter },
          { IndexName: 'GSI1' }
        );
        allItems = items;
      }
    } else {
      console.log(`[3/4] Scanning all data from table...`);
      // Note: Scan can be slow for large tables, but works for viewing
      const items = await ScyllaDb.scan(table, { Limit: 100 });
      allItems = items;
    }

    console.log(`✅ Found ${allItems.length} items\n`);

    if (allItems.length === 0) {
      console.log('No data found in the database.');
      console.log('\nTo add data:');
      console.log('  1. Start the server: npm start');
      console.log('  2. Open: http://localhost:3000/kyc-iframe.html');
      console.log('  3. Submit the KYC form');
      console.log('  4. Run this script again\n');
      return;
    }

    console.log('[4/4] Displaying data...\n');

    // Group by type
    const byType = {
      verification_request: [],
      meta: [],
      webhook_event: [],
      status_change: [],
      rate_limit: []
    };

    allItems.forEach(item => {
      const type = item.type || 'unknown';
      if (byType[type]) {
        byType[type].push(item);
      }
    });

    // Display verification requests
    if (byType.verification_request.length > 0) {
      console.log('📋 VERIFICATION REQUESTS');
      console.log('-'.repeat(70));
      byType.verification_request.forEach((item, idx) => {
        console.log(`\n[${idx + 1}] Request: ${item.reference || 'N/A'}`);
        console.log(`   User: ${item.userId || 'N/A'}`);
        console.log(`   Email: ${item.userEmail || 'N/A'}`);
        console.log(`   Created: ${item.created_at || item.sk || 'N/A'}`);
        console.log(`   Status: ${item.status || 'N/A'}`);
        if (item.requestPayload) {
          try {
            const payload = JSON.parse(item.requestPayload);
            console.log(`   Payload:`, JSON.stringify(payload, null, 2).split('\n').map(l => '   ' + l).join('\n'));
          } catch (e) {
            console.log(`   Payload: ${item.requestPayload.substring(0, 100)}...`);
          }
        }
      });
      console.log('');
    }

    // Display meta records
    if (byType.meta.length > 0) {
      console.log('📊 META RECORDS');
      console.log('-'.repeat(70));
      byType.meta.forEach((item, idx) => {
        console.log(`\n[${idx + 1}] Reference: ${item.reference || 'N/A'}`);
        console.log(`   Status: ${item.status || 'N/A'}`);
        console.log(`   Last Event: ${item.lastEvent || 'N/A'}`);
        console.log(`   Last Event At: ${item.lastEventAt || 'N/A'}`);
        console.log(`   User: ${item.userId || 'N/A'}`);
        console.log(`   Email: ${item.userEmail || 'N/A'}`);
        if (item.requestPayload) {
          try {
            const payload = JSON.parse(item.requestPayload);
            console.log(`   Request Payload:`, JSON.stringify(payload, null, 2).split('\n').map(l => '   ' + l).join('\n'));
          } catch (e) {
            console.log(`   Request Payload: ${item.requestPayload.substring(0, 100)}...`);
          }
        }
        if (item.apiResponseRaw) {
          try {
            const response = JSON.parse(item.apiResponseRaw);
            console.log(`   API Response:`, JSON.stringify(response, null, 2).split('\n').map(l => '   ' + l).join('\n'));
          } catch (e) {
            console.log(`   API Response: ${item.apiResponseRaw.substring(0, 100)}...`);
          }
        }
        if (item.verificationData) {
          try {
            const vData = JSON.parse(item.verificationData);
            console.log(`   Verification Data:`, JSON.stringify(vData, null, 2).split('\n').map(l => '   ' + l).join('\n'));
          } catch (e) {
            console.log(`   Verification Data: ${item.verificationData.substring(0, 100)}...`);
          }
        }
      });
      console.log('');
    }

    // Display webhook events
    if (byType.webhook_event.length > 0) {
      console.log('🔔 WEBHOOK EVENTS');
      console.log('-'.repeat(70));
      byType.webhook_event.forEach((item, idx) => {
        console.log(`\n[${idx + 1}] Reference: ${item.reference || 'N/A'}`);
        console.log(`   Event: ${item.event || 'N/A'}`);
        console.log(`   Received: ${item.receivedAt || item.created_at || item.sk || 'N/A'}`);
        if (item.payload) {
          try {
            const payload = typeof item.payload === 'string' ? JSON.parse(item.payload) : item.payload;
            console.log(`   Payload:`, JSON.stringify(payload, null, 2).split('\n').map(l => '   ' + l).join('\n'));
          } catch (e) {
            console.log(`   Payload: ${JSON.stringify(item.payload).substring(0, 100)}...`);
          }
        }
      });
      console.log('');
    }

    // Display status changes
    if (byType.status_change.length > 0) {
      console.log('🔄 STATUS CHANGES');
      console.log('-'.repeat(70));
      byType.status_change.forEach((item, idx) => {
        console.log(`\n[${idx + 1}] Reference: ${item.reference || 'N/A'}`);
        console.log(`   Old Status: ${item.oldStatus || 'N/A'}`);
        console.log(`   New Status: ${item.newStatus || 'N/A'}`);
        console.log(`   Manual: ${item.manual ? 'Yes' : 'No'}`);
        console.log(`   Changed: ${item.changedAt || item.created_at || item.sk || 'N/A'}`);
      });
      console.log('');
    }

    // Display rate limits
    if (byType.rate_limit.length > 0) {
      console.log('⏱️  RATE LIMITS');
      console.log('-'.repeat(70));
      byType.rate_limit.forEach((item, idx) => {
        console.log(`\n[${idx + 1}] User: ${item.pk?.replace('user_', '') || 'N/A'}`);
        console.log(`   Count: ${item.count || 'N/A'}`);
        console.log(`   Limit: ${item.limit || 'N/A'}`);
        console.log(`   Time: ${item.created_at || item.sk || 'N/A'}`);
      });
      console.log('');
    }

    // Summary
    console.log('='.repeat(70));
    console.log('SUMMARY');
    console.log('='.repeat(70));
    console.log(`Total Items: ${allItems.length}`);
    console.log(`  - Verification Requests: ${byType.verification_request.length}`);
    console.log(`  - Meta Records: ${byType.meta.length}`);
    console.log(`  - Webhook Events: ${byType.webhook_event.length}`);
    console.log(`  - Status Changes: ${byType.status_change.length}`);
    console.log(`  - Rate Limits: ${byType.rate_limit.length}`);
    console.log('='.repeat(70) + '\n');

    // Show sample payload structure
    if (byType.meta.length > 0) {
      const meta = byType.meta[0];
      if (meta.requestPayload) {
        try {
          const payload = JSON.parse(meta.requestPayload);
          console.log('📝 SAMPLE PAYLOAD STRUCTURE:');
          console.log('-'.repeat(70));
          console.log(JSON.stringify(payload, null, 2));
          console.log('');
        } catch (e) {
          // Ignore
        }
      }
    }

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
viewDatabase().catch(console.error);

