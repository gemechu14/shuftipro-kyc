const crypto = require('crypto');
const ScyllaDb = require('./utils/ScyllaDb');
const SafeUtils = require('./utils/SafeUtils');
const ErrorHandler = require('./utils/ErrorHandler');
const Logger = require('./utils/Logger');
const { 
  WEBHOOK_EVENTS, 
  STATUS_TYPES, 
  TERMINAL_STATUSES, 
  ACTIVE_STATUSES,
  INACTIVE_STATUSES,
  RECORD_TYPES,
  API_CONFIG,
  isValidWebhookEvent,
  isTerminalStatus,
  isActiveStatus
} = require('./configs/constants');

// Fetch polyfill for Node.js < 18
let fetch;
if (typeof global.fetch === 'function') {
  fetch = global.fetch;
} else {
  try {
    fetch = require('node-fetch');
  } catch (e) {
    console.error('[ShuftiProKyc] FATAL: fetch is not available. Please upgrade to Node.js 18+ or install node-fetch');
    throw new Error('fetch is required but not available');
  }
}

/**
 * ShuftiProKyc - Complete KYC verification integration with ShuftiPro
 * Handles session creation, webhook processing, and status management
 */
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

  /**
   * Reference: ShuftiPro supports 240+ countries
   * Documentation: https://developers.shuftipro.com/docs/coverage/countries/
   * Note: All available countries are supported. Validation is handled by ShuftiPro API.
   * This list is kept for reference only.
   */
  static SUPPORTED_COUNTRIES = 'all'; // Supports all 240+ countries - see ShuftiPro docs
  
  /**
   * Reference: ShuftiPro supports 102 languages for end-user verification flow
   * Documentation: https://developers.shuftipro.com/docs/coverage/languages/
   * Note: All available languages are supported. Validation is handled by ShuftiPro API.
   * This list is kept for reference only.
   */
  static SUPPORTED_LANGUAGES = 'all'; // Supports 102 languages - see ShuftiPro docs

  /**
   * Configure ShuftiProKyc with required credentials and settings
   */
  static configure(config = {}) {
    const validated = SafeUtils.sanitizeValidate({
      CLIENT_ID: { value: config.CLIENT_ID, type: 'string', required: true },
      SECRET_KEY: { value: config.SECRET_KEY, type: 'string', required: true },
      API_URL: { value: config.API_URL, type: 'string', required: true },
      CALLBACK_URL: { value: config.CALLBACK_URL, type: 'string', required: true },
      REDIRECT_URL: { value: config.REDIRECT_URL, type: 'string', required: true },
      TABLE: { value: config.TABLE, type: 'string', default: 'kyc_shufti' },
      PER_MINUTE_LIMIT: { value: config.PER_MINUTE_LIMIT, type: 'integer', default: 3 },
    });

    // Validate URL formats and enforce HTTPS
    const isNonProduction = process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test';
    
    // Validate API_URL
    try {
      const apiUrl = new URL(validated.API_URL);
      if (apiUrl.protocol !== 'https:' && !isNonProduction) {
        throw new Error('API_URL must use HTTPS in production');
      }
    } catch (error) {
      if (error.message.includes('Invalid URL') || error.message.includes('HTTPS in production')) {
        throw error;
      }
      // If URL parsing fails for other reasons, wrap it
      throw new Error(`Invalid API_URL format: ${error.message}`);
    }

    // Validate CALLBACK_URL
    if (validated.CALLBACK_URL) {
      try {
        const callbackUrl = new URL(validated.CALLBACK_URL);
        if (callbackUrl.protocol !== 'https:' && !isNonProduction) {
          throw new Error('CALLBACK_URL must use HTTPS in production');
        }
      } catch (error) {
        if (error.message.includes('Invalid URL') || error.message.includes('HTTPS in production')) {
          throw error;
        }
        // If URL parsing fails for other reasons, wrap it
        throw new Error(`Invalid CALLBACK_URL format: ${error.message}`);
      }
    }

    // Validate REDIRECT_URL
    if (validated.REDIRECT_URL) {
      try {
        const redirectUrl = new URL(validated.REDIRECT_URL);
        if (redirectUrl.protocol !== 'https:' && !isNonProduction) {
          throw new Error('REDIRECT_URL must use HTTPS in production');
        }
      } catch (error) {
        if (error.message.includes('Invalid URL') || error.message.includes('HTTPS in production')) {
          throw error;
        }
        // If URL parsing fails for other reasons, wrap it
        throw new Error(`Invalid REDIRECT_URL format: ${error.message}`);
      }
    }

    // Normalize API_URL - ensure trailing slash
    if (!validated.API_URL.endsWith('/')) {
      validated.API_URL += '/';
    }

    ShuftiProKyc.#config = validated;
    ShuftiProKyc.#isConfigured = true;

    // Log configuration with redacted credentials
    console.log('[ShuftiProKyc] Configured successfully', {
      CLIENT_ID: validated.CLIENT_ID.substring(0, 10) + '...',
      API_URL: validated.API_URL,
      TABLE: validated.TABLE,
      PER_MINUTE_LIMIT: validated.PER_MINUTE_LIMIT
    });

    return true;
  }

  /**
   * Check if the class is configured
   */
  static #ensureConfigured() {
    if (!ShuftiProKyc.#isConfigured) {
      throw new Error('ShuftiProKyc not configured. Call configure() first.');
    }
  }

  
  /**
   * Generate unique reference ID
   */
  static #generateReference() {
    return `ref-${Date.now()}-${crypto.randomBytes(8).toString('hex')}`;
  }

  /**
   * Safe JSON.stringify with error handling
   * @private
   */
  static #safeStringify(value, fallback = '[Stringify Error]') {
    try {
      if (typeof value === 'string') {
        return value; // Already a string
      }
      return JSON.stringify(value);
    } catch (error) {
      console.warn('[ShuftiProKyc] JSON.stringify failed:', error.message);
      return fallback;
    }
  }

  /**
   * Check rate limit for user
   */
  static async #checkRateLimit(userId) {
    ShuftiProKyc.#ensureConfigured();

    const now = Date.now();
    const oneMinuteAgo = new Date(now - 60 * 1000).toISOString();
    const nowISO = new Date(now).toISOString();
    const table = ShuftiProKyc.#config.TABLE;

    try {
      // Query recent verification requests for this user
      const items = await ScyllaDb.query(
        table,
        'pk = :pk AND sk > :minTime',
        {
          ':pk': `user_${userId}`,
          ':minTime': oneMinuteAgo
        }
      );

      const recentRequests = items.filter(item => item.type === 'verification_request');

      if (recentRequests.length >= ShuftiProKyc.#config.PER_MINUTE_LIMIT) {
        // Write rate limit row (reuse nowISO from above)
        await ScyllaDb.putItem(table, {
          pk: `user_${userId}`,
          sk: now,
          type: 'rate_limit',
          created_at: nowISO,
          ppk: 'rate_limit',
          count: recentRequests.length,
          limit: ShuftiProKyc.#config.PER_MINUTE_LIMIT
        });

        // Log rate limit
        // Try to get userEmail from recent requests
        let userEmail = null;
        try {
          if (recentRequests.length > 0 && recentRequests[0].userEmail) {
            userEmail = recentRequests[0].userEmail;
          }
        } catch (e) {
          // Ignore if lookup fails
        }

        Logger.writeLog({
          flag: 'kyc_rate_limit',
          action: 'Rate limit exceeded',
          message: `User ${userId} exceeded rate limit of ${ShuftiProKyc.#config.PER_MINUTE_LIMIT} requests per minute`,
          critical: true,
          data: { 
            userId, 
            userEmail,
            time: nowISO 
          }
        });

        return false;
      }

      return true;
    } catch (error) {
      ErrorHandler.add_error('Rate limit check failed', { userId, error: error.message });
      console.error('[ShuftiProKyc] Rate limit check error:', error);
      
      // SECURITY: Fail closed - deny request if rate limit check fails
      // Try to get userEmail from recent requests if available
      let userEmail = null;
      try {
        const items = await ScyllaDb.query(
          table,
          'pk = :pk',
          { ':pk': `user_${userId}` }
        );
        const recentRequest = items.find(item => item.type === 'verification_request');
        if (recentRequest && recentRequest.userEmail) {
          userEmail = recentRequest.userEmail;
        }
      } catch (e) {
        // Ignore if lookup fails
      }

      Logger.writeLog({
        flag: 'kyc_rate_limit_error',
        action: 'Rate limit check failed',
        message: `Rate limit check failed for user ${userId} - denying request for security`,
        critical: true,
        data: { 
          userId, 
          userEmail,
          error: error.message, 
          time: new Date().toISOString() 
        }
      });
      
      return false; // Fail closed for security
    }
  }

  /**
   * Check existing sessions for user
   */
  static async #checkExistingSessions(userId) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;

    try {
      // Query all verification requests for this user
      const items = await ScyllaDb.query(
        table,
        'pk = :pk',
        { ':pk': `user_${userId}` }
      );

      const verificationRequests = items
        .filter(item => item.type === 'verification_request')
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

      // Fetch all meta records in parallel (optimization)
      const metaPromises = verificationRequests.map(request =>
        ScyllaDb.getItem(table, {
          pk: `meta_${request.reference}`,
          sk: 'meta'
        }).then(meta => ({ request, meta }))
      );

      const metaResults = await Promise.all(metaPromises);

      // Process results in order (maintain priority: validated > active > inactive)
      for (const { request, meta } of metaResults) {
        if (meta) {
          // Check if already validated
          if (meta.status === STATUS_TYPES.VERIFICATION_ACCEPTED) {
            return {
              alreadyValidated: true,
              reference: request.reference,
              status: meta.status,
              verificationUrl: request.verificationUrl || ''
            };
          }

          // Skip sessions with terminal statuses (timeout/declined/cancelled)
          if (INACTIVE_STATUSES.includes(meta.status)) {
            continue; // Skip this session, allow new one to be created
          }

          // Check if active (pending/under_review, not timed out)
          const thirtyMinutesAgo = new Date(Date.now() - API_CONFIG.SESSION_TIMEOUT_MINUTES * 60 * 1000);
          const createdAt = new Date(meta.created_at);

          if (ACTIVE_STATUSES.includes(meta.status) && createdAt > thirtyMinutesAgo) {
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
    } catch (error) {
      ErrorHandler.add_error('Check existing sessions failed', { userId, error: error.message });
      console.error('[ShuftiProKyc] Check existing sessions error:', error);
      return null;
    }
  }

  /**
   * Call ShuftiPro API to create verification session
   * Implements timeout and retry logic with exponential backoff
   */
  static async #callShuftiApi(payload) {
    ShuftiProKyc.#ensureConfigured();

    const url = `${ShuftiProKyc.#config.API_URL}`;
    const auth = Buffer.from(
      `${ShuftiProKyc.#config.CLIENT_ID}:${ShuftiProKyc.#config.SECRET_KEY}`
    ).toString('base64');

    let lastError;
    
    // Retry loop with exponential backoff
    for (let attempt = 1; attempt <= API_CONFIG.MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), API_CONFIG.DEFAULT_TIMEOUT_MS);

      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Basic ${auth}`
          },
          body: ShuftiProKyc.#safeStringify(payload),
          signal: controller.signal
        });

        clearTimeout(timeoutId);

        const responseText = await response.text();

        if (!response.ok) {
          throw new Error(
            `ShuftiPro API error: HTTP ${response.status} - ${responseText}`
          );
        }

        let data;
        try {
          data = JSON.parse(responseText);
        } catch (parseError) {
          throw new Error(`Invalid JSON response from ShuftiPro: ${responseText}`);
        }

        // Success! Return data
        if (attempt > 1) {
          console.log(`[ShuftiProKyc] API call succeeded on attempt ${attempt}`);
        }
        return data;

      } catch (error) {
        clearTimeout(timeoutId);
        lastError = error;

        // Check if it's a timeout
        const isTimeout = error.name === 'AbortError';
        const errorType = isTimeout ? 'timeout' : 'error';

        console.error(`[ShuftiProKyc] API call ${errorType} on attempt ${attempt}/${API_CONFIG.MAX_RETRIES}:`, error.message);

        // Don't retry on final attempt
        if (attempt >= API_CONFIG.MAX_RETRIES) {
          break;
        }

        // Exponential backoff delay: 100ms, 200ms, 400ms
        const delay = API_CONFIG.INITIAL_RETRY_DELAY_MS * Math.pow(2, attempt - 1);
        console.log(`[ShuftiProKyc] Retrying in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

    // All retries failed
    ErrorHandler.add_error('ShuftiPro API call failed', { error: lastError.message });
    
    // Note: userId/userEmail not available in #callShuftiApi context
    // This is a low-level API call method that doesn't have user context
    Logger.writeLog({
      flag: 'kyc_api_error',
      action: 'API call failed',
      message: lastError.message,
      critical: true,
      data: { 
        attempts: API_CONFIG.MAX_RETRIES, 
        time: new Date().toISOString() 
      }
    });
    throw lastError;
  }

  /**
   * Create or reuse a KYC verification session
   * Wrapped with timeout protection (45s total)
   */
  static async createVerificationSession({
    userId,
    userEmail,
    appLocale = 'en',
    userCountry = '',
    verificationMode = 'image_only',
    documentConfig = {},
    testing = false
  }) {
    // Wrap entire method in timeout
    let timeoutId;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(new Error(`Session creation timeout after ${API_CONFIG.SESSION_CREATION_TIMEOUT_MS}ms`));
      }, API_CONFIG.SESSION_CREATION_TIMEOUT_MS);
    });
    
    const mainPromise = ShuftiProKyc.#createVerificationSessionInternal({
      userId,
      userEmail,
      appLocale,
      userCountry,
      verificationMode,
      documentConfig,
      testing
    });
    
    // Clear timeout when either promise resolves/rejects
    const cleanup = () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
    
    return Promise.race([
      mainPromise.finally(cleanup),
      timeoutPromise.finally(cleanup)
    ]);
  }

  /**
   * Internal method for creating verification session (without timeout wrapper)
   * @private
   */
  static async #createVerificationSessionInternal({
    userId,
    userEmail,
    appLocale = 'en',
    userCountry = '',
    verificationMode = 'image_only',
    documentConfig = {},
    testing = false
  }) {
    ShuftiProKyc.#ensureConfigured();

    // Validate inputs
    let validated;
    try {
      validated = SafeUtils.sanitizeValidate({
        userId: { value: userId, type: 'string', required: true },
        userEmail: { value: userEmail, type: 'email', required: true },
        appLocale: { value: appLocale, type: 'string', default: 'en' },
        userCountry: { value: userCountry, type: 'string', default: '' },
        verificationMode: { value: verificationMode, type: 'string', default: 'image_only' }
      });
    } catch (error) {
      Logger.writeLog({
        flag: 'kyc_validation_error',
        action: 'Input validation failed',
        message: `Invalid input parameters: ${error.message}`,
        data: { 
          userId, 
          userEmail, 
          appLocale, 
          userCountry, 
          verificationMode,
          error: error.message,
          time: new Date().toISOString()
        }
      });
      throw error;
    }

    // Note: Locale and country validation is handled by ShuftiPro API
    // ShuftiPro supports 240+ countries and 102 languages
    // See: https://developers.shuftipro.com/docs/coverage/countries/
    // See: https://developers.shuftipro.com/docs/coverage/languages/

    // Check rate limit
    const rateLimitOk = await ShuftiProKyc.#checkRateLimit(validated.userId);
    if (!rateLimitOk) {
      throw new Error('Rate limit exceeded. Please try again later.');
    }

    // Check existing sessions
    const existing = await ShuftiProKyc.#checkExistingSessions(validated.userId);
    if (existing) {
      Logger.writeLog({
        flag: 'kyc_session_reused',
        action: existing.alreadyValidated ? 'Reused validated session' : 'Reused active session',
        message: `User ${validated.userId} reused existing KYC session`,
        data: { 
          userId: validated.userId, 
          userEmail: validated.userEmail,
          time: new Date().toISOString() 
        }
      });

      return {
        reference: existing.reference,
        verificationUrl: existing.verificationUrl,
        alreadyValidated: existing.alreadyValidated || false,
        alreadyHasActive: existing.alreadyHasActive || false,
        status: existing.status
      };
    }

    // Validate documentConfig
    if (documentConfig && typeof documentConfig !== 'object') {
      Logger.writeLog({
        flag: 'kyc_validation_error',
        action: 'Validation failed',
        message: 'documentConfig must be an object',
        data: { 
          userId: validated.userId, 
          userEmail: validated.userEmail,
          documentConfigType: typeof documentConfig, 
          time: new Date().toISOString() 
        }
      });
      throw new Error('documentConfig must be an object');
    }
    
    // Validate supportedTypes if provided
    if (documentConfig?.supportedTypes) {
      if (!Array.isArray(documentConfig.supportedTypes)) {
        Logger.writeLog({
          flag: 'kyc_validation_error',
          action: 'Validation failed',
          message: 'documentConfig.supportedTypes must be an array',
          data: { 
            userId: validated.userId, 
            userEmail: validated.userEmail,
            supportedTypesType: typeof documentConfig.supportedTypes, 
            time: new Date().toISOString() 
          }
        });
        throw new Error('documentConfig.supportedTypes must be an array');
      }
      // Validate each type is a string
      const invalidTypes = documentConfig.supportedTypes.filter(t => typeof t !== 'string');
      if (invalidTypes.length > 0) {
        Logger.writeLog({
          flag: 'kyc_validation_error',
          action: 'Validation failed',
          message: 'documentConfig.supportedTypes contains invalid types',
          data: { 
            userId: validated.userId, 
            userEmail: validated.userEmail,
            invalidTypes, 
            time: new Date().toISOString() 
          }
        });
        throw new Error(`documentConfig.supportedTypes contains invalid types: ${invalidTypes.join(', ')}`);
      }
    }

    // Generate new reference
    const reference = ShuftiProKyc.#generateReference();
    const now = new Date().toISOString();

    // Build ShuftiPro API payload
    const shuftiPayload = {
      reference,
      callback_url: ShuftiProKyc.#config.CALLBACK_URL,
      redirect_url: `${ShuftiProKyc.#config.REDIRECT_URL}?reference=${reference}`,
      email: validated.userEmail,
      country: validated.userCountry || undefined,
      language: validated.appLocale,
      verification_mode: validated.verificationMode,
      // Enhanced options for session management
      allow_retry: '0',           // No retries by default
      ttl: 300,                   // 5 minutes session timeout
      allow_offline: '1',         // Allow offline verification
      allow_online: '1',          // Allow online verification
      show_feedback_form: '0',    // Hide feedback form
      show_results: 1,
      show_privacy_policy: 0,
      show_consent: 0,
      // Document verification
      document: {
        supported_types: documentConfig.supportedTypes || [
          'passport',
          'id_card'
        ],
        name: '',
        dob: '',
        fetch_enhanced_data: '1',  // Get enhanced verification data
        document_number: '',
        expiry_date: '',
        issue_date: '',
        gender: '',
        backside_proof_required: '0'
      },
      // Face verification
      face: {}
    };

    // Call ShuftiPro API
    const apiResponse = await ShuftiProKyc.#callShuftiApi(shuftiPayload);

    // Extract verification URL
    const verificationUrl = apiResponse.verification_url || '';

    // Write timeline row (verification_request)
    const table = ShuftiProKyc.#config.TABLE;
    await ScyllaDb.putItem(table, {
      pk: `user_${validated.userId}`,
      sk: now,
      type: 'verification_request',
      created_at: now,
      ppk: reference,
      userId: validated.userId,
      userEmail: validated.userEmail,
      reference,
      verificationUrl,
      appLocale: validated.appLocale,
      userCountry: validated.userCountry,
      verificationMode: validated.verificationMode,
      apiResponse,
      requestPayload: ShuftiProKyc.#safeStringify(shuftiPayload),  // Full request sent to Shufti
      apiResponseRaw: ShuftiProKyc.#safeStringify(apiResponse),    // Full API response
      testing: testing || undefined  // Add testing flag if true
    });

    // Write meta row with conditional write to prevent duplicates (race condition protection)
    // Use ConditionExpression to ensure this reference doesn't already exist
    try {
      const metaRecord = {
        pk: `meta_${reference}`,
        sk: 'meta',
        type: 'meta',
        created_at: now,
        ppk: reference,
        reference,
        userId: validated.userId,
        userEmail: validated.userEmail,
        status: apiResponse.event || STATUS_TYPES.REQUEST_PENDING,
        lastEvent: apiResponse.event || STATUS_TYPES.REQUEST_PENDING,
        lastEventAt: now,
        verificationUrl,
        requestPayload: ShuftiProKyc.#safeStringify(shuftiPayload),  // Full request
        apiResponseRaw: ShuftiProKyc.#safeStringify(apiResponse),    // Full response
        testing: testing || undefined  // Add testing flag if true
      };
      
      await ScyllaDb.putItem(
        table,
        metaRecord,
        {
          ConditionExpression: 'attribute_not_exists(pk)'
        }
      );
      
      // Log meta record creation
      Logger.writeLog({
        flag: 'kyc_meta_created',
        action: 'Meta record created',
        message: `Meta record created for reference ${reference}`,
        data: {
          reference,
          time: now,
          userId: validated.userId,
          userEmail: validated.userEmail,
          status: apiResponse.event || STATUS_TYPES.REQUEST_PENDING,
          verificationUrl,
          requestPayload: ShuftiProKyc.#safeStringify(shuftiPayload),
          apiResponseRaw: ShuftiProKyc.#safeStringify(apiResponse)
        }
      });
    } catch (error) {
      // If condition fails, meta record already exists (race condition)
      // Check if it's the same reference and return existing session
      if (error.awsType === 'ConditionalCheckFailedException' || error.message?.includes('ConditionalCheckFailed')) {
        console.log(`[ShuftiProKyc] Duplicate session creation detected for reference ${reference}, returning existing session`);
        
        // Get existing meta record
        const existingMeta = await ScyllaDb.getItem(table, {
          pk: `meta_${reference}`,
          sk: 'meta'
        });
        
        if (existingMeta) {
          return {
            reference: existingMeta.reference,
            verificationUrl: existingMeta.verificationUrl || '',
            alreadyValidated: existingMeta.status === STATUS_TYPES.VERIFICATION_ACCEPTED,
            alreadyHasActive: ACTIVE_STATUSES.includes(existingMeta.status),
            status: existingMeta.status
          };
        }
      }
      // Re-throw if it's a different error
      throw error;
    }

    // Log session creation with comprehensive data
    Logger.writeLog({
      flag: 'kyc_session_created',
      action: 'New KYC session created',
      message: `KYC session created for user ${validated.userId}`,
      data: { 
        userId: validated.userId, 
        time: now,
        reference,
        userEmail: validated.userEmail,
        userCountry: validated.userCountry,
        appLocale: validated.appLocale,
        verificationMode: validated.verificationMode,
        verificationUrl,
        status: apiResponse.event || STATUS_TYPES.REQUEST_PENDING,
        requestPayload: ShuftiProKyc.#safeStringify(shuftiPayload),
        apiResponse: ShuftiProKyc.#safeStringify(apiResponse)
      }
    });

    return {
      reference,
      verificationUrl,
      alreadyValidated: false,
      alreadyHasActive: false,
      status: apiResponse.event || STATUS_TYPES.REQUEST_PENDING
    };
  }

  /**
   * Verify webhook signature
   */
  static #verifyWebhookSignature(rawBodyString, signatureHeader) {
    ShuftiProKyc.#ensureConfigured();

    const clientId = (ShuftiProKyc.#config.CLIENT_ID || '').trim();
    const secret = (ShuftiProKyc.#config.SECRET_KEY || '').trim();
    const signatureReceived = (signatureHeader || '').trim().toLowerCase();

    const authString = `${clientId}:${secret}`;
    const authStringBase64 = Buffer.from(authString).toString('base64');

    // Possible key variations
    const keys = [
      { name: 'SECRET_KEY', key: secret },
      { name: 'SECRET_KEY (base64-decoded)', key: (() => { try { return Buffer.from(secret, 'base64').toString(); } catch { return null; } })() },
      { name: 'CLIENT_ID:SECRET_KEY', key: authString },
      { name: 'Base64(CLIENT_ID:SECRET_KEY)', key: authStringBase64 },
    ].filter(k => k.key);

    // Possible body variants
    const bodyVariants = (() => {
      const variants = [
        { name: 'raw', value: rawBodyString },
        { name: 'trimmed', value: rawBodyString.trim() },
      ];
      try {
        const parsed = JSON.parse(rawBodyString);
        const stringified = ShuftiProKyc.#safeStringify(parsed);
        // Normalize by sorting keys
        try {
          const normalized = JSON.stringify(parsed, Object.keys(parsed).sort());
          variants.push({ name: 'json-normalized', value: normalized });
        } catch {
          // If normalization fails, skip it
        }
        variants.push({ name: 'json-stringified', value: stringified });
        variants.push({ name: 'json-normalized', value: normalized });
      } catch { /* ignore */ }
      return variants;
    })();

    // Build permutations of key/body/algorithm
    const methods = [];
    bodyVariants.forEach(body => {
      keys.forEach(k => {
        methods.push({
          name: `HMAC-SHA256 (${k.name}) on ${body.name}`,
          sig: crypto.createHmac('sha256', k.key).update(body.value).digest('hex').toLowerCase()
        });
        methods.push({
          name: `HMAC-SHA256 base64 (${k.name}) on ${body.name}`,
          sig: crypto.createHmac('sha256', k.key).update(body.value).digest('base64').toLowerCase()
        });
        methods.push({
          name: `HMAC-SHA1 (${k.name}) on ${body.name}`,
          sig: crypto.createHmac('sha1', k.key).update(body.value).digest('hex').toLowerCase()
        });
        methods.push({
          name: `HMAC-SHA1 base64 (${k.name}) on ${body.name}`,
          sig: crypto.createHmac('sha1', k.key).update(body.value).digest('base64').toLowerCase()
        });
      });
    });

    // ShuftiPro signature methods (from official documentation)
    bodyVariants.forEach(body => {
      // Method 1: For clients registered AFTER March 15, 2023
      // hash('sha256', response + hash('sha256', secret_key))
      const hashedSecret = crypto.createHash('sha256').update(secret).digest('hex');
      methods.push({
        name: `SHA256(body + SHA256(secret)) [NEW METHOD - Post March 2023] on ${body.name}`,
        sig: crypto.createHash('sha256').update(body.value + hashedSecret).digest('hex').toLowerCase()
      });
      
      // Method 2: For clients registered BEFORE March 15, 2023 (legacy)
      // hash('sha256', response + secret_key)
      methods.push({
        name: `SHA256(body + secret) [LEGACY METHOD - Pre March 2023] on ${body.name}`,
        sig: crypto.createHash('sha256').update(body.value + secret).digest('hex').toLowerCase()
      });
    });

    // Debug logging
    console.log('[ShuftiProKyc] Webhook signature verification:');
    console.log('  Raw body length:', rawBodyString.length);
    console.log('  Raw body (first 200 chars):', rawBodyString.substring(0, 200));
    console.log('  Received signature:', signatureReceived);
    
    let matched = false;
    methods.forEach(method => {
      // Use timing-safe comparison to prevent timing attacks
      let isMatch = false;
      try {
        const sigBuffer = Buffer.from(method.sig);
        const receivedBuffer = Buffer.from(signatureReceived);
        // Only compare if lengths match (timingSafeEqual requires equal length buffers)
        if (sigBuffer.length === receivedBuffer.length) {
          isMatch = crypto.timingSafeEqual(sigBuffer, receivedBuffer);
        }
      } catch (error) {
        // If buffers can't be created or compared, fall back to false
        isMatch = false;
      }
      
      if (isMatch) matched = true;
      console.log(`  ${isMatch ? '✅ MATCH' : '✗'} ${method.name}:`, method.sig.substring(0, 20) + '...');
    });

    if (!matched) {
      console.log('  ⚠️  No signature method matched!');
      console.log('  💡 Recommendation: Keep SKIP_SIGNATURE_VERIFICATION=true or contact ShuftiPro support');
    }

    return matched;
  }

  /**
   * Parse verification data from Shufti webhook response
   * Extracts name, country, document data (similar to PHP get_shuftipro_verification_data)
   */
  static parseVerificationData(webhookPayload) {
    const verificationData = {};

    // Extract document data with guard clauses
    const response = webhookPayload?.response || webhookPayload;
    const docData = response?.verification_data?.document || {};
    
    // Guard: Ensure nameData is an object
    const nameData = (docData?.name && typeof docData.name === 'object') ? docData.name : {};

    // Parse name (first, last, full) with safe access
    let firstName = nameData?.first_name || null;
    let lastName = nameData?.last_name || null;
    const fullName = nameData?.full_name || '';

    // If first/last missing, parse from full name (PHP logic)
    if (!firstName || !lastName) {
      const cleaned = fullName.trim().replace(/\s+/g, ' ');
      const nameParts = cleaned.split(' ');

      if (nameParts.length === 1) {
        firstName = firstName || nameParts[0];
        lastName = lastName || '';
      } else if (nameParts.length >= 2) {
        firstName = firstName || nameParts.shift();
        lastName = lastName || nameParts.join(' ');
      }
    }

    verificationData.firstName = firstName || '';
    verificationData.lastName = lastName || '';
    verificationData.fullName = fullName;
    verificationData.country = docData.country || '';
    verificationData.documentType = docData.document_type || '';
    verificationData.documentNumber = docData.document_number || '';
    verificationData.dob = docData.dob || '';

    return verificationData;
  }

  /**
   * Handle webhook from ShuftiPro
   */
  static async handleWebhook({ rawBodyString, signatureHeader }) {
    ShuftiProKyc.#ensureConfigured();

    // Check if signature verification is disabled (for testing only)
    const skipSignatureVerification = process.env.SKIP_SIGNATURE_VERIFICATION === 'true';

    if (skipSignatureVerification) {
      console.warn('⚠️  WARNING: Signature verification is DISABLED. This should only be used for testing!');
    }

    // Verify signature (unless disabled)
    if (!skipSignatureVerification && !ShuftiProKyc.#verifyWebhookSignature(rawBodyString, signatureHeader)) {
      ErrorHandler.add_error('Invalid webhook signature', { signatureHeader });
      // Try to extract user info from payload if available
      let userId = null;
      let userEmail = null;
      try {
        const payload = JSON.parse(rawBodyString);
        const reference = payload?.reference;
        if (reference) {
          // Try to get user info from meta record
          const table = ShuftiProKyc.#config.TABLE;
          try {
            const meta = await ScyllaDb.getItem(table, {
              pk: `meta_${reference}`,
              sk: 'meta'
            });
            if (meta) {
              userId = meta.userId || null;
              userEmail = meta.userEmail || payload?.email || null;
            } else {
              userEmail = payload?.email || null;
            }
          } catch (e) {
            // If DB lookup fails, use payload email
            userEmail = payload?.email || null;
          }
        } else {
          userEmail = payload?.email || null;
        }
      } catch (e) {
        // If parsing fails, ignore
      }

      Logger.writeLog({
        flag: 'kyc_signature_invalid',
        action: 'Invalid webhook signature',
        message: 'Webhook signature verification failed',
        critical: true,
        data: { 
          userId,
          userEmail,
          time: new Date().toISOString() 
        }
      });
      return { ok: false, error: 'Invalid signature' };
    }

    // Parse payload
    let payload;
    try {
      payload = JSON.parse(rawBodyString);
    } catch (error) {
      ErrorHandler.add_error('Invalid webhook JSON', { error: error.message });
      return { ok: false, error: 'Invalid JSON' };
    }

    // Sanitize and validate critical fields
    const reference = SafeUtils.sanitizeString(payload.reference, false);
    const event = SafeUtils.sanitizeString(payload.event, false);

    if (!reference || !event) {
      ErrorHandler.add_error('Missing reference or event in webhook', { payload });
      return { ok: false, error: 'Missing reference or event' };
    }

    // Validate event against allowlist
    if (!isValidWebhookEvent(event)) {
      ErrorHandler.add_error('Invalid webhook event type', { event, reference });
      // Try to get user info from meta record
      let userId = null;
      let userEmail = null;
      try {
        const table = ShuftiProKyc.#config.TABLE;
        const meta = await ScyllaDb.getItem(table, {
          pk: `meta_${reference}`,
          sk: 'meta'
        });
        if (meta) {
          userId = meta.userId || null;
          userEmail = meta.userEmail || payload?.email || null;
        } else {
          userEmail = payload?.email || null;
        }
      } catch (e) {
        // If lookup fails, try payload
        userEmail = payload?.email || null;
      }

      Logger.writeLog({
        flag: 'kyc_webhook_invalid_event',
        action: 'Invalid webhook event',
        message: `Unknown event type received: ${event}`,
        critical: true,
        data: { 
          event, 
          reference, 
          userId,
          userEmail,
          time: new Date().toISOString() 
        }
      });
      return { ok: false, error: `Invalid event type: ${event}` };
    }

    const nowTimestamp = Date.now();
    const now = new Date(nowTimestamp).toISOString();
    const table = ShuftiProKyc.#config.TABLE;

    try {
      // Get meta record
      const meta = await ScyllaDb.getItem(table, {
        pk: `meta_${reference}`,
        sk: 'meta'
      });

      if (!meta) {
        ErrorHandler.add_error('Meta record not found for reference', { reference });
        return { ok: false, error: 'Reference not found' };
      }

      const userId = meta.userId;

      // Idempotency check: Skip duplicate webhooks (same event already processed)
      if (meta.lastEvent === event && meta.lastEventAt) {
        console.log(`[ShuftiProKyc] Skipping duplicate webhook - event ${event} already processed at ${meta.lastEventAt}`);
        return { ok: true, reference, event, userId, skipped: true, reason: 'Duplicate event already processed' };
      }

      // Check if we're already in a terminal state (check both status and lastEvent for safety)
      const currentStatus = meta.status || meta.lastEvent;
      const isInTerminalState = TERMINAL_STATUSES.includes(meta.status) || TERMINAL_STATUSES.includes(meta.lastEvent);
      const incomingEventIsTerminal = TERMINAL_STATUSES.includes(event);

      // Prevent processing webhooks that would move a terminal status backwards
      // Once verification is accepted/declined/cancelled, don't process earlier events
      if (isInTerminalState) {
        // If already in terminal state, only allow the same event (idempotency)
        if (currentStatus === event || meta.lastEvent === event) {
          console.log(`[ShuftiProKyc] Skipping redundant webhook - verification already in terminal state: ${currentStatus}`);
          return { ok: true, reference, event, userId, skipped: true, reason: 'Already in terminal state' };
        }
        // Reject any webhook that would move backwards from terminal state
        // Exception: Allow terminal events to overwrite other terminal events (e.g., declined -> accepted if user retries)
        if (!incomingEventIsTerminal) {
          console.log(`[ShuftiProKyc] Rejecting webhook - cannot move from terminal state ${currentStatus} to non-terminal event ${event}`);
          Logger.writeLog({
            flag: 'kyc_webhook_received',
            action: 'Webhook rejected (terminal state)',
            message: `Webhook rejected for reference ${reference} - cannot move from terminal state ${currentStatus} to ${event}`,
            data: { 
              reference, 
              time: now, 
              event, 
              currentStatus, 
              lastEvent: meta.lastEvent, 
              userId,
              userEmail: meta.userEmail || payload?.email || null
            }
          });
          return { ok: false, error: `Cannot process ${event} webhook - verification already in terminal state: ${currentStatus}` };
        }
      }

      // Write webhook_event row to user timeline
      await ScyllaDb.putItem(table, {
        pk: `user_${userId}`,
        sk: now,
        type: 'webhook_event',
        created_at: now,
        ppk: reference,
        reference,
        event,
        payload,
        receivedAt: now
      });

      // Parse verification data if available
      let parsedData = null;
      if (payload.verification_data) {
        try {
          parsedData = ShuftiProKyc.parseVerificationData(payload);
        } catch (error) {
          console.warn('[ShuftiProKyc] Failed to parse verification data:', error);
        }
      }

      // Update meta row with safety check: Never overwrite terminal status with non-terminal event
      // This is a final safety net in case earlier checks didn't catch it
      const shouldUpdateStatus = !TERMINAL_STATUSES.includes(meta.status) || TERMINAL_STATUSES.includes(event);
      
      const updateFields = {
        lastEvent: event,
        lastEventAt: now,
        lastWebhookPayload: ShuftiProKyc.#safeStringify(payload)
      };

      // Only update status if it's safe to do so
      if (shouldUpdateStatus) {
        updateFields.status = event;
      } else {
        // Log warning but don't update status
        console.warn(`[ShuftiProKyc] Safety check: Preventing status update from terminal state ${meta.status} to ${event}`);
        Logger.writeLog({
          flag: 'kyc_webhook_received',
          action: 'Status update prevented (safety check)',
          message: `Prevented status update from ${meta.status} to ${event} for reference ${reference}`,
          critical: true,
          data: { 
            reference, 
            time: now, 
            event, 
            currentStatus: meta.status, 
            userId,
            userEmail: meta.userEmail || payload?.email || null
          }
        });
      }

      // Add parsed verification data if available
      if (parsedData) {
        updateFields.verificationData = ShuftiProKyc.#safeStringify(parsedData);
      }

      await ScyllaDb.updateItem(
        table,
        { pk: `meta_${reference}`, sk: 'meta' },
        updateFields
      );

      // Log meta record update
      Logger.writeLog({
        flag: 'kyc_meta_updated',
        action: 'Meta record updated',
        message: `Meta record updated for reference ${reference} - status changed to ${event}`,
        data: {
          reference,
          time: now,
          userId,
          userEmail: meta.userEmail || payload?.email || null,
          event,
          oldStatus: meta.status,
          newStatus: event,
          lastEventAt: now,
          verificationData: parsedData ? ShuftiProKyc.#safeStringify(parsedData) : null,
          webhookPayload: ShuftiProKyc.#safeStringify(payload)
        }
      });

      // Log webhook with comprehensive data
      Logger.writeLog({
        flag: 'kyc_webhook_received',
        action: 'Webhook processed',
        message: `Webhook received for reference ${reference} with event ${event}`,
        data: { 
          reference, 
          time: now,
          event,
          userId,
          email: payload.email || meta.userEmail || null,
          country: payload.country || meta.userCountry || null,
          verificationData: parsedData ? ShuftiProKyc.#safeStringify(parsedData) : null,
          payload: ShuftiProKyc.#safeStringify(payload)
        }
      });

      return { ok: true, reference, event, userId };
    } catch (error) {
      ErrorHandler.add_error('Webhook processing failed', {
        reference,
        error: error.message
      });
      return { ok: false, error: error.message };
    }
  }

  /**
   * Get verification status directly from ShuftiPro API
   * 
   * @param {string} reference - Verification reference ID
   * @returns {Promise<Object>} Status response from ShuftiPro API
   * 
   * This method makes a direct API call to ShuftiPro to get the current status
   * of a verification request. This is useful for getting real-time status
   * without relying on webhook updates stored in the database.
   */
  static async getStatusFromShuftiPro(reference) {
    ShuftiProKyc.#ensureConfigured();

    // Validate reference
    const validated = SafeUtils.sanitizeValidate({
      reference: { value: reference, type: 'string', required: true }
    });

    // ShuftiPro status endpoint - typically POST to /status endpoint
    // The API URL should already have trailing slash from configure()
    const url = `${ShuftiProKyc.#config.API_URL}status`;
    const auth = Buffer.from(
      `${ShuftiProKyc.#config.CLIENT_ID}:${ShuftiProKyc.#config.SECRET_KEY}`
    ).toString('base64');

    const payload = {
      reference: validated.reference
    };

    // Debug logging
  

    let lastError;
    
    // Retry loop with exponential backoff (same pattern as #callShuftiApi)
    for (let attempt = 1; attempt <= API_CONFIG.MAX_RETRIES; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), API_CONFIG.DEFAULT_TIMEOUT_MS);

      try {
        const response = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Basic ${auth}`
          },
          body: ShuftiProKyc.#safeStringify(payload),
          signal: controller.signal
        });

        clearTimeout(timeoutId);

        const responseText = await response.text();

        

        if (!response.ok) {
          // Handle 404 - reference not found
          if (response.status === 404) {
            throw new Error(`Reference not found: ${validated.reference}`);
          }
          throw new Error(
            `ShuftiPro status API error: HTTP ${response.status} - ${responseText}`
          );
        }

        let data;
        try {
          data = JSON.parse(responseText);
        } catch (parseError) {
          throw new Error(`Invalid JSON response from ShuftiPro status API: ${responseText}`);
        }

        // Success! Return data
        if (attempt > 1) {
          console.log(`[ShuftiProKyc] Status API call succeeded on attempt ${attempt}`);
        }

        // Try to get user info from meta record
        let userId = null;
        let userEmail = null;
        try {
          const table = ShuftiProKyc.#config.TABLE;
          const meta = await ScyllaDb.getItem(table, {
            pk: `meta_${validated.reference}`,
            sk: 'meta'
          });
          if (meta) {
            userId = meta.userId || null;
            userEmail = meta.userEmail || null;
          }
        } catch (e) {
          // If lookup fails, ignore
        }

        // Log successful status retrieval
        Logger.writeLog({
          flag: 'kyc_status_api',
          action: 'Status retrieved from API',
          message: `Status retrieved from ShuftiPro API for reference ${validated.reference}`,
          data: {
            reference: validated.reference,
            userId,
            userEmail,
            status: data.event || data.status || 'unknown',
            time: new Date().toISOString()
          }
        });

        return data;

      } catch (error) {
        clearTimeout(timeoutId);
        lastError = error;

        // Check if it's a timeout
        const isTimeout = error.name === 'AbortError';
        const errorType = isTimeout ? 'timeout' : 'error';

        console.error(`[ShuftiProKyc] Status API call ${errorType} on attempt ${attempt}/${API_CONFIG.MAX_RETRIES}:`, error.message);

        // Don't retry on final attempt
        if (attempt >= API_CONFIG.MAX_RETRIES) {
          break;
        }

        // Exponential backoff delay: 100ms, 200ms, 400ms
        const delay = API_CONFIG.INITIAL_RETRY_DELAY_MS * Math.pow(2, attempt - 1);
        console.log(`[ShuftiProKyc] Retrying status API call in ${delay}ms...`);
        await new Promise(resolve => setTimeout(resolve, delay));
      }
    }

    // All retries failed
    ErrorHandler.add_error('ShuftiPro status API call failed', {
      reference: validated.reference,
      error: lastError.message
    });
    
    // Try to get user info from meta record
    let userId = null;
    let userEmail = null;
    try {
      const table = ShuftiProKyc.#config.TABLE;
      const meta = await ScyllaDb.getItem(table, {
        pk: `meta_${validated.reference}`,
        sk: 'meta'
      });
      if (meta) {
        userId = meta.userId || null;
        userEmail = meta.userEmail || null;
      }
    } catch (e) {
      // If lookup fails, ignore
    }
    
    Logger.writeLog({
      flag: 'kyc_status_api_error',
      action: 'Status API call failed',
      message: `Failed to get status from ShuftiPro API for reference ${validated.reference}`,
      critical: true,
      data: {
        reference: validated.reference,
        userId,
        userEmail,
        attempts: API_CONFIG.MAX_RETRIES,
        error: lastError.message,
        time: new Date().toISOString()
      }
    });
    throw lastError;
  }

  /**
   * Get all records by reference
   * 
   * @param {string} reference - Verification reference ID
   * @returns {Promise<Object>} Object containing meta, verificationRequests, webhookEvents, statusChanges
   * 
   * @requires GSI1 Index
   * This method requires a Global Secondary Index (GSI1) on the table with:
   * - Partition Key (ppk): reference
   * - Sort Key: created_at (or sk)
   * 
   * Schema: { ppk: reference, created_at: timestamp }
   * 
   * All records must have `ppk` set to the reference value for this query to work.
   */
  static async getRecordByReference(reference) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;

    try {
      // Query by GSI1 - requires index on ppk (reference)
      const items = await ScyllaDb.query(
        table,
        'ppk = :ppk',
        { ':ppk': reference },
        { IndexName: 'GSI1' }
      );

      const meta = items.find(item => item.type === 'meta');
      const verificationRequests = items.filter(item => item.type === 'verification_request');
      const webhookEvents = items.filter(item => item.type === 'webhook_event');
      const statusChanges = items.filter(item => item.type === 'status_change');

      return {
        meta,
        verificationRequests,
        webhookEvents,
        statusChanges,
        allItems: items
      };
    } catch (error) {
      ErrorHandler.add_error('Get record by reference failed', {
        reference,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Check if user is validated
   */
  static async isUserValidated(userId) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;

    try {
      // Normalize userId - handle different prefix formats
      // If userId already starts with "user_", use it as-is
      // Otherwise, add "user_" prefix
      let pk;
      if (userId.startsWith('user_')) {
        pk = userId;
      } else {
        // Remove any other prefixes like "use_" and add "user_" prefix
        const cleanedUserId = userId.replace(/^(use_|user_)/, '');
        pk = `user_${cleanedUserId}`;
      }

      console.log('[ShuftiProKyc] Checking validation for userId:', userId);
      console.log('[ShuftiProKyc] Querying with pk:', pk);

      // Query all verification requests for user
      const items = await ScyllaDb.query(
        table,
        'pk = :pk',
        { ':pk': pk }
      );

      console.log('[ShuftiProKyc] Found items:', items.length);

      const verificationRequests = items.filter(item => item.type === 'verification_request');
      console.log('[ShuftiProKyc] Verification requests found:', verificationRequests.length);

      if (verificationRequests.length === 0) {
        return false;
      }

      // Fetch all meta records in parallel (optimization)
      const validRequests = verificationRequests.filter(r => r.reference);
      const metaPromises = validRequests.map(request =>
        ScyllaDb.getItem(table, {
          pk: `meta_${request.reference}`,
          sk: 'meta'
        }).then(meta => ({ request, meta }))
      );

      const metaResults = await Promise.all(metaPromises);

      // Check each reference for validated status
      for (const { request, meta } of metaResults) {
        console.log('[ShuftiProKyc] Checking reference:', request.reference);
        console.log('[ShuftiProKyc] Meta record found:', !!meta);
        if (meta) {
          console.log('[ShuftiProKyc] Meta status:', meta.status);
        }

        if (meta && meta.status === STATUS_TYPES.VERIFICATION_ACCEPTED) {
          console.log('[ShuftiProKyc] User is validated!');
          return true;
        }

        // If no meta record, check webhook events for this reference
        // Query by GSI to find webhook events for this reference
        try {
          const referenceItems = await ScyllaDb.query(
            table,
            'ppk = :ppk',
            { ':ppk': request.reference },
            { IndexName: 'GSI1' }
          );

          const webhookEvents = referenceItems.filter(item => 
            item.type === RECORD_TYPES.WEBHOOK_EVENT && 
            item.event === WEBHOOK_EVENTS.VERIFICATION_ACCEPTED
          );

          if (webhookEvents.length > 0) {
            return true;
          }

          // Also check if meta exists with accepted status in the GSI query
          const metaFromGSI = referenceItems.find(item => 
            item.type === RECORD_TYPES.META && 
            item.status === STATUS_TYPES.VERIFICATION_ACCEPTED
          );

          if (metaFromGSI) {
            return true;
          }
        } catch (gsiError) {
          // GSI query failed, continue with next request
          console.warn('[ShuftiProKyc] GSI query failed for reference:', request.reference, gsiError.message);
        }
      }

      return false;
    } catch (error) {
      ErrorHandler.add_error('Check user validated failed', {
        userId,
        error: error.message
      });
      return false;
    }
  }

  /**
   * Manually update record status
   */
  static async updateRecordStatus(reference, newStatus) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;

    try {
      // Get meta record
      const meta = await ScyllaDb.getItem(table, {
        pk: `meta_${reference}`,
        sk: 'meta'
      });

      if (!meta) {
        ErrorHandler.add_error('Meta record not found', { reference });
        return false;
      }

      const nowTimestamp = Date.now();
      const now = new Date(nowTimestamp).toISOString();
      const userId = meta.userId;

      // Update meta row
      await ScyllaDb.updateItem(
        table,
        { pk: `meta_${reference}`, sk: 'meta' },
        {
          status: newStatus,
          lastEvent: newStatus,
          lastEventAt: now,
          manuallyUpdated: true
        }
      );

      // Log meta record update (manual)
      Logger.writeLog({
        flag: 'kyc_meta_updated',
        action: 'Meta record manually updated',
        message: `Meta record manually updated for reference ${reference} - status changed from ${meta.status} to ${newStatus}`,
        data: {
          reference,
          time: now,
          userId,
          userEmail: meta.userEmail || null,
          oldStatus: meta.status,
          newStatus,
          lastEventAt: now,
          manuallyUpdated: true
        }
      });

      // Write status_change row to user timeline
      await ScyllaDb.putItem(table, {
        pk: `user_${userId}`,
        sk: now,
        type: 'status_change',
        created_at: now,
        ppk: reference,
        reference,
        oldStatus: meta.status,
        newStatus,
        changedAt: now,
        manual: true
      });

      // Log status update
      Logger.writeLog({
        flag: 'kyc_status_updated',
        action: 'Status manually updated',
        message: `Status for reference ${reference} changed from ${meta.status} to ${newStatus}`,
        data: { 
          reference, 
          userId,
          userEmail: meta.userEmail || null,
          time: now 
        }
      });

      return true;
    } catch (error) {
      ErrorHandler.add_error('Update record status failed', {
        reference,
        newStatus,
        error: error.message
      });
      return false;
    }
  }

  /**
   * Query sessions from database with filters
   * 
   * @param {Object} filters - Filter options
   * @param {string} [filters.userId] - Filter by user ID
   * @param {string} [filters.reference] - Filter by reference ID
   * @param {string} [filters.dateFrom] - Filter by date from (ISO string or date)
   * @param {string} [filters.dateTo] - Filter by date to (ISO string or date)
   * @param {string} [filters.status] - Filter by status
   * @param {number} [filters.limit] - Maximum number of results (default: 100)
   * @returns {Promise<Array>} Array of session objects with meta information
   */
  static async querySessions(filters = {}) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;

    try {
      // Validate and sanitize filters
      const validated = SafeUtils.sanitizeValidate({
        userId: { value: filters.userId, type: 'string', required: false },
        reference: { value: filters.reference, type: 'string', required: false },
        dateFrom: { value: filters.dateFrom, type: 'string', required: false },
        dateTo: { value: filters.dateTo, type: 'string', required: false },
        status: { value: filters.status, type: 'string', required: false },
        limit: { value: filters.limit, type: 'integer', default: 100, min: 1, max: 1000 }
      });

      // Parse dates if provided
      let dateFrom = null;
      let dateTo = null;
      if (validated.dateFrom) {
        dateFrom = new Date(validated.dateFrom);
        if (isNaN(dateFrom.getTime())) {
          throw new Error('Invalid dateFrom format. Use ISO date string.');
        }
      }
      if (validated.dateTo) {
        dateTo = new Date(validated.dateTo);
        if (isNaN(dateTo.getTime())) {
          throw new Error('Invalid dateTo format. Use ISO date string.');
        }
        // Set to end of day
        dateTo.setHours(23, 59, 59, 999);
      }

      let allItems = [];
      let items = [];

      // Query strategy: prioritize reference if provided, then userId
      if (validated.reference) {
        // Query by reference using GSI1
        let keyCondition = 'ppk = :ppk';
        const exprVals = { ':ppk': validated.reference };
        
        // Add date range filtering on GSI1 sort key (created_at) if dates provided
        if (dateFrom && dateTo) {
          keyCondition = 'ppk = :ppk AND created_at BETWEEN :dateFrom AND :dateTo';
          exprVals[':dateFrom'] = dateFrom.toISOString();
          exprVals[':dateTo'] = dateTo.toISOString();
        } else if (dateFrom) {
          keyCondition = 'ppk = :ppk AND created_at >= :dateFrom';
          exprVals[':dateFrom'] = dateFrom.toISOString();
        } else if (dateTo) {
          keyCondition = 'ppk = :ppk AND created_at <= :dateTo';
          exprVals[':dateTo'] = dateTo.toISOString();
        }
        
        items = await ScyllaDb.query(
          table,
          keyCondition,
          exprVals,
          { IndexName: 'GSI1' }
        );
        allItems = items;
      } else if (validated.userId) {
        // Query by userId (normalize userId prefix)
        let pk = validated.userId;
        if (!pk.startsWith('user_')) {
          pk = `user_${pk.replace(/^(user_|use_)/, '')}`;
        }
        
        // Build key condition with optional date range on sort key (sk)
        let keyCondition = 'pk = :pk';
        const exprVals = { ':pk': pk };
        
        // Add date range filtering on sort key (sk) if dates provided
        // Note: sk is the timestamp, so we can use range queries
        if (dateFrom && dateTo) {
          keyCondition = 'pk = :pk AND sk BETWEEN :dateFrom AND :dateTo';
          exprVals[':dateFrom'] = dateFrom.toISOString();
          exprVals[':dateTo'] = dateTo.toISOString();
        } else if (dateFrom) {
          keyCondition = 'pk = :pk AND sk >= :dateFrom';
          exprVals[':dateFrom'] = dateFrom.toISOString();
        } else if (dateTo) {
          keyCondition = 'pk = :pk AND sk <= :dateTo';
          exprVals[':dateTo'] = dateTo.toISOString();
        }
        
        items = await ScyllaDb.query(
          table,
          keyCondition,
          exprVals
        );
        allItems = items;
      } else {
        // No specific filter - scan all (limited)
        // Note: This is expensive, so we limit it
        // For date filtering without userId/reference, we still need to scan and filter
        items = await ScyllaDb.scan(table, { Limit: validated.limit * 2 }); // Get more to filter
        allItems = items;
      }

      // Filter to only verification_request items
      let verificationRequests = allItems.filter(item => item.type === RECORD_TYPES.VERIFICATION_REQUEST);

      // Apply date filtering if provided (only needed for scan case, as userId/reference queries already filter at DB level)
      // For scan operations (no userId/reference), we still need in-memory filtering
      if ((dateFrom || dateTo) && !validated.reference && !validated.userId) {
        verificationRequests = verificationRequests.filter(request => {
          if (!request.created_at) return false;
          const requestDate = new Date(request.created_at);
          if (isNaN(requestDate.getTime())) return false;
          
          if (dateFrom && requestDate < dateFrom) return false;
          if (dateTo && requestDate > dateTo) return false;
          return true;
        });
      }

      // Fetch meta records for all verification requests (in parallel)
      const metaPromises = verificationRequests.map(request =>
        ScyllaDb.getItem(table, {
          pk: `meta_${request.reference}`,
          sk: 'meta'
        }).then(meta => ({ request, meta }))
        .catch(() => ({ request, meta: null })) // Handle missing meta gracefully
      );

      const metaResults = await Promise.all(metaPromises);

      // Build session objects with meta information
      let sessions = metaResults
        .filter(({ request, meta }) => {
          // Filter by status if provided
          if (validated.status) {
            if (!meta || meta.status !== validated.status) {
              return false;
            }
          }
          return true;
        })
        .map(({ request, meta }) => {
          const session = {
            reference: request.reference,
            userId: request.userId || meta?.userId || null,
            userEmail: request.userEmail || meta?.userEmail || null,
            created_at: request.created_at || meta?.created_at || null,
            verificationUrl: request.verificationUrl || meta?.verificationUrl || null,
            status: meta?.status || null,
            lastEvent: meta?.lastEvent || null,
            lastEventAt: meta?.lastEventAt || null,
            appLocale: request.appLocale || null,
            userCountry: request.userCountry || null,
            verificationMode: request.verificationMode || null
          };

          // Add verification data if available
          if (meta?.verificationData) {
            try {
              session.verificationData = typeof meta.verificationData === 'string' 
                ? JSON.parse(meta.verificationData) 
                : meta.verificationData;
            } catch {
              // Ignore parse errors
            }
          }

          return session;
        })
        .sort((a, b) => {
          // Sort by created_at descending (newest first)
          const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
          const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
          return dateB - dateA;
        })
        .slice(0, validated.limit); // Apply limit

      return sessions;
    } catch (error) {
      ErrorHandler.add_error('Query sessions failed', {
        filters,
        error: error.message
      });
      throw error;
    }
  }

  /**
   * Get configuration (for debugging/testing)
   */
  /**
   * Get configuration (includes sensitive fields - internal use only)
   * @private
   */
  static getConfig() {
    return { ...ShuftiProKyc.#config };
  }

  /**
   * Get safe configuration (filters out sensitive fields)
   * Use this for logging, API responses, or any external exposure
   */
  static getSafeConfig() {
    const config = { ...ShuftiProKyc.#config };
    // Remove sensitive fields
    delete config.CLIENT_ID;
    delete config.SECRET_KEY;
    return config;
  }
}

module.exports = ShuftiProKyc;

