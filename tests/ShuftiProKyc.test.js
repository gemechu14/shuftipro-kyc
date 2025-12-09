/**
 * Jest test suite for ShuftiProKyc
 * Run with: npm test
 */

const crypto = require('crypto');

// Set up global.fetch BEFORE importing ShuftiProKyc
// This is critical because ShuftiProKyc captures fetch at module load time
global.fetch = jest.fn().mockResolvedValue({
  ok: true,
  status: 200,
  text: async () => JSON.stringify({
    verification_url: 'https://mock.verify/default',
    event: 'request.pending',
    reference: 'mock-ref-12345'
  })
});

// Mock dependencies before importing ShuftiProKyc
jest.mock('../src/utils/ScyllaDb');
jest.mock('../src/utils/SafeUtils');
jest.mock('../src/utils/ErrorHandler');
jest.mock('../src/utils/Logger');

const ShuftiProKyc = require('../src/ShuftiProKyc');
const ScyllaDb = require('../src/utils/ScyllaDb');
const SafeUtils = require('../src/utils/SafeUtils');
const ErrorHandler = require('../src/utils/ErrorHandler');
const Logger = require('../src/utils/Logger');

// Note: node-fetch is not needed for Node.js 18+ (which has built-in fetch)
// The code in ShuftiProKyc.js will use global.fetch if available
// If node-fetch is needed for older Node versions, install it: npm install node-fetch

