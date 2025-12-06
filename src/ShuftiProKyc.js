const crypto = require('crypto');
const ScyllaDb = require('./utils/ScyllaDb');
const SafeUtils = require('./utils/SafeUtils');
const ErrorHandler = require('./utils/ErrorHandler');
const Logger = require('./utils/Logger');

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

  // Supported countries from ShuftiPro documentation (240+ countries)
  static SUPPORTED_COUNTRIES = [
    'AF', 'AX', 'AL', 'DZ', 'AS', 'AD', 'AO', 'AI', 'AQ', 'AG', 'AR', 'AM', 'AW', 'AU', 'AT',
    'AZ', 'BS', 'BH', 'BD', 'BB', 'BY', 'BE', 'BZ', 'BJ', 'BM', 'BT', 'BO', 'BA', 'BW', 'BV',
    'BR', 'IO', 'BN', 'BG', 'BF', 'MM', 'BI', 'KH', 'CM', 'CA', 'CV', 'KY', 'CF', 'TD', 'CL',
    'CN', 'CX', 'CC', 'CO', 'KM', 'CD', 'CG', 'CK', 'CR', 'HR', 'CU', 'CY', 'CZ', 'DK', 'DJ',
    'DM', 'DO', 'TL', 'EC', 'EG', 'SV', 'GQ', 'ER', 'EE', 'ET', 'FK', 'FO', 'FJ', 'FI', 'FR',
    'GF', 'PF', 'TF', 'GA', 'GM', 'GE', 'DE', 'GH', 'GI', 'GR', 'GL', 'GD', 'GP', 'GU', 'GT',
    'GG', 'GN', 'GW', 'GY', 'HT', 'HM', 'HN', 'HK', 'HU', 'IS', 'IN', 'ID', 'IR', 'IQ', 'IE',
    'IL', 'IT', 'CI', 'JM', 'JP', 'JE', 'JO', 'KZ', 'KE', 'KI', 'KP', 'KR', 'KW', 'KG', 'LA',
    'LV', 'LB', 'LS', 'LR', 'LY', 'LI', 'LT', 'LU', 'MO', 'MK', 'MG', 'MW', 'MY', 'MV', 'ML',
    'MT', 'MH', 'MQ', 'MR', 'MU', 'YT', 'MX', 'FM', 'MD', 'MC', 'MN', 'ME', 'MS', 'MA', 'MZ',
    'NA', 'NR', 'NP', 'NL', 'AN', 'NC', 'NZ', 'NI', 'NE', 'NG', 'NU', 'NF', 'MP', 'NO', 'OM',
    'PK', 'PW', 'PS', 'PA', 'PG', 'PY', 'PE', 'PH', 'PN', 'PL', 'PT', 'PR', 'QA', 'RE', 'RO',
    'RU', 'RW', 'SH', 'KN', 'LC', 'PM', 'VC', 'WS', 'SM', 'ST', 'SA', 'SN', 'RS', 'SC', 'SL',
    'SG', 'SK', 'SI', 'SB', 'SO', 'ZA', 'GS', 'SS', 'ES', 'LK', 'SD', 'SR', 'SJ', 'SZ', 'SE',
      'CH', 'SY', 'TW', 'TJ', 'TZ', 'TH', 'TG', 'TK', 'TO', 'TT', 'TN', 'TR', 'TM', 'TC', 'TV',
      'UG', 'UA', 'AE', 'GB', 'US', 'UM', 'UY', 'UZ', 'VU', 'VA', 'VE', 'VN', 'VG', 'VI', 'WF',
      'EH', 'YE', 'ZM', 'ZW', 'BQ', 'CW', 'IM', 'JE', 'XK'
  ];

  // Supported languages/locales from ShuftiPro documentation
  // Source: https://developers.shuftipro.com/docs/coverage/languages/
  // 102 languages supported for End user Verification Flow
  static SUPPORTED_LANGUAGES = [
    'af', 'sq', 'am', 'ar', 'hy', 'az', 'eu', 'be', 'bn', 'bs', 'bg', 'my',
    'ca', 'ny', 'zh', 'co', 'hr', 'cs', 'da', 'nl', 'en', 'eo', 'et', 'tl',
    'fi', 'fr', 'fy', 'gl', 'ka', 'de', 'el', 'gu', 'ht', 'ha', 'he', 'hi',
    'hu', 'id', 'ga', 'ig', 'is', 'it', 'ja', 'jv', 'kn', 'kk', 'km', 'ky',
    'ko', 'ku', 'la', 'lb', 'lo', 'lt', 'lv', 'mk', 'mg', 'ms', 'ml', 'mt',
    'mi', 'mr', 'mn', 'ne', 'no', 'pa', 'fa', 'pl', 'ps', 'pt', 'ro', 'ru',
    'sd', 'sm', 'sr', 'gd', 'sn', 'si', 'sk', 'sl', 'so', 'st', 'es', 'su',
    'sw', 'sv', 'ta', 'te', 'tg', 'th', 'tr', 'uk', 'ur', 'uz', 'vi', 'cy',
    'xh', 'yi', 'yo', 'zu'
  ];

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

    // Normalize API_URL - ensure trailing slash
    if (!validated.API_URL.endsWith('/')) {
      validated.API_URL += '/';
    }

    ShuftiProKyc.#config = validated;
    ShuftiProKyc.#isConfigured = true;

    console.log('[ShuftiProKyc] Configured successfully', {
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
   * Check rate limit for user
   */
  static async #checkRateLimit(userId) {
    ShuftiProKyc.#ensureConfigured();

    const oneMinuteAgo = new Date(Date.now() - 60 * 1000).toISOString();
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
        // Write rate limit row
        const now = new Date().toISOString();
        await ScyllaDb.putItem(table, {
          pk: `user_${userId}`,
          sk: now,
          type: 'rate_limit',
          created_at: now,
          ppk: 'rate_limit',
          count: recentRequests.length,
          limit: ShuftiProKyc.#config.PER_MINUTE_LIMIT
        });

        // Log rate limit
        Logger.writeLog({
          flag: 'kyc_rate_limit',
          action: 'Rate limit exceeded',
          message: `User ${userId} exceeded rate limit of ${ShuftiProKyc.#config.PER_MINUTE_LIMIT} requests per minute`,
          critical: true,
          data: { userId, time: Date.now() }
        });

        return false;
      }

      return true;
    } catch (error) {
      ErrorHandler.add_error('Rate limit check failed', { userId, error: error.message });
      console.error('[ShuftiProKyc] Rate limit check error:', error);
      // Allow request on error (fail open)
      return true;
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

      for (const request of verificationRequests) {
        // Get meta record for this reference
        const meta = await ScyllaDb.getItem(table, {
          pk: `meta_${request.reference}`,
          sk: 'meta'
        });

        if (meta) {
          // Check if already validated
          if (meta.status === 'verification.accepted') {
            return {
              alreadyValidated: true,
              reference: request.reference,
              status: meta.status,
              verificationUrl: request.verificationUrl || ''
            };
          }

          // Skip sessions with terminal statuses (timeout/declined/cancelled)
          const inactiveStatuses = [
            'request.timeout',
            'verification.timeout',
            'verification.declined',
            'verification.cancelled'
          ];

          if (inactiveStatuses.includes(meta.status)) {
            continue; // Skip this session, allow new one to be created
          }

          // Check if active (pending/under_review, not timed out)
          const activeStatuses = ['request.pending', 'verification.pending', 'request.received', 'verification.status.pending'];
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
    } catch (error) {
      ErrorHandler.add_error('Check existing sessions failed', { userId, error: error.message });
      console.error('[ShuftiProKyc] Check existing sessions error:', error);
      return null;
    }
  }

  /**
   * Call ShuftiPro API to create verification session
   */
  static async #callShuftiApi(payload) {
    ShuftiProKyc.#ensureConfigured();

    const url = `${ShuftiProKyc.#config.API_URL}`;
    const auth = Buffer.from(
      `${ShuftiProKyc.#config.CLIENT_ID}:${ShuftiProKyc.#config.SECRET_KEY}`
    ).toString('base64');
console.log("skddddddddddddddddddddddddddddddddddddddd");
console.log(ShuftiProKyc.#config.CLIENT_ID)
console.log(ShuftiProKyc.#config.SECRET_KEY);
console.log(auth)
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Basic ${auth}`
        },
        body: JSON.stringify(payload)
      });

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

      return data;
    } catch (error) {
      ErrorHandler.add_error('ShuftiPro API call failed', { error: error.message });
      Logger.writeLog({
        flag: 'kyc_api_error',
        action: 'API call failed',
        message: error.message,
        critical: true,
        data: { time: Date.now() }
      });
      throw error;
    }
  }

  /**
   * Create or reuse a KYC verification session
   */
  static async createVerificationSession({
    userId,
    userEmail,
    appLocale = 'en',
    userCountry = '',
    verificationMode = 'image_only',
    documentConfig = {}
  }) {
    ShuftiProKyc.#ensureConfigured();

    // Validate inputs
    const validated = SafeUtils.sanitizeValidate({
      userId: { value: userId, type: 'string', required: true },
      userEmail: { value: userEmail, type: 'email', required: true },
      appLocale: { value: appLocale, type: 'string', default: 'en' },
      userCountry: { value: userCountry, type: 'string', default: '' },
      verificationMode: { value: verificationMode, type: 'string', default: 'image_only' }
    });

    // Validate locale
    if (!ShuftiProKyc.SUPPORTED_LANGUAGES.includes(validated.appLocale)) {
      throw new Error(`Unsupported locale: ${validated.appLocale}`);
    }

    // Validate country if provided
    if (validated.userCountry && !ShuftiProKyc.SUPPORTED_COUNTRIES.includes(validated.userCountry)) {
      throw new Error(`Unsupported country: ${validated.userCountry}`);
    }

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
        data: { userId: validated.userId, time: Date.now() }
      });

      return {
        reference: existing.reference,
        verificationUrl: existing.verificationUrl,
        alreadyValidated: existing.alreadyValidated || false,
        alreadyHasActive: existing.alreadyHasActive || false,
        status: existing.status
      };
    }

    // Generate new reference
    const reference = ShuftiProKyc.#generateReference();
    const now = new Date().toISOString();

    // Build ShuftiPro API payload
    const shuftiPayload = {
      reference,
      callback_url: ShuftiProKyc.#config.CALLBACK_URL,
      redirect_url: ShuftiProKyc.#config.REDIRECT_URL,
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
          'id_card',
          'passport',
          'driving_license'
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
      requestPayload: JSON.stringify(shuftiPayload),  // Full request sent to Shufti
      apiResponseRaw: JSON.stringify(apiResponse)     // Full API response
    });

    // Write meta row
    await ScyllaDb.putItem(table, {
      pk: `meta_${reference}`,
      sk: 'meta',
      type: 'meta',
      created_at: now,
      ppk: reference,
      reference,
      userId: validated.userId,
      userEmail: validated.userEmail,
      status: apiResponse.event || 'request.pending',
      lastEvent: apiResponse.event || 'request.pending',
      lastEventAt: now,
      verificationUrl,
      requestPayload: JSON.stringify(shuftiPayload),  // Full request
      apiResponseRaw: JSON.stringify(apiResponse)     // Full response
    });

    // Log session creation
    Logger.writeLog({
      flag: 'kyc_session_created',
      action: 'New KYC session created',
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

  /**
   * Verify webhook signature
   */
  static #verifyWebhookSignature(rawBodyString, signatureHeader) {
    ShuftiProKyc.#ensureConfigured();

    const computedSignature = crypto
      .createHmac('sha256', ShuftiProKyc.#config.SECRET_KEY)
      .update(rawBodyString)
      .digest('hex');

    return computedSignature === signatureHeader;
  }

  /**
   * Parse verification data from Shufti webhook response
   * Extracts name, country, document data (similar to PHP get_shuftipro_verification_data)
   */
  static parseVerificationData(webhookPayload) {
    const verificationData = {};

    // Extract document data
    const response = webhookPayload?.response || webhookPayload;
    const docData = response?.verification_data?.document || {};
    const nameData = docData.name || {};

    // Parse name (first, last, full)
    let firstName = nameData.first_name || null;
    let lastName = nameData.last_name || null;
    const fullName = nameData.full_name || '';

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

    // Verify signature
    if (!ShuftiProKyc.#verifyWebhookSignature(rawBodyString, signatureHeader)) {
      ErrorHandler.add_error('Invalid webhook signature', { signatureHeader });
      Logger.writeLog({
        flag: 'kyc_signature_invalid',
        action: 'Invalid webhook signature',
        message: 'Webhook signature verification failed',
        critical: true,
        data: { time: Date.now() }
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

    const reference = payload.reference;
    const event = payload.event;

    if (!reference || !event) {
      ErrorHandler.add_error('Missing reference or event in webhook', { payload });
      return { ok: false, error: 'Missing reference or event' };
    }

    const now = new Date().toISOString();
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

      // Update meta row
      const updateFields = {
        status: event,
        lastEvent: event,
        lastEventAt: now,
        lastWebhookPayload: JSON.stringify(payload)
      };

      // Add parsed verification data if available
      if (parsedData) {
        updateFields.verificationData = JSON.stringify(parsedData);
      }

      await ScyllaDb.updateItem(
        table,
        { pk: `meta_${reference}`, sk: 'meta' },
        updateFields
      );

      // Log webhook
      Logger.writeLog({
        flag: 'kyc_webhook_received',
        action: 'Webhook processed',
        message: `Webhook received for reference ${reference} with event ${event}`,
        data: { reference, time: Date.now() }
      });

      return { ok: true, reference, event };
    } catch (error) {
      ErrorHandler.add_error('Webhook processing failed', {
        reference,
        error: error.message
      });
      return { ok: false, error: error.message };
    }
  }

  /**
   * Get all records by reference
   */
  static async getRecordByReference(reference) {
    ShuftiProKyc.#ensureConfigured();
    const table = ShuftiProKyc.#config.TABLE;

    try {
      // Query by GSI1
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
      // Query all verification requests for user
      const items = await ScyllaDb.query(
        table,
        'pk = :pk',
        { ':pk': `user_${userId}` }
      );

      const verificationRequests = items.filter(item => item.type === 'verification_request');

      // Check each reference for validated status
      for (const request of verificationRequests) {
        const meta = await ScyllaDb.getItem(table, {
          pk: `meta_${request.reference}`,
          sk: 'meta'
        });

        if (meta && meta.status === 'verification.accepted') {
          return true;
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

      const now = new Date().toISOString();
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
        data: { reference, time: Date.now() }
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
   * Get configuration (for debugging/testing)
   */
  static getConfig() {
    return { ...ShuftiProKyc.#config };
  }
}

module.exports = ShuftiProKyc;

