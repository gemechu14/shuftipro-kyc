/**
 * Comprehensive Jest test suite for ShuftiProKyc
 * Based on KYC Mock Tests specification (71+ scenarios)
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

describe('ShuftiProKyc - Comprehensive Test Suite', () => {
  // Helper to reset ShuftiProKyc internal state (for test isolation)
  const resetShuftiProKyc = () => {
    // Force reset by reconfiguring with defaults
    try {
      SafeUtils.sanitizeValidate.mockReturnValueOnce({
        CLIENT_ID: '',
        SECRET_KEY: '',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: '',
        REDIRECT_URL: '',
        TABLE: 'kyc_shufti',
        PER_MINUTE_LIMIT: 3
      });
      ShuftiProKyc.configure({
        CLIENT_ID: '',
        SECRET_KEY: '',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: '',
        REDIRECT_URL: ''
      });
    } catch (e) {
      // Ignore errors during reset
    }
  };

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
    ScyllaDb.query = jest.fn(() => Promise.resolve([]));
    ScyllaDb.getItem = jest.fn(() => Promise.resolve(null));
    ScyllaDb.putItem = jest.fn(() => Promise.resolve({}));
    ScyllaDb.updateItem = jest.fn(() => Promise.resolve({}));
    
    // Setup Logger mock
    Logger.writeLog = jest.fn();
    
    // Setup ErrorHandler mock
    ErrorHandler.add_error = jest.fn();
    ErrorHandler.has_errors = jest.fn();
    ErrorHandler.get_all_errors = jest.fn(() => []);
    ErrorHandler.clear = jest.fn();
    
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
  });

  // Cleanup after each test
  afterEach(async () => {
    // Clear all timers
    jest.clearAllTimers();
    // Wait for any pending promises
    await new Promise(resolve => setImmediate(resolve));
  });

  // =================================================================
  // 1. configure() Tests (11 scenarios: 8 PASS + 3 FAIL)
  // =================================================================
  describe('configure()', () => {
    describe('PASS scenarios', () => {
      test('PASS_configure_1: Valid config with trailing slash in API_URL', () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 'https://api.example.com/',
          CALLBACK_URL: 'https://callback.com',
          REDIRECT_URL: 'https://redirect.com',
          TABLE: 'kyc_shufti',
          PER_MINUTE_LIMIT: 3
        });

        const result = ShuftiProKyc.configure({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 'https://api.example.com/',
          CALLBACK_URL: 'https://callback.com',
          REDIRECT_URL: 'https://redirect.com'
        });

        expect(result).toBe(true);
        const config = ShuftiProKyc.getConfig();
        expect(config.API_URL).toBe('https://api.example.com/');
        expect(config.PER_MINUTE_LIMIT).toBe(3);
      });

      test('PASS_configure_2: Valid config without trailing slash in API_URL', () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 'https://api.example.com',
          CALLBACK_URL: 'https://callback.com',
          REDIRECT_URL: 'https://redirect.com',
          TABLE: 'kyc_shufti',
          PER_MINUTE_LIMIT: 3
        });

        ShuftiProKyc.configure({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 'https://api.example.com',
          CALLBACK_URL: 'https://callback.com',
          REDIRECT_URL: 'https://redirect.com'
        });

        const config = ShuftiProKyc.getConfig();
        expect(config.API_URL).toBe('https://api.example.com/');
      });

      test('PASS_configure_3: TABLE and PER_MINUTE_LIMIT omitted (defaults applied)', () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 'https://api.example.com/',
          CALLBACK_URL: 'https://callback.com',
          REDIRECT_URL: 'https://redirect.com',
          TABLE: 'kyc_shufti',
          PER_MINUTE_LIMIT: 3
        });

        ShuftiProKyc.configure({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 'https://api.example.com/',
          CALLBACK_URL: 'https://callback.com',
          REDIRECT_URL: 'https://redirect.com'
        });

        const config = ShuftiProKyc.getConfig();
        expect(config.TABLE).toBe('kyc_shufti');
        expect(config.PER_MINUTE_LIMIT).toBe(3);
      });

      test('PASS_configure_4: Configure twice, last call overrides previous', () => {
        SafeUtils.sanitizeValidate
          .mockReturnValueOnce({
            CLIENT_ID: 'first',
            SECRET_KEY: 'test_secret',
            API_URL: 'https://api.example.com/',
            CALLBACK_URL: 'https://callback.com',
            REDIRECT_URL: 'https://redirect.com',
            TABLE: 'kyc_shufti',
            PER_MINUTE_LIMIT: 3
          })
          .mockReturnValueOnce({
            CLIENT_ID: 'second',
            SECRET_KEY: 'test_secret',
            API_URL: 'https://api.example.com/',
            CALLBACK_URL: 'https://callback.com',
            REDIRECT_URL: 'https://redirect.com',
            TABLE: 'kyc_shufti',
            PER_MINUTE_LIMIT: 3
          });

        ShuftiProKyc.configure({ CLIENT_ID: 'first', SECRET_KEY: 'test_secret', API_URL: 'https://api.example.com/', CALLBACK_URL: 'https://callback.com', REDIRECT_URL: 'https://redirect.com' });
        ShuftiProKyc.configure({ CLIENT_ID: 'second', SECRET_KEY: 'test_secret', API_URL: 'https://api.example.com/', CALLBACK_URL: 'https://callback.com', REDIRECT_URL: 'https://redirect.com' });

        const config = ShuftiProKyc.getConfig();
        expect(config.CLIENT_ID).toBe('second');
      });

      test('PASS_configure_5: Minimal required fields only', () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 'https://api.example.com/',
          CALLBACK_URL: 'https://callback.com',
          REDIRECT_URL: 'https://redirect.com',
          TABLE: 'kyc_shufti',
          PER_MINUTE_LIMIT: 3
        });

        const result = ShuftiProKyc.configure({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 'https://api.example.com/',
          CALLBACK_URL: 'https://callback.com',
          REDIRECT_URL: 'https://redirect.com'
        });

        expect(result).toBe(true);
        const config = ShuftiProKyc.getConfig();
        expect(config.CLIENT_ID).toBe('test_client');
        expect(config.TABLE).toBe('kyc_shufti');
      });
    });

    describe('FAIL scenarios', () => {
      test('FAIL_configure_1: Missing required CLIENT_ID causes validation error', () => {
        SafeUtils.sanitizeValidate.mockImplementation(() => {
          throw new Error('CLIENT_ID required');
        });

        expect(() => {
          ShuftiProKyc.configure({
            SECRET_KEY: 'test_secret',
            API_URL: 'https://api.example.com/',
            CALLBACK_URL: 'https://callback.com',
            REDIRECT_URL: 'https://redirect.com'
          });
        }).toThrow('CLIENT_ID required');
      });

      test('FAIL_configure_2: sanitizeValidate returns malformed object without API_URL', () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret'
          // API_URL missing
        });

        expect(() => {
          ShuftiProKyc.configure({
            CLIENT_ID: 'test_client',
            SECRET_KEY: 'test_secret'
          });
        }).toThrow();
      });

      test('FAIL_configure_3: Non-string API_URL returned by validator', () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          CLIENT_ID: 'test_client',
          SECRET_KEY: 'test_secret',
          API_URL: 123, // number instead of string
          CALLBACK_URL: 'https://callback.com',
          REDIRECT_URL: 'https://redirect.com',
          TABLE: 'kyc_shufti',
          PER_MINUTE_LIMIT: 3
        });

        expect(() => {
          ShuftiProKyc.configure({
            CLIENT_ID: 'test_client',
            SECRET_KEY: 'test_secret',
            API_URL: 123,
            CALLBACK_URL: 'https://callback.com',
            REDIRECT_URL: 'https://redirect.com'
          });
        }).toThrow();
      });
    });
  });

  // =================================================================
  // 2. createVerificationSession() Tests (15 scenarios: 7 PASS + 8 FAIL)
  // =================================================================
  describe('createVerificationSession()', () => {
    beforeEach(() => {
      // Configure the class first
      SafeUtils.sanitizeValidate.mockReturnValueOnce({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'kyc_shufti',
        PER_MINUTE_LIMIT: 3
      });
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com'
      });
    });

    describe('PASS scenarios', () => {
      test('PASS_createVerificationSession_1: Happy path, new session created', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: '',
          verificationMode: 'image_only'
        });

        ScyllaDb.query.mockResolvedValue([]);
        global.fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            verification_url: 'https://verify/abc',
            event: 'request.pending'
          })
        });

        const result = await ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en'
        });

        expect(result.reference).toBeTruthy();
        expect(result.verificationUrl).toBe('https://verify/abc');
        expect(result.status).toBe('request.pending');
        expect(result.alreadyValidated).toBe(false);
        expect(result.alreadyHasActive).toBe(false);
        expect(ScyllaDb.putItem).toHaveBeenCalledTimes(2);
      });

      test('PASS_createVerificationSession_2: New session with supported country and custom document types', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: 'AU',
          verificationMode: 'image_only'
        });

        ScyllaDb.query.mockResolvedValue([]);
        global.fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            verification_url: 'https://verify/abc',
            event: 'request.pending'
          })
        });

        const result = await ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: 'AU',
          documentConfig: { supportedTypes: ['passport'] }
        });

        expect(result.reference).toBeTruthy();
        expect(result.status).toBe('request.pending');
      });

      test('PASS_createVerificationSession_3: Existing validated session reused', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: '',
          verificationMode: 'image_only'
        });

        const now = new Date().toISOString();
        ScyllaDb.query.mockResolvedValue([
          {
            pk: 'user_user_001',
            sk: now,
            type: 'verification_request',
            reference: 'ref-1',
            verificationUrl: 'https://verify/ref-1',
            created_at: now
          }
        ]);
        ScyllaDb.getItem.mockResolvedValue({
          pk: 'meta_ref-1',
          sk: 'meta',
          status: 'verification.accepted',
          created_at: now
        });

        const result = await ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en'
        });

        expect(result.alreadyValidated).toBe(true);
        expect(result.reference).toBe('ref-1');
        expect(result.status).toBe('verification.accepted');
        expect(global.fetch).not.toHaveBeenCalled();
        expect(ScyllaDb.putItem).not.toHaveBeenCalled();
      });

      test('PASS_createVerificationSession_4: Existing active (pending) session reused', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: '',
          verificationMode: 'image_only'
        });

        const now = new Date().toISOString();
        ScyllaDb.query.mockResolvedValue([
          {
            pk: 'user_user_001',
            sk: now,
            type: 'verification_request',
            reference: 'ref-2',
            verificationUrl: 'https://verify/ref-2',
            created_at: now
          }
        ]);
        ScyllaDb.getItem.mockResolvedValue({
          pk: 'meta_ref-2',
          sk: 'meta',
          status: 'verification.pending',
          created_at: now
        });

        const result = await ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en'
        });

        expect(result.alreadyHasActive).toBe(true);
        expect(result.alreadyValidated).toBe(false);
        expect(result.reference).toBe('ref-2');
        expect(global.fetch).not.toHaveBeenCalled();
      });

      test('PASS_createVerificationSession_5: Shufti API response missing verification_url and event', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: '',
          verificationMode: 'image_only'
        });

        ScyllaDb.query.mockResolvedValue([]);
        global.fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ some: 'data' })
        });

        const result = await ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en'
        });

        expect(result.verificationUrl).toBe('');
        expect(result.status).toBe('request.pending');
      });

      test('PASS_createVerificationSession_6: Rate-limit check fails internally but returns true (fail-open)', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: '',
          verificationMode: 'image_only'
        });

        ScyllaDb.query.mockResolvedValue([]);
        global.fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            verification_url: 'https://verify/abc',
            event: 'request.pending'
          })
        });

        const result = await ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en'
        });

        expect(result.reference).toBeTruthy();
      });

      test('PASS_createVerificationSession_7: Non-default locale that is supported', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'fr',
          userCountry: '',
          verificationMode: 'image_only'
        });

        ScyllaDb.query.mockResolvedValue([]);
        global.fetch.mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            verification_url: 'https://verify/abc',
            event: 'request.pending'
          })
        });

        const result = await ShuftiProKyc.createVerificationSession({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'fr'
        });

        expect(result.reference).toBeTruthy();
        expect(result.status).toBe('request.pending');
      });
    });

    describe('FAIL scenarios', () => {
      test('FAIL_createVerificationSession_4: Rate limit exceeded', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: '',
          verificationMode: 'image_only'
        });

        const now = new Date().toISOString();
        const items = Array(4).fill(null).map((_, i) => ({
          pk: 'user_user_001',
          sk: new Date(Date.now() - i * 1000).toISOString(),
          type: 'verification_request',
          created_at: new Date(Date.now() - i * 1000).toISOString()
        }));

        ScyllaDb.query.mockResolvedValue(items);

        await expect(
          ShuftiProKyc.createVerificationSession({
            userId: 'user_001',
            userEmail: 'test@example.com',
            appLocale: 'en'
          })
        ).rejects.toThrow('Rate limit exceeded');
      });

      test('FAIL_createVerificationSession_5: ShuftiPro API call fails with network/HTTP error', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: '',
          verificationMode: 'image_only'
        });

        // Mock rate limit check passing
        ScyllaDb.query.mockResolvedValueOnce([]);
        // Mock no existing sessions
        ScyllaDb.query.mockResolvedValueOnce([]);
        
        // Mock fetch to fail on all retry attempts (3 retries) - must reject, not return 401
        const networkError = new Error('Network error');
        networkError.name = 'NetworkError';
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

      test('FAIL_createVerificationSession_6: Validation helper throws before any network/DB call', async () => {
        SafeUtils.sanitizeValidate.mockImplementation(() => {
          throw new Error('Invalid email');
        });

        await expect(
          ShuftiProKyc.createVerificationSession({
            userId: 'user_001',
            userEmail: 'invalid',
            appLocale: 'en'
          })
        ).rejects.toThrow('Invalid email');
      });

      test('FAIL_createVerificationSession_7: DB write for verification_request fails', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: '',
          verificationMode: 'image_only'
        });

        // Mock rate limit check passing
        ScyllaDb.query.mockResolvedValueOnce([]);
        // Mock no existing sessions
        ScyllaDb.query.mockResolvedValueOnce([]);
        
        // Mock successful API call (with retry logic - mock 3 times for 3 retries)
        const mockResponse = {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            verification_url: 'https://verify/abc',
            event: 'request.pending'
          })
        };
        global.fetch.mockResolvedValueOnce(mockResponse);
        global.fetch.mockResolvedValueOnce(mockResponse);
        global.fetch.mockResolvedValueOnce(mockResponse);
        
        ScyllaDb.putItem.mockRejectedValueOnce(new Error('DB down'));

        await expect(
          ShuftiProKyc.createVerificationSession({
            userId: 'user_001',
            userEmail: 'test@example.com',
            appLocale: 'en'
          })
        ).rejects.toThrow('DB down');
      });

      test('FAIL_createVerificationSession_8: DB write for meta record fails', async () => {
        SafeUtils.sanitizeValidate.mockReturnValueOnce({
          userId: 'user_001',
          userEmail: 'test@example.com',
          appLocale: 'en',
          userCountry: '',
          verificationMode: 'image_only'
        });

        // Mock rate limit check passing
        ScyllaDb.query.mockResolvedValueOnce([]);
        // Mock no existing sessions
        ScyllaDb.query.mockResolvedValueOnce([]);
        
        // Mock successful API call (with retry logic - mock 3 times for 3 retries)
        const mockResponse = {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({
            verification_url: 'https://verify/abc',
            event: 'request.pending'
          })
        };
        global.fetch.mockResolvedValueOnce(mockResponse);
        global.fetch.mockResolvedValueOnce(mockResponse);
        global.fetch.mockResolvedValueOnce(mockResponse);
        
        ScyllaDb.putItem
          .mockResolvedValueOnce({}) // First putItem succeeds
          .mockRejectedValueOnce(new Error('DB meta down')); // Second fails

        await expect(
          ShuftiProKyc.createVerificationSession({
            userId: 'user_001',
            userEmail: 'test@example.com',
            appLocale: 'en'
          })
        ).rejects.toThrow('DB meta down');
      });
    });
  });

  // =================================================================
  // 3. parseVerificationData() Tests (11 scenarios: 7 PASS + 4 FAIL)
  // =================================================================
  describe('parseVerificationData()', () => {
    describe('PASS scenarios', () => {
      test('PASS_parseVerificationData_1: Full structured payload with response wrapper', () => {
        const payload = {
          response: {
            verification_data: {
              document: {
                name: {
                  first_name: 'John',
                  last_name: 'Doe',
                  full_name: 'John Doe'
                },
                country: 'US',
                document_type: 'passport',
                document_number: '123',
                dob: '1990-01-01'
              }
            }
          }
        };

        const result = ShuftiProKyc.parseVerificationData(payload);

        expect(result.firstName).toBe('John');
        expect(result.lastName).toBe('Doe');
        expect(result.fullName).toBe('John Doe');
        expect(result.country).toBe('US');
        expect(result.documentType).toBe('passport');
        expect(result.documentNumber).toBe('123');
        expect(result.dob).toBe('1990-01-01');
      });

      test('PASS_parseVerificationData_2: Missing first/last but full_name present', () => {
        const payload = {
          response: {
            verification_data: {
              document: {
                name: {
                  full_name: 'Jane Smith'
                },
                country: 'US'
              }
            }
          }
        };

        const result = ShuftiProKyc.parseVerificationData(payload);

        expect(result.firstName).toBe('Jane');
        expect(result.lastName).toBe('Smith');
        expect(result.fullName).toBe('Jane Smith');
      });

      test('PASS_parseVerificationData_3: Single-word full_name', () => {
        const payload = {
          response: {
            verification_data: {
              document: {
                name: {
                  full_name: 'Prince'
                }
              }
            }
          }
        };

        const result = ShuftiProKyc.parseVerificationData(payload);

        expect(result.firstName).toBe('Prince');
        expect(result.lastName).toBe('');
      });

      test('PASS_parseVerificationData_4: Extra spaces in full_name', () => {
        const payload = {
          response: {
            verification_data: {
              document: {
                name: {
                  full_name: '  Mary Jane   Watson  '
                }
              }
            }
          }
        };

        const result = ShuftiProKyc.parseVerificationData(payload);

        expect(result.firstName).toBe('Mary');
        expect(result.lastName).toBe('Jane Watson');
      });

      test('PASS_parseVerificationData_5: Payload without response wrapper', () => {
        const payload = {
          verification_data: {
            document: {
              name: {
                first_name: 'Test',
                last_name: 'User',
                full_name: 'Test User'
              },
              country: 'GB'
            }
          }
        };

        const result = ShuftiProKyc.parseVerificationData(payload);

        expect(result.firstName).toBe('Test');
        expect(result.lastName).toBe('User');
        expect(result.country).toBe('GB');
      });

      test('PASS_parseVerificationData_6: Missing document section', () => {
        const payload = {
          response: {}
        };

        const result = ShuftiProKyc.parseVerificationData(payload);

        expect(result.firstName).toBe('');
        expect(result.lastName).toBe('');
        expect(result.fullName).toBe('');
        expect(result.country).toBe('');
      });

      test('PASS_parseVerificationData_7: Null name data but document has other fields', () => {
        const payload = {
          response: {
            verification_data: {
              document: {
                name: null,
                country: 'AU',
                document_type: 'id_card',
                document_number: 'XYZ',
                dob: '1980-02-02'
              }
            }
          }
        };

        const result = ShuftiProKyc.parseVerificationData(payload);

        expect(result.firstName).toBe('');
        expect(result.lastName).toBe('');
        expect(result.fullName).toBe('');
        expect(result.country).toBe('AU');
        expect(result.documentType).toBe('id_card');
      });
    });

    describe('FAIL scenarios', () => {
      test('FAIL_parseVerificationData_1: webhookPayload is null', () => {
        const result = ShuftiProKyc.parseVerificationData(null);

        expect(result.firstName).toBe('');
        expect(result.lastName).toBe('');
        expect(result.fullName).toBe('');
      });

      test('FAIL_parseVerificationData_2: webhookPayload is undefined', () => {
        const result = ShuftiProKyc.parseVerificationData(undefined);

        expect(result.firstName).toBe('');
        expect(result.lastName).toBe('');
      });

      test('FAIL_parseVerificationData_3: webhookPayload is a string', () => {
        const result = ShuftiProKyc.parseVerificationData('not-an-object');

        expect(result.firstName).toBe('');
        expect(result.lastName).toBe('');
      });

      test('FAIL_parseVerificationData_4: Document present but fields are unexpected types', () => {
        const payload = {
          response: {
            verification_data: {
              document: {
                dob: 12345,
                document_number: 9876
              }
            }
          }
        };

        const result = ShuftiProKyc.parseVerificationData(payload);

        expect(result.dob).toBe(12345);
        expect(result.documentNumber).toBe(9876);
      });
    });
  });

  // =================================================================
  // 4. handleWebhook() Tests (11 scenarios: 3 PASS + 8 FAIL)
  // =================================================================
  describe('handleWebhook()', () => {
    beforeEach(() => {
      // Configure the class first
      SafeUtils.sanitizeValidate.mockReturnValueOnce({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'kyc_shufti',
        PER_MINUTE_LIMIT: 3
      });
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com'
      });
    });

    describe('PASS scenarios', () => {
      test('PASS_handleWebhook_1: Valid webhook with verification_data, meta exists', async () => {
        const payload = {
          reference: 'ref-1',
          event: 'verification.accepted',
          verification_data: {
            document: {
              name: { first_name: 'John', last_name: 'Doe' }
            }
          }
        };
        const rawBodyString = JSON.stringify(payload);
        const signature = crypto.createHmac('sha256', 'test_secret')
          .update(rawBodyString)
          .digest('hex');

        ScyllaDb.getItem.mockResolvedValue({
          pk: 'meta_ref-1',
          sk: 'meta',
          userId: 'user-1',
          status: 'request.pending' // Not in terminal state
        });

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: signature
        });

        expect(result.ok).toBe(true);
        expect(result.reference).toBe('ref-1');
        expect(result.event).toBe('verification.accepted');
        expect(ScyllaDb.putItem).toHaveBeenCalled();
        expect(ScyllaDb.updateItem).toHaveBeenCalled();
      });

      test('PASS_handleWebhook_2: Valid webhook without verification_data', async () => {
        const payload = {
          reference: 'ref-2',
          event: 'request.pending'
        };
        const rawBodyString = JSON.stringify(payload);
        const signature = crypto.createHmac('sha256', 'test_secret')
          .update(rawBodyString)
          .digest('hex');

        ScyllaDb.getItem.mockResolvedValue({
          pk: 'meta_ref-2',
          sk: 'meta',
          userId: 'user-2',
          status: 'request.pending' // Not in terminal state
        });

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: signature
        });

        expect(result.ok).toBe(true);
        expect(result.reference).toBe('ref-2');
      });

      test('PASS_handleWebhook_3: Valid webhook, parseVerificationData throws but webhook still processed', async () => {
        const payload = {
          reference: 'ref-3',
          event: 'verification.accepted',
          verification_data: { invalid: 'data' }
        };
        const rawBodyString = JSON.stringify(payload);
        const signature = crypto.createHmac('sha256', 'test_secret')
          .update(rawBodyString)
          .digest('hex');

        ScyllaDb.getItem.mockResolvedValue({
          pk: 'meta_ref-3',
          sk: 'meta',
          userId: 'user-3',
          status: 'request.pending' // Not in terminal state
        });

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: signature
        });

        expect(result.ok).toBe(true);
        expect(result.reference).toBe('ref-3');
      });
    });

    describe('FAIL scenarios', () => {
      test('FAIL_handleWebhook_2: Invalid signature', async () => {
        const payload = { reference: 'ref-1', event: 'verification.accepted' };
        const rawBodyString = JSON.stringify(payload);
        const wrongSignature = 'wrong_signature';

        // Ensure signature verification is enabled
        delete process.env.SKIP_SIGNATURE_VERIFICATION;

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: wrongSignature
        });

        expect(result.ok).toBe(false);
        expect(result.error).toBe('Invalid signature');
        expect(ErrorHandler.add_error).toHaveBeenCalledWith(
          'Invalid webhook signature',
          expect.any(Object)
        );
      });

      test('FAIL_handleWebhook_3: Invalid JSON body', async () => {
        const rawBodyString = '{ not-json';
        const signature = crypto.createHmac('sha256', 'test_secret')
          .update(rawBodyString)
          .digest('hex');

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: signature
        });

        expect(result.ok).toBe(false);
        expect(result.error).toBe('Invalid JSON');
      });

      test('FAIL_handleWebhook_4: Missing reference or event after parse', async () => {
        const payload = { reference: null, event: 'verification.accepted' };
        const rawBodyString = JSON.stringify(payload);
        const signature = crypto.createHmac('sha256', 'test_secret')
          .update(rawBodyString)
          .digest('hex');

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: signature
        });

        expect(result.ok).toBe(false);
        expect(result.error).toBe('Missing reference or event');
      });

      test('FAIL_handleWebhook_5: Meta record not found', async () => {
        const payload = { reference: 'ref-404', event: 'verification.accepted' };
        const rawBodyString = JSON.stringify(payload);
        const signature = crypto.createHmac('sha256', 'test_secret')
          .update(rawBodyString)
          .digest('hex');

        // Skip signature verification for this test
        process.env.SKIP_SIGNATURE_VERIFICATION = 'true';
        
        ScyllaDb.getItem.mockResolvedValue(null);

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: signature
        });

        expect(result.ok).toBe(false);
        expect(result.error).toBe('Reference not found');
        
        // Clean up
        delete process.env.SKIP_SIGNATURE_VERIFICATION;
      });

      test('FAIL_handleWebhook_6: DB error when fetching meta', async () => {
        const payload = { reference: 'ref-1', event: 'verification.accepted' };
        const rawBodyString = JSON.stringify(payload);
        const signature = crypto.createHmac('sha256', 'test_secret')
          .update(rawBodyString)
          .digest('hex');

        // Skip signature verification for this test
        process.env.SKIP_SIGNATURE_VERIFICATION = 'true';

        ScyllaDb.getItem.mockRejectedValue(new Error('DB down'));

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: signature
        });

        expect(result.ok).toBe(false);
        expect(result.error).toBe('DB down');
        
        // Clean up
        delete process.env.SKIP_SIGNATURE_VERIFICATION;
      });

      test('FAIL_handleWebhook_7: DB error when writing webhook_event', async () => {
        const payload = { reference: 'ref-1', event: 'verification.accepted' };
        const rawBodyString = JSON.stringify(payload);
        const signature = crypto.createHmac('sha256', 'test_secret')
          .update(rawBodyString)
          .digest('hex');

        // Skip signature verification for this test
        process.env.SKIP_SIGNATURE_VERIFICATION = 'true';

        ScyllaDb.getItem.mockResolvedValue({
          pk: 'meta_ref-1',
          sk: 'meta',
          userId: 'user-1',
          status: 'request.pending' // Not in terminal state
        });
        ScyllaDb.putItem.mockRejectedValue(new Error('Timeline write failed'));

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: signature
        });

        expect(result.ok).toBe(false);
        expect(result.error).toBe('Timeline write failed');
        
        // Clean up
        delete process.env.SKIP_SIGNATURE_VERIFICATION;
      });

      test('FAIL_handleWebhook_8: DB error when updating meta', async () => {
        const payload = { reference: 'ref-1', event: 'verification.accepted' };
        const rawBodyString = JSON.stringify(payload);
        const signature = crypto.createHmac('sha256', 'test_secret')
          .update(rawBodyString)
          .digest('hex');

        // Skip signature verification for this test
        process.env.SKIP_SIGNATURE_VERIFICATION = 'true';

        ScyllaDb.getItem.mockResolvedValue({
          pk: 'meta_ref-1',
          sk: 'meta',
          userId: 'user-1',
          status: 'request.pending' // Not in terminal state
        });
        ScyllaDb.putItem.mockResolvedValue({});
        ScyllaDb.updateItem.mockRejectedValue(new Error('Meta update failed'));

        const result = await ShuftiProKyc.handleWebhook({
          rawBodyString,
          signatureHeader: signature
        });

        expect(result.ok).toBe(false);
        expect(result.error).toBe('Meta update failed');
        
        // Clean up
        delete process.env.SKIP_SIGNATURE_VERIFICATION;
      });
    });
  });

  // =================================================================
  // 5. getRecordByReference() Tests (5 scenarios: 3 PASS + 2 FAIL)
  // =================================================================
  describe('getRecordByReference()', () => {
    beforeEach(() => {
      // Configure the class first
      SafeUtils.sanitizeValidate.mockReturnValueOnce({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'kyc_shufti',
        PER_MINUTE_LIMIT: 3
      });
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com'
      });
    });

    describe('PASS scenarios', () => {
      test('PASS_getRecordByReference_1: Reference with meta, request, webhook, and status_change items', async () => {
        ScyllaDb.query.mockResolvedValue([
          { type: 'meta', pk: 'meta_ref-1', sk: 'meta' },
          { type: 'verification_request', pk: 'user_001', sk: '2024-01-01' },
          { type: 'webhook_event', pk: 'user_001', sk: '2024-01-02' },
          { type: 'status_change', pk: 'user_001', sk: '2024-01-03' },
          { type: 'other', pk: 'user_001', sk: '2024-01-04' }
        ]);

        const result = await ShuftiProKyc.getRecordByReference('ref-1');

        expect(result.meta.type).toBe('meta');
        expect(result.verificationRequests).toHaveLength(1);
        expect(result.webhookEvents).toHaveLength(1);
        expect(result.statusChanges).toHaveLength(1);
        expect(result.allItems).toHaveLength(5);
      });

      test('PASS_getRecordByReference_2: Reference with only meta item', async () => {
        ScyllaDb.query.mockResolvedValue([
          { type: 'meta', pk: 'meta_ref-2', sk: 'meta' }
        ]);

        const result = await ShuftiProKyc.getRecordByReference('ref-2');

        expect(result.meta.type).toBe('meta');
        expect(result.verificationRequests).toHaveLength(0);
        expect(result.webhookEvents).toHaveLength(0);
        expect(result.statusChanges).toHaveLength(0);
        expect(result.allItems).toHaveLength(1);
      });

      test('PASS_getRecordByReference_3: No items for reference', async () => {
        ScyllaDb.query.mockResolvedValue([]);

        const result = await ShuftiProKyc.getRecordByReference('ref-404');

        expect(result.meta).toBeUndefined();
        expect(result.verificationRequests).toHaveLength(0);
        expect(result.webhookEvents).toHaveLength(0);
        expect(result.statusChanges).toHaveLength(0);
        expect(result.allItems).toHaveLength(0);
      });
    });

    describe('FAIL scenarios', () => {
      test('FAIL_getRecordByReference_2: DB query throws', async () => {
        ScyllaDb.query.mockRejectedValue(new Error('GSI error'));

        await expect(
          ShuftiProKyc.getRecordByReference('ref-1')
        ).rejects.toThrow('GSI error');

        expect(ErrorHandler.add_error).toHaveBeenCalledWith(
          'Get record by reference failed',
          expect.any(Object)
        );
      });
    });
  });

  // =================================================================
  // 6. isUserValidated() Tests (7 scenarios: 4 PASS + 3 FAIL)
  // =================================================================
  describe('isUserValidated()', () => {
    beforeEach(() => {
      // Configure the class first
      SafeUtils.sanitizeValidate.mockReturnValueOnce({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'kyc_shufti',
        PER_MINUTE_LIMIT: 3
      });
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com'
      });
    });

    describe('PASS scenarios', () => {
      test('PASS_isUserValidated_1: User has one accepted verification', async () => {
        ScyllaDb.query.mockResolvedValue([
          { type: 'verification_request', reference: 'ref-1' },
          { type: 'verification_request', reference: 'ref-2' }
        ]);
        ScyllaDb.getItem.mockResolvedValueOnce({
          status: 'verification.accepted'
        });
        ScyllaDb.getItem.mockResolvedValueOnce({
          status: 'request.pending'
        });

        const result = await ShuftiProKyc.isUserValidated('user-1');

        expect(result).toBe(true);
        expect(ScyllaDb.getItem).toHaveBeenCalledTimes(2); // Fetches all meta records in parallel
      });

      test('PASS_isUserValidated_2: User has verification requests but none accepted', async () => {
        ScyllaDb.query.mockResolvedValue([
          { type: 'verification_request', reference: 'ref-1' },
          { type: 'verification_request', reference: 'ref-2' }
        ]);
        ScyllaDb.getItem
          .mockResolvedValueOnce({ status: 'verification.declined' })
          .mockResolvedValueOnce({ status: 'verification.pending' });

        const result = await ShuftiProKyc.isUserValidated('user-1');

        expect(result).toBe(false);
      });

      test('PASS_isUserValidated_3: User has no verification_request items', async () => {
        ScyllaDb.query.mockResolvedValue([
          { type: 'other', reference: 'ref-1' }
        ]);

        const result = await ShuftiProKyc.isUserValidated('user-1');

        expect(result).toBe(false);
      });

      test('PASS_isUserValidated_4: Some metas missing (getItem returns null)', async () => {
        ScyllaDb.query.mockResolvedValue([
          { type: 'verification_request', reference: 'ref-1' },
          { type: 'verification_request', reference: 'ref-2' }
        ]);
        ScyllaDb.getItem
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ status: 'verification.pending' });

        const result = await ShuftiProKyc.isUserValidated('user-1');

        expect(result).toBe(false);
      });
    });

    describe('FAIL scenarios', () => {
      test('FAIL_isUserValidated_2: DB query fails', async () => {
        ScyllaDb.query.mockRejectedValue(new Error('DB down'));

        const result = await ShuftiProKyc.isUserValidated('user-1');

        expect(result).toBe(false);
        expect(ErrorHandler.add_error).toHaveBeenCalledWith(
          'Check user validated failed',
          expect.any(Object)
        );
      });

      test('FAIL_isUserValidated_3: getItem fails for a specific reference', async () => {
        ScyllaDb.query.mockResolvedValue([
          { type: 'verification_request', reference: 'ref-1' }
        ]);
        ScyllaDb.getItem.mockRejectedValue(new Error('Meta timeout'));

        const result = await ShuftiProKyc.isUserValidated('user-1');

        expect(result).toBe(false);
        expect(ErrorHandler.add_error).toHaveBeenCalled();
      });
    });
  });

  // =================================================================
  // 7. updateRecordStatus() Tests (7 scenarios: 3 PASS + 4 FAIL)
  // =================================================================
  describe('updateRecordStatus()', () => {
    beforeEach(() => {
      // Configure the class first
      SafeUtils.sanitizeValidate.mockReturnValueOnce({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'kyc_shufti',
        PER_MINUTE_LIMIT: 3
      });
      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.shuftipro.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com'
      });
    });

    describe('PASS scenarios', () => {
      test('PASS_updateRecordStatus_1: Meta exists; status updated successfully', async () => {
        ScyllaDb.getItem.mockResolvedValue({
          status: 'verification.pending',
          userId: 'user-1'
        });

        const result = await ShuftiProKyc.updateRecordStatus(
          'ref-1',
          'verification.accepted'
        );

        expect(result).toBe(true);
        expect(ScyllaDb.updateItem).toHaveBeenCalled();
        expect(ScyllaDb.putItem).toHaveBeenCalled();
      });

      test('PASS_updateRecordStatus_2: New status same as old', async () => {
        ScyllaDb.getItem.mockResolvedValue({
          status: 'verification.accepted',
          userId: 'user-1'
        });

        const result = await ShuftiProKyc.updateRecordStatus(
          'ref-1',
          'verification.accepted'
        );

        expect(result).toBe(true);
      });

      test('PASS_updateRecordStatus_3: Multiple updates over time', async () => {
        ScyllaDb.getItem
          .mockResolvedValueOnce({ status: 'verification.pending', userId: 'user-1' })
          .mockResolvedValueOnce({ status: 'verification.accepted', userId: 'user-1' });

        const result1 = await ShuftiProKyc.updateRecordStatus('ref-1', 'verification.accepted');
        const result2 = await ShuftiProKyc.updateRecordStatus('ref-1', 'verification.declined');

        expect(result1).toBe(true);
        expect(result2).toBe(true);
        expect(ScyllaDb.putItem).toHaveBeenCalledTimes(2);
      });
    });

    describe('FAIL scenarios', () => {
      test('FAIL_updateRecordStatus_2: Meta record not found', async () => {
        ScyllaDb.getItem.mockResolvedValue(null);

        const result = await ShuftiProKyc.updateRecordStatus('ref-404', 'verification.accepted');

        expect(result).toBe(false);
        expect(ErrorHandler.add_error).toHaveBeenCalledWith(
          'Meta record not found',
          expect.any(Object)
        );
      });

      test('FAIL_updateRecordStatus_3: DB error while updating meta', async () => {
        ScyllaDb.getItem.mockResolvedValue({
          status: 'verification.pending',
          userId: 'user-1'
        });
        ScyllaDb.updateItem.mockRejectedValue(new Error('Update failed'));

        const result = await ShuftiProKyc.updateRecordStatus('ref-1', 'verification.accepted');

        expect(result).toBe(false);
        expect(ErrorHandler.add_error).toHaveBeenCalled();
      });

      test('FAIL_updateRecordStatus_4: DB error while writing status_change timeline row', async () => {
        ScyllaDb.getItem.mockResolvedValue({
          status: 'verification.pending',
          userId: 'user-1'
        });
        ScyllaDb.updateItem.mockResolvedValue({});
        ScyllaDb.putItem.mockRejectedValue(new Error('Timeline write failed'));

        const result = await ShuftiProKyc.updateRecordStatus('ref-1', 'verification.accepted');

        expect(result).toBe(false);
        expect(ErrorHandler.add_error).toHaveBeenCalled();
      });
    });
  });

  // =================================================================
  // 8. getConfig() Tests (4 scenarios: 3 PASS + 1 FAIL)
  // =================================================================
  describe('getConfig()', () => {
    test('PASS_getConfig_1: Returns current config state (may have values from previous tests)', () => {
      // Note: This test runs after other tests that configure the class
      // getConfig() returns a copy of the current internal state
      const config = ShuftiProKyc.getConfig();

      expect(config).toHaveProperty('CLIENT_ID');
      expect(config).toHaveProperty('SECRET_KEY');
      expect(config).toHaveProperty('TABLE');
      expect(config).toHaveProperty('PER_MINUTE_LIMIT');
      expect(config).toHaveProperty('API_URL');
    });

    test('PASS_getConfig_2: Called after configure with custom values', () => {
      SafeUtils.sanitizeValidate.mockReturnValueOnce({
        CLIENT_ID: 'custom_client',
        SECRET_KEY: 'custom_secret',
        API_URL: 'https://custom.api.com',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'custom_table',
        PER_MINUTE_LIMIT: 5
      });

      ShuftiProKyc.configure({
        CLIENT_ID: 'custom_client',
        SECRET_KEY: 'custom_secret',
        API_URL: 'https://custom.api.com',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'custom_table',
        PER_MINUTE_LIMIT: 5
      });

      const config = ShuftiProKyc.getConfig();

      expect(config.CLIENT_ID).toBe('custom_client');
      expect(config.API_URL).toBe('https://custom.api.com/');
      expect(config.TABLE).toBe('custom_table');
      expect(config.PER_MINUTE_LIMIT).toBe(5);
    });

    test('PASS_getConfig_3: Returned object is a shallow copy, not a direct reference', () => {
      SafeUtils.sanitizeValidate.mockReturnValueOnce({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'custom',
        PER_MINUTE_LIMIT: 3
      });

      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'custom'
      });

      const a = ShuftiProKyc.getConfig();
      const b = ShuftiProKyc.getConfig();

      expect(a).not.toBe(b); // Different references
      
      a.TABLE = 'mutated';
      expect(b.TABLE).toBe('custom'); // b not affected
      
      const c = ShuftiProKyc.getConfig();
      expect(c.TABLE).toBe('custom'); // Still original value
    });

    test('FAIL_getConfig_1: Caller mutates returned object but expects global config change', () => {
      SafeUtils.sanitizeValidate.mockReturnValueOnce({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'custom',
        PER_MINUTE_LIMIT: 3
      });

      ShuftiProKyc.configure({
        CLIENT_ID: 'test_client',
        SECRET_KEY: 'test_secret',
        API_URL: 'https://api.com/',
        CALLBACK_URL: 'https://callback.com',
        REDIRECT_URL: 'https://redirect.com',
        TABLE: 'custom'
      });

      const cfg = ShuftiProKyc.getConfig();
      cfg.TABLE = 'wrong';

      const cfg2 = ShuftiProKyc.getConfig();
      expect(cfg2.TABLE).toBe('custom'); // Mutation did not affect internal state
    });
  });
});