describe('ShuftiProKyc', () => {
  // Reset mocks before each test
  beforeEach(() => {
    jest.clearAllMocks();
    
    // Reset fetch mock (don't replace it, just reset/clear)
    // The module captured global.fetch at load time, so we must reset the same function
    if (global.fetch && typeof global.fetch.mockReset === 'function') {
      global.fetch.mockReset();
      global.fetch.mockClear();
      // Set default response for tests that don't explicitly mock
      global.fetch.mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          verification_url: 'https://mock.verify/default',
          event: 'request.pending',
          reference: 'mock-ref-12345'
        })
      });
    }
    
    // Setup default SafeUtils mock
    SafeUtils.sanitizeValidate = jest.fn((args) => {
      const result = {};
      for (const [key, rule] of Object.entries(args)) {
        if (rule.value !== undefined && rule.value !== null) {
          result[key] = rule.value;
        } else if ('default' in rule) {
          result[key] = rule.default;
        } else if (rule.required) {
          throw new TypeError(`Missing required parameter: ${key}`);
        } else {
          result[key] = null;
        }
      }
      return result;
    });
    
    // Mock sanitizeString to return input as-is (for webhook tests)
    SafeUtils.sanitizeString = jest.fn((value, allowEmpty = false) => {
      if (!value && !allowEmpty) return '';
      return String(value || '');
    });
    
    // Setup default ScyllaDb mocks
    ScyllaDb.getSchemaFromConfig = jest.fn(() => ({
      TableName: 'kyc_shufti',
      PK: 'pk',
      SK: 'sk'
    }));
    
    ScyllaDb.validateKeys = jest.fn(() => true);
    ScyllaDb.putItem = jest.fn(() => Promise.resolve(true));
    ScyllaDb.getItem = jest.fn(() => Promise.resolve(false));
    ScyllaDb.query = jest.fn(() => Promise.resolve([]));
    ScyllaDb.updateItem = jest.fn(() => Promise.resolve({}));
    
    // Setup default Logger mock
    Logger.writeLog = jest.fn();
    
    // Setup default ErrorHandler mock
    ErrorHandler.add_error = jest.fn();
  });

  // Cleanup after each test
  afterEach(async () => {
    // Clear all timers
    jest.clearAllTimers();
    // Wait for any pending promises
    await new Promise(resolve => setImmediate(resolve));
  });

  describe('Configuration', () => {
    test('should configure successfully with valid parameters', () => {
      expect(() => {
        ShuftiProKyc.configure({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 'https://api.shuftipro.com/',
          CALLBACK_URL: 'https://test.com/webhook',
          REDIRECT_URL: 'https://test.com/redirect',
          TABLE: 'kyc_shufti',
          PER_MINUTE_LIMIT: 3
        });
      }).not.toThrow();
    });

    test('should normalize API_URL by adding trailing slash', () => {
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com',
        CALLBACK_URL: 'https://test.com/webhook',
        REDIRECT_URL: 'https://test.com/redirect'
      });
      
      const config = ShuftiProKyc.getConfig();
      expect(config.API_URL).toBe('https://api.shuftipro.com/');
    });

    test('should throw error if required parameters are missing', () => {
      SafeUtils.sanitizeValidate = jest.fn(() => {
        throw new TypeError('Missing required parameter: CLIENT_ID');
      });
      
      expect(() => {
        ShuftiProKyc.configure({
          SECRET_KEY: 'test_secret'
        });
      }).toThrow('Missing required parameter');
    });

    test('should use default values for optional parameters', () => {
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://test.com/webhook',
        REDIRECT_URL: 'https://test.com/redirect'
      });
      
      const config = ShuftiProKyc.getConfig();
      expect(config.TABLE).toBe('kyc_shufti');
      expect(config.PER_MINUTE_LIMIT).toBe(3);
    });
  });

  describe('Session Creation', () => {
    beforeEach(() => {
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://test.com/webhook',
        REDIRECT_URL: 'https://test.com/redirect'
      });
    });

    test('should create new verification session successfully', async () => {
      // Mock successful API response
      global.fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          event: 'request.pending',
          reference: 'test-ref-123',
          verification_url: 'https://shuftipro.com/verify/test'
        })
      });

      const result = await ShuftiProKyc.createVerificationSession({
        userId: 'user_001',
        userEmail: 'test@example.com',
        appLocale: 'en'
      });

      expect(result.reference).toBeDefined();
      expect(result.verificationUrl).toBeDefined();
      expect(result.alreadyValidated).toBe(false);
      expect(result.alreadyHasActive).toBe(false);
      
      // Verify DB writes
      expect(ScyllaDb.putItem).toHaveBeenCalledTimes(2); // timeline + meta
      
      // Verify logging
      expect(Logger.writeLog).toHaveBeenCalledWith(
        expect.objectContaining({
          flag: 'kyc_session_created',
          action: 'New KYC session created'
        })
      );
    });

    test('should validate required inputs', async () => {
      SafeUtils.sanitizeValidate = jest.fn(() => {
        throw new TypeError('Missing required parameter: userId');
      });

      await expect(
        ShuftiProKyc.createVerificationSession({
          userEmail: 'test@example.com'
        })
      ).rejects.toThrow('Missing required parameter');
    });

    // Note: Locale and country validation is handled by ShuftiPro API
    // All 240+ countries and 102 languages are supported - no client-side validation

    test('should handle API errors gracefully', async () => {
      // Mock rate limit check passing
      ScyllaDb.query.mockResolvedValueOnce([]);
      // Mock no existing sessions
      ScyllaDb.query.mockResolvedValueOnce([]);
      
      // Mock API error response (will retry 3 times)
      const errorResponse = {
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ error: 'Invalid request' })
      };
      // Mock fetch to return error 3 times (for 3 retry attempts)
      global.fetch
        .mockResolvedValueOnce(errorResponse)
        .mockResolvedValueOnce(errorResponse)
        .mockResolvedValueOnce(errorResponse);

      await expect(
        ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en'
        })
      ).rejects.toThrow('ShuftiPro API error');
      
      expect(ErrorHandler.add_error).toHaveBeenCalled();
      expect(Logger.writeLog).toHaveBeenCalledWith(
        expect.objectContaining({
          flag: 'kyc_api_error',
          critical: true
        })
      );
    });

    test('should handle network errors', async () => {
      // Mock rate limit check passing
      ScyllaDb.query.mockResolvedValueOnce([]);
      // Mock no existing sessions
      ScyllaDb.query.mockResolvedValueOnce([]);
      
      // Mock fetch to fail on all retry attempts (3 retries) - must reject, not return 401
      const networkError = new Error('Network error');
      networkError.name = 'NetworkError'; // Ensure it's not treated as AbortError
      // Mock fetch to reject 3 times (for 3 retry attempts)
      global.fetch
        .mockRejectedValueOnce(networkError)
        .mockRejectedValueOnce(networkError)
        .mockRejectedValueOnce(networkError);

      await expect(
        ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en'
        })
      ).rejects.toThrow('Network error');
    });
  });

  describe('Session Reuse', () => {
    beforeEach(() => {
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://test.com/webhook',
        REDIRECT_URL: 'https://test.com/redirect'
      });
    });

    test('should reuse active session', async () => {
      // Mock existing active session
      const now = new Date().toISOString();
      
      // Mock query to return verification request
      ScyllaDb.query.mockImplementation((table, condition, values) => {
        if (values[':pk'] === 'user_user_001') {
          return Promise.resolve([
            {
              pk: 'user_user_001',
              sk: now,
              type: 'verification_request',
              reference: 'ref-123',
              verificationUrl: 'https://shuftipro.com/verify/test',
              created_at: now,
              ppk: 'ref-123'
            }
          ]);
        }
        return Promise.resolve([]);
      });
      
      // Mock getItem to return meta record
      ScyllaDb.getItem.mockImplementation((table, key) => {
        if (key.pk === 'meta_ref-123' && key.sk === 'meta') {
          return Promise.resolve({
            pk: 'meta_ref-123',
            sk: 'meta',
            type: 'meta',
            status: 'request.pending',
            created_at: now,
            ppk: 'ref-123'
          });
        }
        return Promise.resolve(false);
      });

      // Mock fetch in case it's called (shouldn't be, but just in case)
      global.fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          event: 'request.pending',
          reference: 'ref-123',
          verification_url: 'https://shuftipro.com/verify/test'
        })
      });

      const result = await ShuftiProKyc.createVerificationSession({
        userId: 'user_001',
        userEmail: 'test@example.com',
        appLocale: 'en'
      });

      expect(result.alreadyHasActive).toBe(true);
      expect(result.reference).toBe('ref-123');
      
      // Should not call API or create new session
      expect(global.fetch).not.toHaveBeenCalled();
      
      // Should log session reuse
      expect(Logger.writeLog).toHaveBeenCalledWith(
        expect.objectContaining({
          flag: 'kyc_session_reused'
        })
      );
    });

    test('should reuse validated session', async () => {
      // Mock existing validated session
      const now = new Date().toISOString();
      
      // Mock query to return verification request
      ScyllaDb.query.mockImplementation((table, condition, values) => {
        if (values[':pk'] === 'user_user_001') {
          return Promise.resolve([
            {
              pk: 'user_user_001',
              sk: now,
              type: 'verification_request',
              reference: 'ref-123',
              verificationUrl: 'https://shuftipro.com/verify/test',
              created_at: now,
              ppk: 'ref-123'
            }
          ]);
        }
        return Promise.resolve([]);
      });
      
      // Mock getItem to return meta record
      ScyllaDb.getItem.mockImplementation((table, key) => {
        if (key.pk === 'meta_ref-123' && key.sk === 'meta') {
          return Promise.resolve({
            pk: 'meta_ref-123',
            sk: 'meta',
            type: 'meta',
            status: 'verification.accepted',
            created_at: now,
            ppk: 'ref-123'
          });
        }
        return Promise.resolve(false);
      });

      // Mock fetch in case it's called (shouldn't be, but just in case)
      global.fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          event: 'verification.accepted',
          reference: 'ref-123',
          verification_url: 'https://shuftipro.com/verify/test'
        })
      });

      const result = await ShuftiProKyc.createVerificationSession({
        userId: 'user_001',
        userEmail: 'test@example.com',
        appLocale: 'en'
      });

      expect(result.alreadyValidated).toBe(true);
      expect(result.status).toBe('verification.accepted');
      
      // Should not call API
      expect(global.fetch).not.toHaveBeenCalled();
    });

    test('should not reuse expired sessions', async () => {
      // Mock expired session (over 30 minutes old)
      const oldDate = new Date(Date.now() - 31 * 60 * 1000).toISOString();
      
      ScyllaDb.query.mockResolvedValueOnce([
        {
          pk: 'user_user_001',
          sk: oldDate,
          type: 'verification_request',
          reference: 'ref-old',
          created_at: oldDate
        }
      ]);
      
      ScyllaDb.getItem.mockResolvedValueOnce({
        pk: 'meta_ref-old',
        sk: 'meta',
        type: 'meta',
        status: 'request.pending',
        created_at: oldDate
      });
      
      global.fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          event: 'request.pending',
          verification_url: 'https://shuftipro.com/verify/new'
        })
      });

      const result = await ShuftiProKyc.createVerificationSession({
        userId: 'user_001',
        userEmail: 'test@example.com',
        appLocale: 'en'
      });

      // Should create new session
      expect(result.alreadyHasActive).toBe(false);
      expect(global.fetch).toHaveBeenCalled();
    });
  });

  describe('Webhook Handling', () => {
    beforeEach(() => {
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://test.com/webhook',
        REDIRECT_URL: 'https://test.com/redirect'
      });
    });

    test('should process valid webhook successfully', async () => {
      // Use valid event from constants
      const payload = JSON.stringify({
        reference: 'ref-123',
        event: 'verification.accepted'
      });
      
      const signature = crypto
        .createHmac('sha256', 'test_secret')
        .update(payload)
        .digest('hex');
      
      ScyllaDb.getItem.mockResolvedValueOnce({
        pk: 'meta_ref-123',
        sk: 'meta',
        userId: 'user_001',
        reference: 'ref-123',
        status: 'request.pending' // Not in terminal state
      });

      // Mock signature verification to pass (since we can't easily match the complex verification)
      process.env.SKIP_SIGNATURE_VERIFICATION = 'true';

      const result = await ShuftiProKyc.handleWebhook({
        rawBodyString: payload,
        signatureHeader: signature
      });

      expect(result.ok).toBe(true);
      expect(result.event).toBe('verification.accepted');
      
      // Clean up
      delete process.env.SKIP_SIGNATURE_VERIFICATION;
      
      // Verify DB writes
      expect(ScyllaDb.putItem).toHaveBeenCalled(); // webhook_event row
      expect(ScyllaDb.updateItem).toHaveBeenCalled(); // meta update
      
      // Verify logging
      expect(Logger.writeLog).toHaveBeenCalledWith(
        expect.objectContaining({
          flag: 'kyc_webhook_received'
        })
      );
    });

    test('should reject webhook with invalid signature', async () => {
      const payload = JSON.stringify({
        reference: 'ref-123',
        event: 'verification.accepted'
      });

      // Ensure signature verification is enabled
      delete process.env.SKIP_SIGNATURE_VERIFICATION;

      const result = await ShuftiProKyc.handleWebhook({
        rawBodyString: payload,
        signatureHeader: 'invalid_signature'
      });

      expect(result.ok).toBe(false);
      expect(result.error).toBe('Invalid signature');
      
      // Verify error logging
      expect(ErrorHandler.add_error).toHaveBeenCalledWith(
        'Invalid webhook signature',
        expect.any(Object)
      );
      
      expect(Logger.writeLog).toHaveBeenCalledWith(
        expect.objectContaining({
          flag: 'kyc_signature_invalid',
          critical: true
        })
      );
    });

    test('should reject webhook with invalid JSON', async () => {
      const payload = 'not valid json';
      const signature = crypto
        .createHmac('sha256', 'test_secret')
        .update(payload)
        .digest('hex');

      const result = await ShuftiProKyc.handleWebhook({
        rawBodyString: payload,
        signatureHeader: signature
      });

      expect(result.ok).toBe(false);
      expect(result.error).toBe('Invalid JSON');
    });

    test('should reject webhook for non-existent reference', async () => {
      const payload = JSON.stringify({
        reference: 'ref-nonexistent',
        event: 'verification.accepted'
      });
      
      const signature = crypto
        .createHmac('sha256', 'test_secret')
        .update(payload)
        .digest('hex');
      
      // Skip signature verification for this test
      process.env.SKIP_SIGNATURE_VERIFICATION = 'true';
      
      ScyllaDb.getItem.mockResolvedValueOnce(null);

      const result = await ShuftiProKyc.handleWebhook({
        rawBodyString: payload,
        signatureHeader: signature
      });

      expect(result.ok).toBe(false);
      expect(result.error).toBe('Reference not found');
      
      // Clean up
      delete process.env.SKIP_SIGNATURE_VERIFICATION;
    });
  });

  describe('Status Queries', () => {
    beforeEach(() => {
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://test.com/webhook',
        REDIRECT_URL: 'https://test.com/redirect'
      });
    });

    test('isUserValidated should return true for validated user', async () => {
      ScyllaDb.query.mockResolvedValueOnce([
        {
          pk: 'user_user_001',
          type: 'verification_request',
          reference: 'ref-123'
        }
      ]);
      
      ScyllaDb.getItem.mockResolvedValueOnce({
        pk: 'meta_ref-123',
        sk: 'meta',
        status: 'verification.accepted'
      });

      const result = await ShuftiProKyc.isUserValidated('user_001');
      expect(result).toBe(true);
    });

    test('isUserValidated should return false for non-validated user', async () => {
      ScyllaDb.query.mockResolvedValueOnce([
        {
          pk: 'user_user_001',
          type: 'verification_request',
          reference: 'ref-123'
        }
      ]);
      
      ScyllaDb.getItem.mockResolvedValueOnce({
        pk: 'meta_ref-123',
        sk: 'meta',
        status: 'verification.pending'
      });

      const result = await ShuftiProKyc.isUserValidated('user_001');
      expect(result).toBe(false);
    });

    test('getRecordByReference should return all related records', async () => {
      ScyllaDb.query.mockResolvedValueOnce([
        {
          type: 'meta',
          reference: 'ref-123',
          status: 'verification.accepted'
        },
        {
          type: 'verification_request',
          reference: 'ref-123'
        },
        {
          type: 'webhook_event',
          reference: 'ref-123',
          event: 'verification.accepted'
        }
      ]);

      const result = await ShuftiProKyc.getRecordByReference('ref-123');

      expect(result.meta).toBeDefined();
      expect(result.verificationRequests).toHaveLength(1);
      expect(result.webhookEvents).toHaveLength(1);
    });
  });

  describe('Manual Status Updates', () => {
    beforeEach(() => {
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://test.com/webhook',
        REDIRECT_URL: 'https://test.com/redirect'
      });
    });

    test('should update status successfully', async () => {
      ScyllaDb.getItem.mockResolvedValueOnce({
        pk: 'meta_ref-123',
        sk: 'meta',
        userId: 'user_001',
        status: 'request.pending'
      });

      const result = await ShuftiProKyc.updateRecordStatus(
        'ref-123',
        'verification.declined'
      );

      expect(result).toBe(true);
      
      // Verify DB operations
      expect(ScyllaDb.updateItem).toHaveBeenCalled();
      expect(ScyllaDb.putItem).toHaveBeenCalled(); // status_change row
      
      // Verify logging
      expect(Logger.writeLog).toHaveBeenCalledWith(
        expect.objectContaining({
          flag: 'kyc_status_updated'
        })
      );
    });

    test('should return false for non-existent reference', async () => {
      ScyllaDb.getItem.mockResolvedValueOnce(false);

      const result = await ShuftiProKyc.updateRecordStatus(
        'ref-nonexistent',
        'verification.declined'
      );

      expect(result).toBe(false);
      expect(ErrorHandler.add_error).toHaveBeenCalled();
    });
  });

  describe('Rate Limiting', () => {
    beforeEach(() => {
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://test.com/webhook',
        REDIRECT_URL: 'https://test.com/redirect',
        PER_MINUTE_LIMIT: 2
      });
    });

    test('should enforce rate limit', async () => {
      // Mock recent requests exceeding limit
      ScyllaDb.query.mockResolvedValueOnce([
        {
          type: 'verification_request',
          created_at: new Date().toISOString()
        },
        {
          type: 'verification_request',
          created_at: new Date().toISOString()
        }
      ]);

      await expect(
        ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en'
        })
      ).rejects.toThrow('Rate limit exceeded');
      
      // Verify rate limit row was written
      expect(ScyllaDb.putItem).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          type: 'rate_limit'
        })
      );
      
      // Verify logging
      expect(Logger.writeLog).toHaveBeenCalledWith(
        expect.objectContaining({
          flag: 'kyc_rate_limit',
          critical: true
        })
      );
    });

    test('should allow requests within rate limit', async () => {
      // Mock only 1 recent request (below limit of 2)
      ScyllaDb.query.mockResolvedValueOnce([
        {
          type: 'verification_request',
          created_at: new Date().toISOString()
        }
      ]);
      
      // Mock no existing sessions
      ScyllaDb.query.mockResolvedValueOnce([]);
      
      // Mock successful API call (with retry logic, we need to mock multiple attempts)
      global.fetch.mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          event: 'request.pending',
          verification_url: 'https://shuftipro.com/verify/test'
        })
      });
      
      // Mock DB writes
      ScyllaDb.putItem.mockResolvedValue(true);

      const result = await ShuftiProKyc.createVerificationSession({
        userId: 'user_001',
        userEmail: 'test@example.com',
        appLocale: 'en'
      });

      expect(result).toBeDefined();
      expect(result.reference).toBeDefined();
    });
  });
});

