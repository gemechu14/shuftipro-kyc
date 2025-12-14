require('dotenv').config();
const environments = require('../src/configs/environments');

/**
 * Test all endpoints across different environments
 * Tests: local, staging, production
 */

// Fetch polyfill for Node.js < 18
let fetch;
if (typeof global.fetch === 'function') {
  fetch = global.fetch;
} else {
  try {
    fetch = require('node-fetch');
  } catch (e) {
    console.error('Error: node-fetch is required. Run: npm install node-fetch');
    process.exit(1);
  }
}

const COLORS = {
  RESET: '\x1b[0m',
  GREEN: '\x1b[32m',
  RED: '\x1b[31m',
  YELLOW: '\x1b[33m',
  BLUE: '\x1b[34m',
  CYAN: '\x1b[36m'
};

function log(color, ...args) {
  console.log(color, ...args, COLORS.RESET);
}

async function testEndpoint(env, name, method, path, body = null) {
  const url = `${env.baseUrl}${path}`;
  
  try {
    const options = {
      method,
      headers: {
        'Content-Type': 'application/json'
      }
    };

    if (body) {
      options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);
    const isSuccess = response.status >= 200 && response.status < 300;
    
    let data;
    try {
      data = await response.json();
    } catch {
      data = await response.text();
    }

    if (isSuccess) {
      log(COLORS.GREEN, `  ✅ ${name}: ${response.status}`);
    } else {
      log(COLORS.RED, `  ❌ ${name}: ${response.status}`);
    }

    return { success: isSuccess, status: response.status, data };
  } catch (error) {
    log(COLORS.RED, `  ❌ ${name}: ${error.message}`);
    return { success: false, error: error.message };
  }
}

async function testEnvironment(envName) {
  const env = environments[envName];
  
  if (!env) {
    log(COLORS.RED, `Unknown environment: ${envName}`);
    return;
  }

  console.log('\n' + '='.repeat(60));
  log(COLORS.CYAN, `Testing: ${env.name} (${env.baseUrl})`);
  log(COLORS.BLUE, env.description);
  console.log('='.repeat(60) + '\n');

  const results = {
    passed: 0,
    failed: 0
  };

  // Test 1: Health check
  const health = await testEndpoint(env, 'Health Check', 'GET', '/health');
  health.success ? results.passed++ : results.failed++;

  // Test 2: Create session (with testing flag)
  const session = await testEndpoint(env, 'Create Session', 'POST', '/kyc/shufti/session', {
    userId: 'test_endpoint_user',
    userEmail: 'test@example.com',
    appLocale: 'en',
    userCountry: 'US',
    testing: true
  });
  session.success ? results.passed++ : results.failed++;

  let testReference = null;
  if (session.success && session.data?.reference) {
    testReference = session.data.reference;
  }

  // Test 3: Query sessions
  const query = await testEndpoint(env, 'Query Sessions', 'GET', '/kyc/shufti/sessions?limit=5');
  query.success ? results.passed++ : results.failed++;

  // Test 4: Get status by reference (if we created a session)
  if (testReference) {
    const status = await testEndpoint(env, 'Get Status by Reference', 'GET', `/kyc/shufti/status/${testReference}`);
    status.success ? results.passed++ : results.failed++;
  } else {
    log(COLORS.YELLOW, '  ⏭️  Get Status by Reference: Skipped (no test reference)');
  }

  // Test 5: Check user validated
  const validated = await testEndpoint(env, 'Check User Validated', 'GET', '/kyc/shufti/user/test_user_001/validated');
  validated.success ? results.passed++ : results.failed++;

  // Summary
  console.log('\n' + '-'.repeat(60));
  log(COLORS.CYAN, `Results for ${env.name}:`);
  log(COLORS.GREEN, `  ✅ Passed: ${results.passed}`);
  log(COLORS.RED, `  ❌ Failed: ${results.failed}`);
  console.log('-'.repeat(60));

  return results;
}

async function testAllEnvironments() {
  console.log('\n' + '='.repeat(60));
  console.log('  KYC Endpoint Testing - All Environments');
  console.log('='.repeat(60));

  const envNames = process.argv.slice(2);
  const envsToTest = envNames.length > 0 ? envNames : ['local'];

  const allResults = {};

  for (const envName of envsToTest) {
    allResults[envName] = await testEnvironment(envName);
  }

  // Overall summary
  console.log('\n' + '='.repeat(60));
  log(COLORS.CYAN, 'Overall Summary:');
  console.log('='.repeat(60));

  let totalPassed = 0;
  let totalFailed = 0;

  for (const [envName, results] of Object.entries(allResults)) {
    const env = environments[envName];
    console.log(`\n${env.name}:`);
    log(COLORS.GREEN, `  ✅ Passed: ${results.passed}`);
    log(COLORS.RED, `  ❌ Failed: ${results.failed}`);
    
    totalPassed += results.passed;
    totalFailed += results.failed;
  }

  console.log('\n' + '='.repeat(60));
  log(COLORS.CYAN, 'Total:');
  log(COLORS.GREEN, `  ✅ Passed: ${totalPassed}`);
  log(COLORS.RED, `  ❌ Failed: ${totalFailed}`);
  console.log('='.repeat(60) + '\n');

  console.log('Usage:');
  console.log('  node scripts/test-endpoints.js              # Test local only');
  console.log('  node scripts/test-endpoints.js local        # Test local');
  console.log('  node scripts/test-endpoints.js staging      # Test staging');
  console.log('  node scripts/test-endpoints.js production   # Test production');
  console.log('  node scripts/test-endpoints.js local staging production   # Test all\n');
}

// Run if called directly
if (require.main === module) {
  testAllEnvironments().then(() => process.exit(0)).catch(error => {
    console.error('\n❌ Error:', error.message);
    process.exit(1);
  });
}

module.exports = { testEnvironment, testAllEnvironments };









