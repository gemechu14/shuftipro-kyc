/**
 * ShuftiProKyc Test Harness
 * Self-contained testing environment with mocked dependencies
 * Run with: node tests/ShuftiProKycHarness.js
 */

const crypto = require('crypto');

// ============================================================================
// MOCKS
// ============================================================================

// Mock ErrorHandler
class MockErrorHandler {
  static errors = [];
  
  static add_error(message, data = null) {
    this.errors.push({ message, data });
    console.log(`[MockErrorHandler] ${message}`, data);
  }
  
  static has_errors() {
    return this.errors.length > 0;
  }
  
  static get_all_errors() {
    return this.errors;
  }
  
  static clear() {
    this.errors = [];
  }
}

// Mock Logger
class MockLogger {
  static logs = [];
  
  static writeLog({ flag, data = {}, action, critical = false, message = "" }) {
    const logEntry = {
      timestamp: new Date().toISOString(),
      flag,
      action,
      message,
      critical,
      data
    };
    this.logs.push(logEntry);
    console.log(`[MockLogger] ${flag}: ${message}`);
  }
  
  static writeLogs(logArray) {
    logArray.forEach(log => this.writeLog(log));
  }
  
  static clear() {
    this.logs = [];
  }
}

// Mock SafeUtils
class MockSafeUtils {
  static hasValue(value) {
    if (value === null || value === undefined) return false;
    if (typeof value === "string") return value.trim().length > 0;
    if (typeof value === "number") return !Number.isNaN(value);
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object") return Object.keys(value).length > 0;
    return true;
  }

  static sanitizeValidate(args = {}) {
    const result = {};
    
    for (const [key, rule] of Object.entries(args)) {
      const { value, type, required = false, default: defaultValue } = rule;
      
      if (!MockSafeUtils.hasValue(value)) {
        if (required) {
          throw new TypeError(`Missing required parameter: ${key}`);
        }
        result[key] = "default" in rule ? rule.default : null;
        continue;
      }
      
      // Basic type validation
      if (type === 'email' && value.includes('@')) {
        result[key] = value.toLowerCase();
      } else if (type === 'integer') {
        result[key] = parseInt(value, 10);
      } else {
        result[key] = value;
      }
    }
    
    return result;
  }

  static sanitizeEmail(val) {
    if (typeof val !== "string") return null;
    const input = val.trim();
    if (input === "" || !input.includes('@')) return null;
    return input.toLowerCase();
  }
}

// Mock ScyllaDb
class MockScyllaDb {
  static store = {};
  static config = {};
  
  static configure(config) {
    MockScyllaDb.config = config;
    return true;
  }
  
  static async loadTableConfigs(filePath) {
    console.log(`[MockScyllaDb] Loading table configs from ${filePath}`);
    return true;
  }
  
  static getSchemaFromConfig(table) {
    return {
      TableName: table,
      PK: 'pk',
      SK: 'sk'
    };
  }
  
  static validateKeys(table, key) {
    if (!key.pk || !key.sk) {
      throw new Error('Missing required key attributes');
    }
    return true;
  }
  
  static async putItem(table, item) {
    const key = `${table}:${item.pk}:${item.sk}`;
    MockScyllaDb.store[key] = { ...item };
    console.log(`[MockScyllaDb] PUT ${key}`);
    return true;
  }
  
  static async getItem(table, key) {
    const storeKey = `${table}:${key.pk}:${key.sk}`;
    const item = MockScyllaDb.store[storeKey];
    console.log(`[MockScyllaDb] GET ${storeKey} => ${item ? 'found' : 'not found'}`);
    return item || false;
  }
  
  static async query(table, keyConditionExpr, exprVals, options = {}) {
    console.log(`[MockScyllaDb] QUERY ${table} with ${keyConditionExpr}`);
    const results = [];
    
    for (const [key, item] of Object.entries(MockScyllaDb.store)) {
      if (key.startsWith(`${table}:`)) {
        // Simple pk matching
        if (exprVals[':pk'] && item.pk === exprVals[':pk']) {
          // Check time filter if present
          if (exprVals[':minTime']) {
            if (item.sk > exprVals[':minTime']) {
              results.push({ ...item });
            }
          } else {
            results.push({ ...item });
          }
        }
        // GSI query on ppk
        if (exprVals[':ppk'] && item.ppk === exprVals[':ppk']) {
          results.push({ ...item });
        }
      }
    }
    
    console.log(`[MockScyllaDb] Found ${results.length} items`);
    return results;
  }
  
