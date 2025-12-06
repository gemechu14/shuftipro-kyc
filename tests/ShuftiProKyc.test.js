/**
 * Jest test suite for ShuftiProKyc
 * Run with: npm test
 */

const crypto = require('crypto');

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

// Mock global fetch
global.fetch = jest.fn();

describe('ShuftiProKyc', () => {
  // Reset mocks before each test
  beforeEach(() => {
    jest.clearAllMocks();
    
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

    test('should validate supported locale', async () => {
      SafeUtils.sanitizeValidate = jest.fn((args) => ({
        userId: 'user_001',
        userEmail: 'test@example.com',
        appLocale: 'invalid_locale',
        userCountry: '',
        verificationMode: 'image_only'
      }));

      await expect(
        ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'invalid_locale'
        })
      ).rejects.toThrow('Unsupported locale');
    });

    test('should validate supported country if provided', async () => {
      SafeUtils.sanitizeValidate = jest.fn((args) => ({
        userId: 'user_001',
        userEmail: 'test@example.com',
        appLocale: 'en',
        userCountry: 'XX',
        verificationMode: 'image_only'
      }));

      await expect(
        ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: 'XX'
        })
      ).rejects.toThrow('Unsupported country');
    });

    test('should handle API errors gracefully', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        text: async () => JSON.stringify({ error: 'Invalid request' })
      });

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
      global.fetch.mockRejectedValueOnce(new Error('Network error'));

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
        reference: 'ref-123'
      });

      const result = await ShuftiProKyc.handleWebhook({
        rawBodyString: payload,
        signatureHeader: signature
      });

      expect(result.ok).toBe(true);
      expect(result.event).toBe('verification.accepted');
      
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
      
      ScyllaDb.getItem.mockResolvedValueOnce(false);

      const result = await ShuftiProKyc.handleWebhook({
        rawBodyString: payload,
        signatureHeader: signature
      });

      expect(result.ok).toBe(false);
      expect(result.error).toBe('Reference not found');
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
      // Mock only 1 recent request
      ScyllaDb.query.mockResolvedValueOnce([
        {
          type: 'verification_request',
          created_at: new Date().toISOString()
        }
      ]);
      
      global.fetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({
          event: 'request.pending',
          verification_url: 'https://shuftipro.com/verify/test'
        })
      });

      await expect(
        ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en'
        })
      ).resolves.toBeDefined();
    });
  });
});