  static async updateItem(table, key, data) {
    const storeKey = `${table}:${key.pk}:${key.sk}`;
    if (MockScyllaDb.store[storeKey]) {
      MockScyllaDb.store[storeKey] = {
        ...MockScyllaDb.store[storeKey],
        ...data
      };
      console.log(`[MockScyllaDb] UPDATE ${storeKey}`);
      return MockScyllaDb.store[storeKey];
    }
    return false;
  }
  
  static clear() {
    MockScyllaDb.store = {};
  }
}

// Mock fetch with different modes
let fetchMode = 'HAPPY';

global.fetch = async (url, options) => {
  console.log(`[MockFetch:${fetchMode}] ${options.method} ${url}`);
  
  if (fetchMode === 'HAPPY') {
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        event: 'request.pending',
        reference: 'test-ref-123',
        verification_url: 'https://shuftipro.com/verify/test-session'
      })
    };
  } else if (fetchMode === 'NON_200') {
    return {
      ok: false,
      status: 400,
      text: async () => JSON.stringify({
        error: 'Invalid request'
      })
    };
  } else if (fetchMode === 'INVALID_JSON') {
    return {
      ok: true,
      status: 200,
      text: async () => 'This is not JSON'
    };
  } else if (fetchMode === 'NETWORK_ERROR') {
    throw new Error('Network error: Connection refused');
  }
};

// ============================================================================
// SHUFTI PRO KYC CLASS (inline for testing)
// ============================================================================

class ShuftiProKyc {
  static #config = {
    CLIENT_ID: '',
    SECRET_KEY: '',
    API_URL: 'https://api.shuftipro.com/',
    CALLBACK_URL: '',
    REDIRECT_URL: '',
    TABLE: 'kyc_shufti',
    PER_MINUTE_LIMIT: 3,
  };
  
  static #isConfigured = false;
  
  // ShuftiPro supports all 240+ countries and 102 languages
  static SUPPORTED_COUNTRIES = 'all';
  static SUPPORTED_LANGUAGES = 'all';
  
  static configure(config = {}) {
    const validated = MockSafeUtils.sanitizeValidate({
      CLIENT_ID: { value: config.CLIENT_ID, type: 'string', required: true },
      SECRET_KEY: { value: config.SECRET_KEY, type: 'string', required: true },
      API_URL: { value: config.API_URL, type: 'string', required: true },
      CALLBACK_URL: { value: config.CALLBACK_URL, type: 'string', required: true },
      REDIRECT_URL: { value: config.REDIRECT_URL, type: 'string', required: true },
      TABLE: { value: config.TABLE, type: 'string', default: 'kyc_shufti' },
      PER_MINUTE_LIMIT: { value: config.PER_MINUTE_LIMIT, type: 'integer', default: 3 },
    });
    
    if (!validated.API_URL.endsWith('/')) {
      validated.API_URL += '/';
    }
    
    ShuftiProKyc.#config = validated;
    ShuftiProKyc.#isConfigured = true;
    return true;
  }
  
  static #ensureConfigured() {
    if (!ShuftiProKyc.#isConfigured) {
      throw new Error('ShuftiProKyc not configured');
    }
  }
  
  static #generateReference() {
    return `ref-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
  }
  
  static async #checkRateLimit(userId) {
    ShuftiProKyc.#ensureConfigured();
    const oneMinuteAgo = new Date(Date.now() - 60 * 1000).toISOString();
    const table = ShuftiProKyc.#config.TABLE;
    
    const items = await MockScyllaDb.query(
      table,
      'pk = :pk AND sk > :minTime',
      { ':pk': `user_${userId}`, ':minTime': oneMinuteAgo }
    );
    
    const recentRequests = items.filter(item => item.type === 'verification_request');
    
    if (recentRequests.length >= ShuftiProKyc.#config.PER_MINUTE_LIMIT) {
      const now = new Date().toISOString();
      await MockScyllaDb.putItem(table, {
        pk: `user_${userId}`,
        sk: now,
        type: 'rate_limit',
        created_at: now,
        ppk: 'rate_limit',
        count: recentRequests.length
      });
      
      MockLogger.writeLog({
        flag: 'kyc_rate_limit',
        action: 'Rate limit exceeded',
        message: `User ${userId} exceeded rate limit`,
        critical: true,
        data: { userId, time: Date.now() }
      });
      
      return false;
    }
    
    return true;
  }
  
  static async #checkExistingSessions(userId) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;
    
    const items = await MockScyllaDb.query(
      table,
      'pk = :pk',
      { ':pk': `user_${userId}` }
    );
    
    const verificationRequests = items
      .filter(item => item.type === 'verification_request')
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    
    for (const request of verificationRequests) {
      const meta = await MockScyllaDb.getItem(table, {
        pk: `meta_${request.reference}`,
        sk: 'meta'
      });
      
      if (meta) {
        if (meta.status === 'verification.accepted') {
          return {
            alreadyValidated: true,
            reference: request.reference,
            status: meta.status,
            verificationUrl: request.verificationUrl || ''
          };
        }
        
        const activeStatuses = ['request.pending', 'verification.pending'];
        const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
        const createdAt = new Date(meta.created_at);
        
        if (activeStatuses.includes(meta.status) && createdAt > thirtyMinutesAgo) {
          return {
            alreadyHasActive: true,
            reference: request.reference,
            status: meta.status,
            verificationUrl: request.verificationUrl || ''
          };
        }
      }
    }
    
    return null;
  }
  
  static async #callShuftiApi(payload) {
    ShuftiProKyc.#ensureConfigured();
    const url = ShuftiProKyc.#config.API_URL;
    
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    
    const responseText = await response.text();
    
    if (!response.ok) {
      throw new Error(`ShuftiPro API error: HTTP ${response.status}`);
    }
    
    return JSON.parse(responseText);
  }
  
  static async createVerificationSession({
    userId,
    userEmail,
    appLocale = 'en',
    userCountry = '',
    verificationMode = 'image_only',
    documentConfig = {}
  }) {
    ShuftiProKyc.#ensureConfigured();
    
    const validated = MockSafeUtils.sanitizeValidate({
      userId: { value: userId, type: 'string', required: true },
      userEmail: { value: userEmail, type: 'email', required: true },
      appLocale: { value: appLocale, type: 'string', default: 'en' }
    });
    
    const rateLimitOk = await ShuftiProKyc.#checkRateLimit(validated.userId);
    if (!rateLimitOk) {
      throw new Error('Rate limit exceeded');
    }
    
    const existing = await ShuftiProKyc.#checkExistingSessions(validated.userId);
    if (existing) {
      MockLogger.writeLog({
        flag: 'kyc_session_reused',
        action: 'Reused session',
        message: `User ${validated.userId} reused session`,
        data: { userId: validated.userId, time: Date.now() }
      });
      return { ...existing };
    }
    
    const reference = ShuftiProKyc.#generateReference();
    const now = new Date().toISOString();
    
    const apiResponse = await ShuftiProKyc.#callShuftiApi({
      reference,
      email: validated.userEmail
    });
    
    const verificationUrl = apiResponse.verification_url || '';
    const table = ShuftiProKyc.#config.TABLE;
    
    await MockScyllaDb.putItem(table, {
      pk: `user_${validated.userId}`,
      sk: now,
      type: 'verification_request',
      created_at: now,
      ppk: reference,
      userId: validated.userId,
      reference,
      verificationUrl
    });
    
    await MockScyllaDb.putItem(table, {
      pk: `meta_${reference}`,
      sk: 'meta',
      type: 'meta',
      created_at: now,
      ppk: reference,
      reference,
      userId: validated.userId,
      status: apiResponse.event || 'request.pending',
      lastEvent: apiResponse.event || 'request.pending',
      lastEventAt: now,
      verificationUrl
    });
    
    MockLogger.writeLog({
      flag: 'kyc_session_created',
      action: 'Session created',
      message: `KYC session created for user ${validated.userId}`,
      data: { userId: validated.userId, time: Date.now() }
    });
    
    return {
      reference,
      verificationUrl,
      alreadyValidated: false,
      alreadyHasActive: false,
      status: apiResponse.event || 'request.pending'
    };
  }
  
  static #verifyWebhookSignature(rawBodyString, signatureHeader) {
    ShuftiProKyc.#ensureConfigured();
    const computedSignature = crypto
      .createHmac('sha256', ShuftiProKyc.#config.SECRET_KEY)
      .update(rawBodyString)
      .digest('hex');
    return computedSignature === signatureHeader;
  }
  
  static async handleWebhook({ rawBodyString, signatureHeader }) {
    ShuftiProKyc.#ensureConfigured();
    
    if (!ShuftiProKyc.#verifyWebhookSignature(rawBodyString, signatureHeader)) {
      MockErrorHandler.add_error('Invalid webhook signature');
      MockLogger.writeLog({
        flag: 'kyc_signature_invalid',
        action: 'Invalid signature',
        message: 'Webhook signature verification failed',
        critical: true,
        data: { time: Date.now() }
      });
      return { ok: false, error: 'Invalid signature' };
    }
    
    let payload;
    try {
      payload = JSON.parse(rawBodyString);
    } catch (error) {
      return { ok: false, error: 'Invalid JSON' };
    }
    
    const reference = payload.reference;
    const event = payload.event;
    const now = new Date().toISOString();
    const table = ShuftiProKyc.#config.TABLE;
    
    const meta = await MockScyllaDb.getItem(table, {
      pk: `meta_${reference}`,
      sk: 'meta'
    });
    
    if (!meta) {
      return { ok: false, error: 'Reference not found' };
    }
    
    const userId = meta.userId;
    
    await MockScyllaDb.putItem(table, {
      pk: `user_${userId}`,
      sk: now,
      type: 'webhook_event',
      created_at: now,
      ppk: reference,
      reference,
      event
    });
    
    await MockScyllaDb.updateItem(
      table,
      { pk: `meta_${reference}`, sk: 'meta' },
      {
        status: event,
        lastEvent: event,
        lastEventAt: now
      }
    );
    
    MockLogger.writeLog({
      flag: 'kyc_webhook_received',
      action: 'Webhook processed',
      message: `Webhook for ${reference}: ${event}`,
      data: { reference, time: Date.now() }
    });
    
    return { ok: true, reference, event };
  }
  
  static async getRecordByReference(reference) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;
    
    const items = await MockScyllaDb.query(
      table,
      'ppk = :ppk',
      { ':ppk': reference },
      { IndexName: 'GSI1' }
    );
    
    return {
      meta: items.find(item => item.type === 'meta'),
      verificationRequests: items.filter(item => item.type === 'verification_request'),
      webhookEvents: items.filter(item => item.type === 'webhook_event'),
      statusChanges: items.filter(item => item.type === 'status_change')
    };
  }
  
  static async isUserValidated(userId) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;
    
    const items = await MockScyllaDb.query(
      table,
      'pk = :pk',
      { ':pk': `user_${userId}` }
    );
    
    const verificationRequests = items.filter(item => item.type === 'verification_request');
    
    for (const request of verificationRequests) {
      const meta = await MockScyllaDb.getItem(table, {
        pk: `meta_${request.reference}`,
        sk: 'meta'
      });
      
      if (meta && meta.status === 'verification.accepted') {
        return true;
      }
    }
    
    return false;
  }
  
  static async updateRecordStatus(reference, newStatus) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;
    
    const meta = await MockScyllaDb.getItem(table, {
      pk: `meta_${reference}`,
      sk: 'meta'
    });
    
    if (!meta) {
      return false;
    }
    
    const now = new Date().toISOString();
    
    await MockScyllaDb.updateItem(
      table,
      { pk: `meta_${reference}`, sk: 'meta' },
      {
        status: newStatus,
        lastEvent: newStatus,
        lastEventAt: now,
        manuallyUpdated: true
      }
    );
    
    await MockScyllaDb.putItem(table, {
      pk: `user_${meta.userId}`,
      sk: now,
      type: 'status_change',
      created_at: now,
      ppk: reference,
      reference,
      oldStatus: meta.status,
      newStatus
    });
    
    MockLogger.writeLog({
      flag: 'kyc_status_updated',
      action: 'Status updated',
      message: `Status changed to ${newStatus}`,
      data: { reference, time: Date.now() }
    });
    
    return true;
  }
}

// ============================================================================
// TEST SCENARIOS
// ============================================================================

async function test() {
  console.log('\n' + '='.repeat(70));
  console.log('SHUFTI PRO KYC TEST HARNESS');
  console.log('='.repeat(70) + '\n');
  
  let passed = 0;
  let failed = 0;
  
  const assert = (condition, message) => {
    if (condition) {
      console.log(`✅ ${message}`);
      passed++;
    } else {
      console.log(`❌ ${message}`);
      failed++;
    }
  };
  
  // Test 1: Configure
  console.log('\n--- TEST 1: Configuration ---');
  try {
    ShuftiProKyc.configure({
      CLIENT_ID: 'test_client',
      SECRET_KEY: 'test_secret',
      API_URL: 'https://api.shuftipro.com',
      CALLBACK_URL: 'https://test.com/webhook',
      REDIRECT_URL: 'https://test.com/redirect',
      TABLE: 'kyc_shufti',
      PER_MINUTE_LIMIT: 3
    });
    assert(true, 'Configuration successful');
  } catch (error) {
    assert(false, `Configuration failed: ${error.message}`);
  }
  
  // Test 2: New session creation (happy path)
  console.log('\n--- TEST 2: New Session Creation ---');
  fetchMode = 'HAPPY';
  MockScyllaDb.clear();
  MockLogger.clear();
  
  try {
    const result = await ShuftiProKyc.createVerificationSession({
      userId: 'user_001',
      userEmail: 'test@example.com',
      appLocale: 'en'
    });
    
    assert(result.reference, 'Reference generated');
    assert(result.verificationUrl, 'Verification URL returned');
    assert(!result.alreadyValidated, 'Not already validated');
    assert(!result.alreadyHasActive, 'No active session');
    assert(MockLogger.logs.some(l => l.flag === 'kyc_session_created'), 'Session creation logged');
  } catch (error) {
    assert(false, `Session creation failed: ${error.message}`);
  }
  
  // Test 3: Reuse active session
  console.log('\n--- TEST 3: Reuse Active Session ---');
  try {
    const result = await ShuftiProKyc.createVerificationSession({
      userId: 'user_001',
      userEmail: 'test@example.com',
      appLocale: 'en'
    });
    
    assert(result.alreadyHasActive, 'Active session detected');
    assert(MockLogger.logs.some(l => l.flag === 'kyc_session_reused'), 'Session reuse logged');
  } catch (error) {
    assert(false, `Session reuse failed: ${error.message}`);
  }
  
  // Test 4: Webhook processing (accepted)
  console.log('\n--- TEST 4: Webhook Processing ---');
  try {
    // Get the reference from previous test
    const items = await MockScyllaDb.query('kyc_shufti', 'pk = :pk', { ':pk': 'user_user_001' });
    const request = items.find(i => i.type === 'verification_request');
    
    const webhookPayload = JSON.stringify({
      reference: request.reference,
      event: 'verification.accepted'
    });
    
    const signature = crypto
      .createHmac('sha256', 'test_secret')
      .update(webhookPayload)
      .digest('hex');
    
    const result = await ShuftiProKyc.handleWebhook({
      rawBodyString: webhookPayload,
      signatureHeader: signature
    });
    
    assert(result.ok, 'Webhook processed successfully');
    assert(result.event === 'verification.accepted', 'Event is verification.accepted');
    assert(MockLogger.logs.some(l => l.flag === 'kyc_webhook_received'), 'Webhook logged');
  } catch (error) {
    assert(false, `Webhook processing failed: ${error.message}`);
  }
  
  // Test 5: Reuse validated session
  console.log('\n--- TEST 5: Reuse Validated Session ---');
  try {
    const result = await ShuftiProKyc.createVerificationSession({
      userId: 'user_001',
      userEmail: 'test@example.com',
      appLocale: 'en'
    });
    
    assert(result.alreadyValidated, 'Validated session detected');
    assert(result.status === 'verification.accepted', 'Status is accepted');
  } catch (error) {
    assert(false, `Validated session reuse failed: ${error.message}`);
  }
  
  // Test 6: Check user validated
  console.log('\n--- TEST 6: Check User Validated ---');
  try {
    const isValidated = await ShuftiProKyc.isUserValidated('user_001');
    assert(isValidated === true, 'User is validated');
  } catch (error) {
    assert(false, `Check validated failed: ${error.message}`);
  }
  
  // Test 7: Invalid webhook signature
  console.log('\n--- TEST 7: Invalid Webhook Signature ---');
  MockErrorHandler.clear();
  try {
    const result = await ShuftiProKyc.handleWebhook({
      rawBodyString: '{"reference":"test","event":"test"}',
      signatureHeader: 'invalid_signature'
    });
    
    assert(!result.ok, 'Webhook rejected');
    assert(result.error === 'Invalid signature', 'Correct error message');
    assert(MockLogger.logs.some(l => l.flag === 'kyc_signature_invalid'), 'Invalid signature logged');
  } catch (error) {
    assert(false, `Invalid signature test failed: ${error.message}`);
  }
  
  // Test 8: Invalid JSON webhook
  console.log('\n--- TEST 8: Invalid JSON Webhook ---');
  try {
    const signature = crypto.createHmac('sha256', 'test_secret').update('not json').digest('hex');
    const result = await ShuftiProKyc.handleWebhook({
      rawBodyString: 'not json',
      signatureHeader: signature
    });
    
    assert(!result.ok, 'Invalid JSON rejected');
    assert(result.error === 'Invalid JSON', 'Correct error message');
  } catch (error) {
    assert(false, `Invalid JSON test failed: ${error.message}`);
  }
  
  // Test 9: Rate limiting
  console.log('\n--- TEST 9: Rate Limiting ---');
  MockScyllaDb.clear();
  MockLogger.clear();
  fetchMode = 'HAPPY';
  
  try {
    // Create 3 sessions rapidly
    // To prevent reuse, mark sessions as timeout so they won't be reused
    for (let i = 0; i < 3; i++) {
      const result = await ShuftiProKyc.createVerificationSession({
        userId: 'user_002',
        userEmail: 'test2@example.com',
        appLocale: 'en'
      });
      
      // Mark session as timeout so it won't be reused
      // But keep created_at recent so it counts toward rate limit
      const metaKey = `kyc_shufti:meta_${result.reference}:meta`;
      if (MockScyllaDb.store[metaKey]) {
        MockScyllaDb.store[metaKey].status = 'request.timeout'; // Will be skipped for reuse
      }
    }
    
    // 4th should be rate limited
    try {
      await ShuftiProKyc.createVerificationSession({
        userId: 'user_002',
        userEmail: 'test2@example.com',
        appLocale: 'en'
      });
      assert(false, 'Rate limit should have been triggered');
    } catch (error) {
      assert(error.message.includes('Rate limit'), 'Rate limit triggered');
      assert(MockLogger.logs.some(l => l.flag === 'kyc_rate_limit'), 'Rate limit logged');
    }
  } catch (error) {
    assert(false, `Rate limit test failed: ${error.message}`);
  }
  
  // Test 10: Network error handling
  console.log('\n--- TEST 10: Network Error Handling ---');
  fetchMode = 'NETWORK_ERROR';
  MockScyllaDb.clear();
  
  try {
    await ShuftiProKyc.createVerificationSession({
      userId: 'user_003',
      userEmail: 'test3@example.com',
      appLocale: 'en'
    });
    assert(false, 'Should have thrown network error');
  } catch (error) {
    assert(error.message.includes('Network error'), 'Network error caught');
  }
  
  // Test 11: Manual status update
  console.log('\n--- TEST 11: Manual Status Update ---');
  fetchMode = 'HAPPY';
  MockScyllaDb.clear();
  
  try {
    const session = await ShuftiProKyc.createVerificationSession({
      userId: 'user_004',
      userEmail: 'test4@example.com',
      appLocale: 'en'
    });
    
    const updated = await ShuftiProKyc.updateRecordStatus(
      session.reference,
      'verification.declined'
    );
    
    assert(updated, 'Status updated successfully');
    assert(MockLogger.logs.some(l => l.flag === 'kyc_status_updated'), 'Status update logged');
  } catch (error) {
    assert(false, `Manual status update failed: ${error.message}`);
  }
  
  // Test 12: Get record by reference
  console.log('\n--- TEST 12: Get Record by Reference ---');
  try {
    // Get a reference from the previous test (user_004)
    const items = await MockScyllaDb.query('kyc_shufti', 'pk = :pk', { ':pk': 'user_user_004' });
    const request = items.find(i => i.type === 'verification_request');
    
    if (!request || !request.reference) {
      // If no request found, create one first
      const session = await ShuftiProKyc.createVerificationSession({
        userId: 'user_005',
        userEmail: 'test5@example.com',
        appLocale: 'en'
      });
      
      const record = await ShuftiProKyc.getRecordByReference(session.reference);
      assert(record.meta, 'Meta record found');
      assert(record.verificationRequests.length > 0, 'Verification request found');
    } else {
      const record = await ShuftiProKyc.getRecordByReference(request.reference);
      assert(record.meta, 'Meta record found');
      assert(record.verificationRequests.length > 0, 'Verification request found');
    }
  } catch (error) {
    assert(false, `Get record failed: ${error.message}`);
  }
  
  // Test 13: Session timeout handling
  console.log('\n--- TEST 13: Session Timeout Handling ---');
  MockScyllaDb.clear();
  MockLogger.clear();
  fetchMode = 'HAPPY';
  
  try {
    // Create a session
    const session = await ShuftiProKyc.createVerificationSession({
      userId: 'user_006',
      userEmail: 'test6@example.com',
      appLocale: 'en'
    });
    
    // Simulate timeout webhook
    const timeoutPayload = JSON.stringify({
      reference: session.reference,
      event: 'request.timeout'
    });
    
    const signature = crypto
      .createHmac('sha256', 'test_secret')
      .update(timeoutPayload)
      .digest('hex');
    
    const webhookResult = await ShuftiProKyc.handleWebhook({
      rawBodyString: timeoutPayload,
      signatureHeader: signature
    });
    
    assert(webhookResult.ok, 'Timeout webhook processed');
    
    // Try to create new session - should create new one, not reuse
    const newSession = await ShuftiProKyc.createVerificationSession({
      userId: 'user_006',
      userEmail: 'test6@example.com',
      appLocale: 'en'
    });
    
    assert(newSession.reference !== session.reference, 'New session created after timeout');
    assert(!newSession.alreadyHasActive, 'Timeout session not considered active');
    assert(MockLogger.logs.some(l => l.flag === 'kyc_session_created'), 'New session logged');
  } catch (error) {
    assert(false, `Timeout test failed: ${error.message}`);
  }
  
  // Summary
  console.log('\n' + '='.repeat(70));
  console.log('TEST SUMMARY');
  console.log('='.repeat(70));
  console.log(`✅ Passed: ${passed}`);
  console.log(`❌ Failed: ${failed}`);
  console.log(`📊 Total:  ${passed + failed}`);
  console.log(`🎯 Success Rate: ${((passed / (passed + failed)) * 100).toFixed(1)}%`);
  console.log('='.repeat(70) + '\n');
  
  if (failed === 0) {
    console.log('🎉 All tests passed!\n');
  } else {
    console.log('⚠️  Some tests failed. Please review.\n');
  }
}

// Run tests
test().catch(console.error);

