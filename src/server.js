require('dotenv').config();
const express = require('express');
const path = require('path');
const ngrok = require('ngrok');
const ShuftiProKyc = require('./ShuftiProKyc');
const ScyllaDb = require('./utils/ScyllaDb');
const SafeUtils = require('./utils/SafeUtils');
const Logger = require('./utils/Logger');
const config = require('./configs/config');
const logConfig = require('./configs/LogRoutes');
const tableSchemas = require('./configs/tableSchemas');
const cors = require('cors');
const app = express();
const PORT = config.port;

// Track ngrok URL and whether we started it
let ngrokUrl = null;
let ngrokStartedByApp = false;
// Enable CORS for all routes
app.use(cors());
/**
 * Get base URL for the current environment
 * Ensures consistent origin across all pages to avoid cross-origin issues
 */
function getBaseUrl(req) {
  // Priority 1: Use ngrok URL if available (for ShuftiPro webhooks)
  if (ngrokUrl) {
    return ngrokUrl;
  }
  
  // Priority 2: Use request host if available (for production)
  if (req && req.headers.host) {
    const protocol = req.secure || req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    return `${protocol}://${req.headers.host}`;
  }
  
  // Priority 3: Fallback to localhost
  return `http://localhost:${PORT}`;
}

// Configure Logger
Logger.setLogConfig(logConfig);

// Middleware for JSON parsing (except webhook endpoint)
app.use((req, res, next) => {
  if (req.path === '/kyc/shufti/webhook') {
    // For webhook, we need raw body as string
    express.raw({ type: 'application/json' })(req, res, next);
  } else {
    express.json()(req, res, next);
  }
});

// API routes must be defined BEFORE static file middleware
// Database viewer API endpoint
app.get('/kyc/database/records', async (req, res) => {
  try {
    // Ensure we return JSON even on errors
    res.setHeader('Content-Type', 'application/json');

    const table = config.shufti.table;
    if (!table) {
      return res.status(400).json({ 
        error: 'Table name not configured',
        records: [],
        count: 0
      });
    }

    const pk = req.query.pk;
    const ppk = req.query.ppk;
    const type = req.query.type;
    const limit = req.query.limit ? Math.min(parseInt(req.query.limit, 10), 1000) : 100;

    let allItems = [];

    try {
      if (pk) {
        // Query by partition key
        const items = await ScyllaDb.query(
          table,
          'pk = :pk',
          { ':pk': pk }
        );
        allItems = items || [];
      } else if (ppk) {
        // Query by reference (ppk) using GSI1
        try {
          const items = await ScyllaDb.query(
            table,
            'ppk = :ppk',
            { ':ppk': ppk },
            { IndexName: 'GSI1' }
          );
          allItems = items || [];
        } catch (gsiError) {
          // If GSI1 doesn't exist, try scanning and filtering
          console.warn('[Server] GSI1 query failed, falling back to scan:', gsiError.message);
          const items = await ScyllaDb.scan(table, { Limit: Math.min(limit * 2, 1000) });
          allItems = items.filter(item => item.ppk === ppk) || [];
        }
      } else {
        // Scan all records (limited)
        allItems = await ScyllaDb.scan(table, { Limit: Math.min(limit, 1000) }) || [];
      }
    } catch (dbError) {
      console.error('[Server] Database query error:', dbError);
      // Return empty result instead of error if DB is not available
      allItems = [];
    }

    // Filter by type if provided
    if (type && allItems.length > 0) {
      allItems = allItems.filter(item => item.type === type);
    }

    // Apply limit
    allItems = allItems.slice(0, limit);

    // Sort by created_at descending (newest first)
    allItems.sort((a, b) => {
      const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return dateB - dateA;
    });

    return res.json({
      count: allItems.length,
      records: allItems,
      filters: {
        pk: pk || null,
        ppk: ppk || null,
        type: type || null,
        limit: limit
      },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('[Server] Database records error:', error);
    
    // Always return JSON, never HTML
    return res.status(500).json({ 
      error: error.message || 'Failed to fetch database records',
      records: [],
      count: 0,
      details: process.env.NODE_ENV === 'development' ? {
        type: error.name,
        message: error.message,
        stack: error.stack
      } : undefined,
      timestamp: new Date().toISOString()
    });
  }
});

// Database viewer page route
app.get('/database', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'database-viewer.html'));
});

// Serve static files (must be after API routes)
app.use(express.static(path.join(__dirname, 'public')));

/**
 * Dashboard route (redirect to root)
 */
app.get('/dashboard', (req, res) => {
  res.redirect('/');
});

/**
 * Root/Dashboard route - Production ready
 */
app.get('/', (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>KYC Verification</title>
        <style>
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }
            body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                min-height: 100vh;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 20px;
            }
            .card {
                background: white;
                border-radius: 16px;
                padding: 40px;
                max-width: 500px;
                width: 100%;
                box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
                text-align: center;
            }
            h1 {
                color: #333;
                margin-bottom: 15px;
                font-size: 32px;
            }
            .subtitle {
                color: #666;
                margin-bottom: 30px;
                font-size: 16px;
            }
            .button {
                display: inline-block;
                padding: 14px 28px;
                background: #667eea;
                color: white;
                text-decoration: none;
                border-radius: 8px;
                font-weight: 600;
                transition: background 0.3s;
                font-size: 16px;
            }
            .button:hover {
                background: #5568d3;
            }
        </style>
    </head>
    <body>
        <div class="card">
            <h1>🔒 KYC Verification</h1>
            <p class="subtitle">Complete your identity verification to continue</p>
            
            <div style="display: flex; gap: 10px; justify-content: center; flex-wrap: wrap; margin-top: 20px;">
                <a href="/kyc-iframe.html" class="button">Start Verification</a>
                <a href="/database" class="button" style="background: #28a745;">🗄️ View Database</a>
                <a href="/admin-sessions.html" class="button" style="background: #6c757d;">🔧 Admin Panel</a>
            </div>
        </div>
    </body>
    </html>
  `);
});

/**
 * Health check endpoint
 */
app.get('/health', (req, res) => {
  res.json({
    status: 'ok',
    ngrokUrl: ngrokUrl || 'Not available',
    timestamp: new Date().toISOString()
  });
});

/**
 * Create KYC session endpoint
 */
app.post('/kyc/shufti/session', async (req, res) => {
  try {
    // Validate inputs
    const validated = SafeUtils.sanitizeValidate({
      userId: { value: req.body.userId, type: 'string', required: true },
      userEmail: { value: req.body.userEmail, type: 'email', required: true },
      appLocale: { value: req.body.appLocale, type: 'string', default: 'en' },
      userCountry: { value: req.body.userCountry, type: 'string', default: '' },
      verificationMode: { value: req.body.verificationMode, type: 'string', default: 'image_only' },
      testing: { value: req.body.testing, type: 'boolean', default: false }
    });

    const documentConfig = req.body.documentConfig || {};

    // Create session
    const result = await ShuftiProKyc.createVerificationSession({
      userId: validated.userId,
      userEmail: validated.userEmail,
      appLocale: validated.appLocale,
      userCountry: validated.userCountry,
      verificationMode: validated.verificationMode,
      documentConfig,
      testing: validated.testing
    });

    res.json(result);
  } catch (error) {
    console.error('[Server] Session creation error:', error);
    res.status(400).json({
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * Webhook endpoint for ShuftiPro callbacks
 */
app.post('/kyc/shufti/webhook', async (req, res) => {
  try {
    // Get raw body as string
    const rawBodyString = req.body.toString('utf8');
    
    // Get signature from headers (try multiple possible header names)
    // ShuftiPro documentation says it's in the 'signature' header (lowercase)
    const signatureHeader = 
      req.headers['signature'] ||         // Official header from ShuftiPro docs
      req.headers['sp_signature'] ||      // Alternative format
      req.headers['x-signature'] || 
      req.headers['x-shufti-signature'] ||
      req.headers['authorization'] ||
      '';

    // Log all headers for debugging (only if signature verification is enabled)
    if (process.env.SKIP_SIGNATURE_VERIFICATION !== 'true') {
      console.log('[Server] Webhook headers:', JSON.stringify(req.headers, null, 2));
      console.log('[Server] Signature header:', signatureHeader);
      console.log('[Server] Available signature headers:', {
        signature: req.headers['signature'],
        sp_signature: req.headers['sp_signature'],
        'x-signature': req.headers['x-signature']
      });
      console.log('[Server] Raw body (first 500 chars):', rawBodyString.substring(0, 500));
      
      if (!signatureHeader) {
        console.error('[Server] No signature header found in webhook');
        console.error('[Server] Available headers:', Object.keys(req.headers).join(', '));
      }
      
      // Save to file for offline testing
      const fs = require('fs');
      const path = require('path');
      
      // Parse webhook payload for structured logging
      let parsedPayload = null;
      try {
        parsedPayload = JSON.parse(rawBodyString);
      } catch (e) {
        parsedPayload = { error: 'Failed to parse JSON' };
      }
      
      const debugData = {
        timestamp: new Date().toISOString(),
        
        // Webhook metadata
        reference: parsedPayload?.reference || 'N/A',
        event: parsedPayload?.event || 'N/A',
        email: parsedPayload?.email || 'N/A',
        country: parsedPayload?.country || 'N/A',
        
        // User data (will be filled after DB lookup)
        userId: 'Pending DB lookup',
        
        // Verification data
        verificationData: parsedPayload?.verification_data || null,
        
        // Document data (if present)
        documentData: {
          name: parsedPayload?.verification_data?.document?.name || null,
          dob: parsedPayload?.verification_data?.document?.dob || null,
          documentType: parsedPayload?.verification_data?.document?.document_type || null,
          documentNumber: parsedPayload?.verification_data?.document?.document_number || null,
          expiryDate: parsedPayload?.verification_data?.document?.expiry_date || null,
          issueDate: parsedPayload?.verification_data?.document?.issue_date || null
        },
        
        // Face verification data (if present)
        faceData: parsedPayload?.verification_data?.face || null,
        
        // Address data (if present)
        addressData: parsedPayload?.verification_data?.address || null,
        
        // Signature verification
        signatureReceived: signatureHeader,
        signatureVerified: false, // Will be updated after verification
        
        // Request details
        headers: req.headers,
        rawBody: rawBodyString,
        bodyLength: rawBodyString.length,
        fullPayload: parsedPayload,
        
        // Environment (masked for security)
        CLIENT_ID: process.env.SHUFTI_CLIENT_ID?.substring(0, 10) + '...',
        SECRET_KEY_PREFIX: process.env.SHUFTI_SECRET_KEY?.substring(0, 10) + '...'
      };
      
      // Save to logs directory (standard log format)
      const logDir = path.join(__dirname, '../logs/kyc/webhooks');
      if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
      }
      
      // Use date-based log file (append mode)
      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `${dateStr}.log`;
      const filepath = path.join(logDir, filename);
      
      // Format as single-line log entry
      const logEntry = JSON.stringify({
        timestamp: debugData.timestamp,
        reference: debugData.reference,
        event: debugData.event,
        userId: debugData.userId,
        email: debugData.email,
        country: debugData.country,
        documentType: debugData.documentData?.documentType,
        signatureReceived: debugData.signatureReceived?.substring(0, 16) + '...',
        bodyLength: debugData.bodyLength,
        fullData: debugData // Include full data for debugging
      }) + '\n';
      
      fs.appendFileSync(filepath, logEntry);
      console.log(`[Server] Webhook logged to ${filepath}`);
    }

    // Handle webhook
    const result = await ShuftiProKyc.handleWebhook({
      rawBodyString,
      signatureHeader
    });

    // Log processing result (append to same date-based log file)
    if (process.env.SKIP_SIGNATURE_VERIFICATION !== 'true' && result) {
      try {
        const fs = require('fs');
        const path = require('path');
        const parsedPayload = JSON.parse(rawBodyString);
        
        const logDir = path.join(__dirname, '../logs/kyc/webhooks');
        const dateStr = new Date().toISOString().split('T')[0];
        const filepath = path.join(logDir, `${dateStr}.log`);
        
        // Append processing result
        const resultEntry = JSON.stringify({
          timestamp: new Date().toISOString(),
          reference: parsedPayload?.reference,
          event: parsedPayload?.event,
          userId: result.userId || 'N/A',
          processingStatus: result.ok ? 'success' : 'failed',
          signatureVerified: result.ok,
          skipped: result.skipped || false,
          skipReason: result.reason || null,
          error: result.error || null
        }) + '\n';
        
        fs.appendFileSync(filepath, resultEntry);
      } catch (e) {
        console.error('[Server] Failed to log webhook processing result:', e.message);
      }
    }

    if (result.ok) {
      res.json({ ok: true, reference: result.reference, event: result.event });
    } else {
      res.status(400).json({ ok: false, error: result.error });
    }
  } catch (error) {
    console.error('[Server] Webhook processing error:', error);
    res.status(500).json({
      ok: false,
      error: 'Internal server error',
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * Get webhook payloads for a specific reference ID
 * Returns all webhook events received for this reference
 * 
 * Query Parameters:
 * - from_api (optional): Set to 'true' or '1' to get current status from ShuftiPro API instead of database
 */
app.get('/kyc/shufti/webhook/payloads/:reference', async (req, res) => {
  try {
    const reference = req.params.reference;
    const fromApi = req.query.from_api === 'true' || req.query.from_api === '1';
    const table = config.shufti.table;

    if (!reference) {
      return res.status(400).json({ 
        error: 'Reference ID is required' 
      });
    }

console.log(fromApi);
    // If from_api is requested, get status directly from ShuftiPro API
    if (fromApi) {

      try {
        const apiStatus = await ShuftiProKyc.getStatusFromShuftiPro(reference);
        
        // Format API response as webhook payload
        const webhookPayload = {
          reference: apiStatus.reference || reference,
          event: apiStatus.event || apiStatus.status || 'unknown',
          payload: apiStatus,
          receivedAt: new Date().toISOString(),
          createdAt: new Date().toISOString(),
          source: 'shuftipro_api'
        };

        return res.json({
          reference,
          count: 1,
          webhooks: [webhookPayload],
          source: 'shuftipro_api',
          timestamp: new Date().toISOString()
        });
      } catch (apiError) {
        console.error('[Server] Failed to get status from ShuftiPro API:', apiError);
        return res.status(500).json({
          error: 'Failed to fetch from ShuftiPro API',
          message: apiError.message,
          timestamp: new Date().toISOString()
        });
      }
    }

    // First, try to get userId from meta record to query by user
    let userId = null;
    try {
      const meta = await ScyllaDb.getItem(table, {
        pk: `meta_${reference}`,
        sk: 'meta'
      });
      if (meta && meta.userId) {
        userId = meta.userId;
      }
    } catch (e) {
      console.warn('[Server] Could not fetch meta record:', e.message);
    }

    // Query all records by reference using GSI1
    // Also try querying by user if we have userId
    let items = [];
    
    // Method 1: Query by GSI1 (ppk = reference)
    try {
      const gsiItems = await ScyllaDb.query(
        table,
        'ppk = :ppk',
        { ':ppk': reference },
        { IndexName: 'GSI1' }
      );
      items = gsiItems;
      console.log(`[Server] GSI1 query returned ${items.length} items for reference ${reference}`);
    } catch (gsiError) {
      console.warn('[Server] GSI1 query failed:', gsiError.message);
    }

    // Method 2: If we have userId, also query by user and filter by reference
    if (userId && items.length === 0) {
      try {
        const userItems = await ScyllaDb.query(
          table,
          'pk = :pk',
          { ':pk': `user_${userId}` }
        );
        // Filter by reference
        const filteredItems = userItems.filter(item => 
          item.ppk === reference || item.reference === reference
        );
        items = filteredItems;
        console.log(`[Server] User query returned ${userItems.length} items, ${filteredItems.length} match reference ${reference}`);
      } catch (userError) {
        console.warn('[Server] User query failed:', userError.message);
      }
    }

    // Method 3: Fall back to scan if both methods failed
    if (items.length === 0) {
      try {
        console.warn('[Server] Falling back to scan');
        const allItems = await ScyllaDb.scan(table, { Limit: 1000 });
        items = allItems.filter(item => 
          item.ppk === reference || item.reference === reference
        );
        console.log(`[Server] Scan returned ${items.length} items for reference ${reference}`);
      } catch (scanError) {
        console.error('[Server] Scan failed:', scanError.message);
      }
    }

    // Debug: Log all item types found
    const itemTypes = items.map(item => item.type);
    console.log(`[Server] Item types found: ${JSON.stringify(itemTypes)}`);

    // Filter to only webhook_event records
    const webhookEvents = items
      .filter(item => {
        const isWebhook = item.type === 'webhook_event';
        if (!isWebhook) {
          console.log(`[Server] Skipping item with type: ${item.type}, pk: ${item.pk}, sk: ${item.sk}`);
        }
        return isWebhook;
      })
      .sort((a, b) => {
        // Sort by created_at descending (newest first)
        const dateA = a.created_at ? new Date(a.created_at).getTime() : 0;
        const dateB = b.created_at ? new Date(b.created_at).getTime() : 0;
        return dateB - dateA;
      })
      .map(item => {
        // Handle payload - it might be stored as an object or string
        let payload = item.payload || {};
        if (typeof payload === 'string') {
          try {
            payload = JSON.parse(payload);
          } catch (e) {
            console.warn('[Server] Failed to parse payload as JSON:', e.message);
            payload = {};
          }
        }

        return {
          reference: item.reference,
          event: item.event,
          payload: payload,
          receivedAt: item.receivedAt || item.created_at,
          createdAt: item.created_at,
          userId: item.userId || null,
          pk: item.pk, // Include for debugging
          sk: item.sk  // Include for debugging
        };
      });

    console.log(`[Server] Found ${webhookEvents.length} webhook events for reference ${reference}`);

    res.json({
      reference,
      count: webhookEvents.length,
      webhooks: webhookEvents,
      source: 'database',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('[Server] Get webhook payloads error:', error);
    
    let errorMessage = 'Failed to fetch webhook payloads';
    let statusCode = 500;
    
    if (error.message) {
      errorMessage = error.message;
    }
    
    res.status(statusCode).json({ 
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? {
        type: error.name,
        message: error.message,
        stack: error.stack
      } : undefined,
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * Get KYC status by reference (from database)
 * Optional query parameter: ?from_api=true to get status directly from ShuftiPro API
 */
app.get('/kyc/shufti/status/:reference', async (req, res) => {
  try {
    const reference = req.params.reference;
    const fromApi = req.query.from_api === 'true' || req.query.from_api === '1';

    // If from_api is requested, get status directly from ShuftiPro API
    if (fromApi) {
      try {
        const apiStatus = await ShuftiProKyc.getStatusFromShuftiPro(reference);
        
        return res.json({
          reference,
          status: apiStatus.event || apiStatus.status || 'unknown',
          source: 'shuftipro_api',
          data: apiStatus,
          timestamp: new Date().toISOString()
        });
      } catch (error) {
        console.error('[Server] Get status from API error:', error);
        
        // If API call fails, fall back to database if it's not a 404
        if (error.message && error.message.includes('not found')) {
          return res.status(404).json({ 
            error: 'Reference not found in ShuftiPro',
            reference 
          });
        }
        
        // For other errors, try database as fallback
        console.log('[Server] Falling back to database after API error');
      }
    }

    // Get status from database (default behavior)
    const record = await ShuftiProKyc.getRecordByReference(reference);
    console.log("All data ")
    console.log(record);
    
    if (!record.meta) {
      return res.status(404).json({ error: 'Reference not found' });
    }

    res.json({
      reference,
      status: record.meta.status,
      lastEvent: record.meta.lastEvent,
      lastEventAt: record.meta.lastEventAt,
      userId: record.meta.userId,
      verificationUrl: record.meta.verificationUrl,
      source: 'database'
    });
  } catch (error) {
    console.error('[Server] Get status error:', error);
    
    // Handle AggregateError (common with database connection issues)
    let errorMessage = 'Database connection error';
    if (error.name === 'AggregateError' && error.errors && error.errors.length > 0) {
      const firstError = error.errors[0];
      errorMessage = firstError?.message || firstError?.code || 'Database connection failed';
      console.error('[Server] AggregateError details:', error.errors);
    } else if (error.message) {
      errorMessage = error.message;
    } else if (error.toString) {
      errorMessage = error.toString();
    }
    
    // Check if it's a connection error
    if (errorMessage.includes('ECONNREFUSED') || errorMessage.includes('connect') || errorMessage.includes('Unable to connect')) {
      errorMessage = 'Database is not accessible. Please ensure ScyllaDB is running.';
    }
    
    res.status(500).json({ 
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? {
        type: error.name,
        message: error.message,
        stack: error.stack
      } : undefined
    });
  }
});

/**
 * Get KYC status directly from ShuftiPro API
 * This endpoint always fetches the latest status from ShuftiPro API
 */
app.get('/kyc/shufti/status/:reference/api', async (req, res) => {
  try {
    const reference = req.params.reference;
    const apiStatus = await ShuftiProKyc.getStatusFromShuftiPro(reference);
    
    res.json({
      reference,
      status: apiStatus.event || apiStatus.status || 'unknown',
      source: 'shuftipro_api',
      data: apiStatus,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('[Server] Get status from API error:', error);
    
    let errorMessage = 'Failed to get status from ShuftiPro API';
    let statusCode = 500;
    
    if (error.message) {
      errorMessage = error.message;
      
      // Handle 404 specifically
      if (error.message.includes('not found')) {
        statusCode = 404;
      }
    }
    
    res.status(statusCode).json({ 
      error: errorMessage,
      reference: req.params.reference,
      details: process.env.NODE_ENV === 'development' ? {
        type: error.name,
        message: error.message,
        stack: error.stack
      } : undefined
    });
  }
});

/**
 * Query sessions from database with filters
 * Query Parameters:
 * - userId: Filter by user ID
 * - reference: Filter by reference ID
 * - dateFrom: Filter by date from (ISO date string)
 * - dateTo: Filter by date to (ISO date string)
 * - status: Filter by status
 * - limit: Maximum number of results (default: 100, max: 1000)
 */
app.get('/kyc/shufti/sessions', async (req, res) => {
  try {
    const filters = {
      userId: req.query.userId,
      reference: req.query.reference,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      status: req.query.status,
      limit: req.query.limit ? parseInt(req.query.limit, 10) : 1000  // Get all for client-side pagination
    };

    // Remove undefined values
    Object.keys(filters).forEach(key => {
      if (filters[key] === undefined || filters[key] === '') {
        delete filters[key];
      }
    });

    // Get all sessions - client will handle pagination
    const allSessions = await ShuftiProKyc.querySessions(filters);
    const totalCount = allSessions.length;

    res.json({
      count: totalCount,
      sessions: allSessions,  // Return all sessions for client-side pagination
      filters: Object.keys(filters).length > 0 ? filters : 'none',
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('[Server] Query sessions error:', error);
    
    let errorMessage = 'Failed to query sessions';
    let statusCode = 500;
    
    if (error.message) {
      errorMessage = error.message;
      
      // Handle validation errors
      if (error.message.includes('Invalid') || error.message.includes('format')) {
        statusCode = 400;
      }
    }
    
    res.status(statusCode).json({ 
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? {
        type: error.name,
        message: error.message,
        stack: error.stack
      } : undefined,
      timestamp: new Date().toISOString()
    });
  }
});


/**
 * Test webhook endpoint - logs everything for debugging
 */
app.post('/kyc/shufti/webhook/test', express.raw({ type: 'application/json' }), async (req, res) => {
  try {
    const rawBodyString = req.body.toString('utf8');
    const signatureHeader = 
      req.headers['x-signature'] || 
      req.headers['signature'] ||
      req.headers['x-shufti-signature'] ||
      '';

    console.log('\n========== WEBHOOK TEST DEBUG ==========');
    console.log('All Headers:', JSON.stringify(req.headers, null, 2));
    console.log('Raw Body:', rawBodyString);
    console.log('Signature Header:', signatureHeader);
    console.log('Body Length:', rawBodyString.length);
    console.log('========================================\n');

    // Try different signature methods
    const crypto = require('crypto');
    const CLIENT_ID = process.env.SHUFTI_CLIENT_ID;
    const SECRET_KEY = process.env.SHUFTI_SECRET_KEY;

    const tests = [
      { name: 'SECRET_KEY only', key: SECRET_KEY },
      { name: 'CLIENT_ID:SECRET_KEY', key: `${CLIENT_ID}:${SECRET_KEY}` },
      { name: 'Base64(CLIENT_ID:SECRET_KEY)', key: Buffer.from(`${CLIENT_ID}:${SECRET_KEY}`).toString('base64') },
    ];

    console.log('Signature Tests:');
    tests.forEach(test => {
      const computed = crypto.createHmac('sha256', test.key).update(rawBodyString).digest('hex');
      const match = computed === signatureHeader;
      console.log(`  ${match ? '✅' : '❌'} ${test.name}:`, computed);
    });

    res.json({
      ok: true,
      message: 'Test webhook received - check console for details',
      signatureReceived: signatureHeader,
      bodyLength: rawBodyString.length
    });
  } catch (error) {
    console.error('Test webhook error:', error);
    res.status(500).json({ ok: false, error: error.message });
  }
});

/**
 * Manual signature test endpoint
 */

app.post('/kyc/test/signature', express.json(), async (req, res) => {
  try {
    const crypto = require('crypto');
    const SECRET_KEY = process.env.SHUFTI_SECRET_KEY;

    const { body, signature } = req.body;

    if (!body || !signature) {
      return res.status(400).json({ ok: false, error: "body or signature missing" });
    }

    const bodyString = JSON.stringify(body);

    // Step 1: SHA256 hash of secret key
    const hashedSecret = crypto.createHash('sha256').update(SECRET_KEY).digest('hex');

    // Step 2: SHA256 of (body + hashedSecret)
    const calculatedSignature = crypto.createHash('sha256')
      .update(bodyString + hashedSecret)
      .digest('hex');

    // Step 3: Compare received signature with calculated
    const valid = signature === calculatedSignature;

    res.json({
      ok: valid,
      body,
      receivedSignature: signature,
      calculatedSignature,
      message: valid ? "Signature is valid ✅" : "Invalid signature ❌"
    });

  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

/**
 * Check if user is validated
 */
app.get('/kyc/shufti/user/:userId/validated', async (req, res) => {
  try {
    const userId = req.params.userId;
    const isValidated = await ShuftiProKyc.isUserValidated(userId);
    
    res.json({
      userId,
      isValidated,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('[Server] Check validated error:', error);
    
    // Handle AggregateError (common with database connection issues)
    let errorMessage = 'Database connection error';
    if (error.name === 'AggregateError' && error.errors && error.errors.length > 0) {
      const firstError = error.errors[0];
      errorMessage = firstError?.message || firstError?.code || 'Database connection failed';
      console.error('[Server] AggregateError details:', error.errors);
    } else if (error.message) {
      errorMessage = error.message;
    } else if (error.toString) {
      errorMessage = error.toString();
    }
    
    // Check if it's a connection error
    if (errorMessage.includes('ECONNREFUSED') || errorMessage.includes('connect') || errorMessage.includes('Unable to connect')) {
      errorMessage = 'Database is not accessible. Please ensure ScyllaDB is running.';
    }
    
    res.status(500).json({ 
      error: errorMessage,
      details: process.env.NODE_ENV === 'development' ? {
        type: error.name,
        message: error.message,
        stack: error.stack
      } : undefined
    });
  }
});

/**
 * Manually update verification status (for testing)
 * WARNING: Only use in development/testing environments
 */
app.put('/kyc/shufti/status/:reference', async (req, res) => {
  try {
    // Only allow in development
    if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({ 
        error: 'This endpoint is disabled in production' 
      });
    }

    const reference = req.params.reference;
    const newStatus = req.body.status || req.body.newStatus;

    if (!newStatus) {
      return res.status(400).json({ 
        error: 'Missing required field: status or newStatus' 
      });
    }

    const validStatuses = [
      'request.pending',
      'request.received',
      'verification.pending',
      'verification.accepted',
      'verification.declined',
      'request.timeout',
      'verification.timeout',
      'verification.cancelled'
    ];

    if (!validStatuses.includes(newStatus)) {
      return res.status(400).json({ 
        error: `Invalid status. Valid statuses: ${validStatuses.join(', ')}` 
      });
    }

    const result = await ShuftiProKyc.updateRecordStatus(reference, newStatus);

    if (result) {
      res.json({
        success: true,
        reference,
        newStatus,
        message: `Status updated to ${newStatus}`,
        timestamp: new Date().toISOString()
      });
    } else {
      res.status(404).json({
        success: false,
        error: 'Meta record not found for this reference'
      });
    }
  } catch (error) {
    console.error('[Server] Update status error:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * Redirect endpoint - User is redirected here by ShuftiPro after verification
 * ShuftiPro redirects with query params: reference, event
 */
app.get('/kyc/status', async (req, res) => {
  try {
    const reference = req.query.reference;
    const event = req.query.event;
    const verificationResult = req.query.verification_result; // "1" = accepted, "0" = declined
    
    if (!reference) {
      // No reference - show generic status page
      return res.send(`
        <!DOCTYPE html>
        <html lang="en">
        <head>
          <meta charset="UTF-8">
          <meta name="viewport" content="width=device-width, initial-scale=1.0">
          <title>KYC Verification Status</title>
          <style>
            * { margin: 0; padding: 0; box-sizing: border-box; }
            body {
              font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
              background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
              min-height: 100vh;
              display: flex;
              align-items: center;
              justify-content: center;
              padding: 20px;
            }
            .card {
              background: white;
              border-radius: 16px;
              padding: 40px;
              max-width: 500px;
              width: 100%;
              box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
              text-align: center;
            }
            h1 { color: #333; margin-bottom: 20px; }
            p { color: #666; line-height: 1.6; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>🔍 Verification Status</h1>
            <p>No verification reference provided. Please check your verification link.</p>
          </div>
        </body>
        </html>
      `);
    }

    // Get verification record from database
    let record = null;
    let statusInfo = null;
    
    try {
      record = await ShuftiProKyc.getRecordByReference(reference);
      statusInfo = record.meta;
    } catch (error) {
      console.error('[Server] Error fetching record:', error);
    }

    // Determine status from event or database
    const status = event || statusInfo?.status || 'unknown';
    const isAccepted = verificationResult === '1' || status === 'verification.accepted';
    const isDeclined = verificationResult === '0' || status === 'verification.declined';
    const isPending = status.includes('pending') || status.includes('under_review');
    const isTimeout = status.includes('timeout');
    const isCancelled = status === 'verification.cancelled';

    // Get user info if available
    const userId = statusInfo?.userId || 'Unknown';
    const userEmail = statusInfo?.userEmail || 'Unknown';

    // Build status HTML
    let statusIcon = '⏳';
    let statusTitle = 'Verification Pending';
    let statusMessage = 'Your verification is being processed.';
    let statusColor = '#f59e0b';

    if (isAccepted) {
      statusIcon = '✅';
      statusTitle = 'Verification Successful';
      statusMessage = 'Congratulations! Your identity has been verified successfully.';
      statusColor = '#10b981';
    } else if (isDeclined) {
      statusIcon = '❌';
      statusTitle = 'Verification Declined';
      statusMessage = 'Your verification was declined. Please check the requirements and try again.';
      statusColor = '#ef4444';
    } else if (isTimeout) {
      statusIcon = '⏱️';
      statusTitle = 'Verification Timeout';
      statusMessage = 'Your verification session has expired. Please start a new verification.';
      statusColor = '#f59e0b';
    } else if (isCancelled) {
      statusIcon = '🚫';
      statusTitle = 'Verification Cancelled';
      statusMessage = 'Your verification was cancelled. You can start a new verification anytime.';
      statusColor = '#6b7280';
    }

    res.send(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>KYC Verification Status</title>
        <style>
          * { margin: 0; padding: 0; box-sizing: border-box; }
          body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            min-height: 100vh;
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 20px;
          }
          .card {
            background: white;
            border-radius: 16px;
            padding: 40px;
            max-width: 600px;
            width: 100%;
            box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
          }
          .status-icon {
            font-size: 64px;
            text-align: center;
            margin-bottom: 20px;
          }
          h1 {
            color: #333;
            margin-bottom: 10px;
            text-align: center;
            font-size: 28px;
          }
          .status-message {
            color: #666;
            text-align: center;
            margin-bottom: 30px;
            line-height: 1.6;
            font-size: 16px;
          }
          .info-grid {
            background: #f8f9fa;
            border-radius: 8px;
            padding: 20px;
            margin-bottom: 20px;
          }
          .info-item {
            padding: 12px 0;
            border-bottom: 1px solid #e0e0e0;
          }
          .info-item:last-child {
            border-bottom: none;
          }
          .info-label {
            font-weight: 600;
            color: #667eea;
            display: inline-block;
            min-width: 120px;
          }
          .info-value {
            color: #333;
          }
          .status-badge {
            display: inline-block;
            padding: 6px 12px;
            border-radius: 20px;
            font-size: 14px;
            font-weight: 500;
            background: ${statusColor}20;
            color: ${statusColor};
            border: 1px solid ${statusColor}40;
          }
          .actions {
            text-align: center;
            margin-top: 30px;
          }
          .btn {
            display: inline-block;
            padding: 12px 24px;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            text-decoration: none;
            border-radius: 8px;
            font-weight: 500;
            transition: transform 0.2s;
          }
          .btn:hover {
            transform: translateY(-2px);
          }
        </style>
      </head>
      <body>
        <div class="card">
          <div class="status-icon">${statusIcon}</div>
          <h1>${statusTitle}</h1>
          <p class="status-message">${statusMessage}</p>
          
          <div class="info-grid">
            <div class="info-item">
              <span class="info-label">Status:</span>
              <span class="status-badge">${status}</span>
            </div>
            <div class="info-item">
              <span class="info-label">Reference:</span>
              <span class="info-value">${reference}</span>
            </div>
            <div class="info-item">
              <span class="info-label">User ID:</span>
              <span class="info-value">${userId}</span>
            </div>
            <div class="info-item">
              <span class="info-label">Email:</span>
              <span class="info-value">${userEmail}</span>
            </div>
            ${event ? `<div class="info-item">
              <span class="info-label">Event:</span>
              <span class="info-value">${event}</span>
            </div>` : ''}
          </div>

          <div class="actions">
            <a href="/kyc-iframe.html" class="btn">Start New Verification</a>
          </div>
        </div>
      </body>
      </html>
    `);
  } catch (error) {
    console.error('[Server] Redirect handler error:', error);
    res.status(500).send(`
      <!DOCTYPE html>
      <html lang="en">
      <head>
        <meta charset="UTF-8">
        <title>Error</title>
        <style>
          body {
            font-family: sans-serif;
            display: flex;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            background: #f5f5f5;
          }
          .error { color: #ef4444; }
        </style>
      </head>
      <body>
        <div class="error">An error occurred: ${error.message}</div>
      </body>
      </html>
    `);
  }
});

/**
 * KYC Container - Middle layer iframe that loads ShuftiPro
 * Query params: ?url=https://app.shuftipro.com/...
 */
app.get('/kyc/container', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'kyc-container.html'));
});

/**
 * KYC Success - Success page that dispatches DONE event to parent
 * Query params: ?reference=xxx&event=yyy&status=zzz
 */
app.get('/kyc/success', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'kyc-success.html'));
});

/**
 * KYC Redirect handler - Serves redirect page that communicates with parent window
 * This is the page ShuftiPro redirects to after verification
 */
app.get('/kyc/redirect', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'kyc-redirect.html'));
});

/**
 * KYC Completion page - Shows verification result
 * Query params: ?status=success|declined|timeout|cancelled
 */
app.get('/kyc/complete', (req, res) => {
  const status = req.query.status || 'unknown';
  
  let statusConfig = {
    icon: '⏳',
    title: 'Verification Status',
    message: 'Your verification status is being processed.',
    color: '#f59e0b',
    bgColor: '#fef3c7'
  };

  if (status === 'success') {
    statusConfig = {
      icon: '✅',
      title: 'Verification Successful',
      message: 'Congratulations! Your identity has been verified successfully.',
      color: '#10b981',
      bgColor: '#d1fae5'
    };
  } else if (status === 'declined') {
    statusConfig = {
      icon: '❌',
      title: 'Verification Declined',
      message: 'Your verification was declined. Please check the requirements and try again.',
      color: '#ef4444',
      bgColor: '#fee2e2'
    };
  } else if (status === 'timeout') {
    statusConfig = {
      icon: '⏱️',
      title: 'Verification Timeout',
      message: 'Your verification session has expired. Please start a new verification.',
      color: '#f59e0b',
      bgColor: '#fef3c7'
    };
  } else if (status === 'cancelled') {
    statusConfig = {
      icon: '🚫',
      title: 'Verification Cancelled',
      message: 'Your verification was cancelled. You can start a new verification anytime.',
      color: '#6b7280',
      bgColor: '#f3f4f6'
    };
  } else if (status === 'pending') {
    statusConfig = {
      icon: '⏳',
      title: 'Verification Pending',
      message: 'Your verification is still in progress. Please check back later or complete the verification.',
      color: '#f59e0b',
      bgColor: '#fef3c7'
    };
  }

  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>KYC Verification - ${statusConfig.title}</title>
        <style>
            * {
                margin: 0;
                padding: 0;
                box-sizing: border-box;
            }
            body {
                font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, sans-serif;
                background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
                min-height: 100vh;
                display: flex;
                align-items: center;
                justify-content: center;
                padding: 20px;
            }
            .card {
                background: white;
                border-radius: 16px;
                padding: 40px;
                max-width: 500px;
                width: 100%;
                box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
                text-align: center;
            }
            .icon {
                font-size: 64px;
                margin-bottom: 20px;
            }
            h1 {
                color: #333;
                margin-bottom: 15px;
                font-size: 28px;
            }
            .message {
                color: #666;
                line-height: 1.6;
                margin-bottom: 30px;
                font-size: 16px;
            }
            .status-badge {
                display: inline-block;
                padding: 8px 16px;
                border-radius: 20px;
                font-size: 14px;
                font-weight: 600;
                margin-bottom: 20px;
                background: ${statusConfig.bgColor};
                color: ${statusConfig.color};
            }
            .button {
                display: inline-block;
                padding: 12px 24px;
                background: #667eea;
                color: white;
                text-decoration: none;
                border-radius: 8px;
                font-weight: 600;
                transition: background 0.3s;
            }
            .button:hover {
                background: #5568d3;
            }
            .button-secondary {
                background: #6c757d;
                margin-left: 10px;
            }
            .button-secondary:hover {
                background: #5a6268;
            }
        </style>
    </head>
    <body>
        <div class="card">
            <div class="icon">${statusConfig.icon}</div>
            <div class="status-badge">${status.toUpperCase()}</div>
            <h1>${statusConfig.title}</h1>
            <p class="message">${statusConfig.message}</p>
            <div>
                <a href="/" class="button">Go to Dashboard</a>
                ${status === 'declined' || status === 'timeout' || status === 'cancelled' ? 
                  '<a href="/kyc-iframe.html" class="button button-secondary">Try Again</a>' : ''}
            </div>
        </div>
    </body>
    </html>
  `);
});

/**
 * Initialize application
 */
async function initialize() {
  try {
    console.log('[Server] Initializing ShuftiPro KYC application...');

    // Configure ScyllaDB
    console.log('[Server] Configuring ScyllaDB...');
    await ScyllaDb.loadTableConfigs(path.join(__dirname, 'configs', 'tableSchemas.js'));
    
    // Check if table exists, create if not
    try {
      const tables = await ScyllaDb.listTables();
      if (!tables.includes(config.shufti.table)) {
        console.log(`[Server] Creating table: ${config.shufti.table}`);
        await ScyllaDb.createTable(tableSchemas.kyc_shufti);
        console.log('[Server] Table created successfully');
      } else {
        console.log(`[Server] Table ${config.shufti.table} already exists`);
      }
    } catch (error) {
      console.error('[Server] Table setup error:', error.message);
      console.log('[Server] Continuing without table verification...');
    }

    // Handle ngrok - use existing URL or start new tunnel
    const existingNgrokUrl = config.ngrok.url || process.env.NGROK_URL || process.env.SHUFTI_CALLBACK_URL?.replace('/kyc/shufti/webhook', '');
    
    if (existingNgrokUrl && existingNgrokUrl.includes('ngrok')) {
      // Use existing ngrok URL
      ngrokUrl = existingNgrokUrl;
      console.log(`[Server] Using existing ngrok URL: ${ngrokUrl}`);
      
      // Update callback URL if not set
      if (!config.shufti.callbackUrl || config.shufti.callbackUrl.includes('your-ngrok-url')) {
        config.shufti.callbackUrl = `${ngrokUrl}/kyc/shufti/webhook`;
        console.log(`[Server] Updated callback URL: ${config.shufti.callbackUrl}`);
      }
      
      // Update redirect URL if not set or using default
      if (!config.shufti.redirectUrl || config.shufti.redirectUrl.includes('your-app.com')) {
        config.shufti.redirectUrl = `${ngrokUrl}/kyc/status`;
        console.log(`[Server] Updated redirect URL: ${config.shufti.redirectUrl}`);
      }
    } else if (config.ngrok.authtoken) {
      // Start new ngrok tunnel
      console.log('[Server] Starting ngrok tunnel...');
      try {
        // Set authtoken first
        await ngrok.authtoken(config.ngrok.authtoken);
        
        // Connect with proper format
        ngrokUrl = await ngrok.connect({
          addr: PORT,
          proto: 'http'
        });
        
        ngrokStartedByApp = true; // Mark that we started this tunnel
        console.log(`[Server] ngrok tunnel started: ${ngrokUrl}`);
        
        // Update callback URL if not set
        if (!config.shufti.callbackUrl || config.shufti.callbackUrl.includes('your-ngrok-url')) {
          config.shufti.callbackUrl = `${ngrokUrl}/kyc/shufti/webhook`;
          console.log(`[Server] Updated callback URL: ${config.shufti.callbackUrl}`);
        }
        
        // Update redirect URL if not set or using default
        if (!config.shufti.redirectUrl || config.shufti.redirectUrl.includes('your-app.com')) {
          config.shufti.redirectUrl = `${ngrokUrl}/kyc/status`;
          console.log(`[Server] Updated redirect URL: ${config.shufti.redirectUrl}`);
        }
      } catch (ngrokError) {
        console.error('[Server] ngrok tunnel error:', ngrokError.message);
        console.log('[Server] Continuing without ngrok tunnel...');
        console.log('[Server] You can set NGROK_URL in .env to use an existing tunnel');
        ngrokUrl = null;
      }
    } else {
      console.log('[Server] No ngrok token or URL provided, skipping tunnel setup');
      console.log('[Server] Set NGROK_URL in .env to use an existing tunnel');
      
      // For local development without ngrok, use localhost
      if (!config.shufti.redirectUrl || config.shufti.redirectUrl.includes('your-app.com')) {
        config.shufti.redirectUrl = `http://localhost:${PORT}/kyc/status`;
        console.log(`[Server] Using local redirect URL: ${config.shufti.redirectUrl}`);
        console.log('[Server] Note: This will only work if ShuftiPro can access localhost (unlikely).');
        console.log('[Server] For production, use ngrok or set SHUFTI_REDIRECT_URL in .env');
      }
    }

    // Configure ShuftiProKyc
    console.log('[Server] Configuring ShuftiProKyc...');
    ShuftiProKyc.configure({
      CLIENT_ID: config.shufti.clientId,
      SECRET_KEY: config.shufti.secretKey,
      API_URL: config.shufti.apiUrl,
      CALLBACK_URL: config.shufti.callbackUrl,
      REDIRECT_URL: config.shufti.redirectUrl,
      TABLE: config.shufti.table,
      PER_MINUTE_LIMIT: config.shufti.perMinuteLimit
    });

    // Log startup
    Logger.writeLog({
      flag: 'startup',
      action: 'Application started',
      message: 'ShuftiPro KYC application started successfully',
      data: { time: Date.now() }
    });

    console.log('[Server] Initialization complete');
  } catch (error) {
    console.error('[Server] Initialization error:', error);
    throw error;
  }
}

/**
 * Start server
 */
async function start() {
  try {
    await initialize();

    app.listen(PORT, () => {
      console.log(`🚀 ShuftiPro KYC Server Running`);
      console.log(`Local:    http://localhost:${PORT}`);
      if (ngrokUrl) {
        console.log(`ngrok:    ${ngrokUrl}`);
        console.log(`Webhook:  ${ngrokUrl}/kyc/shufti/webhook`);
        console.log(`Redirect: ${ngrokUrl}/kyc/status`);
      }
    
    });
  } catch (error) {
    console.error('[Server] Failed to start:', error);
    process.exit(1);
  }
}

// Handle graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n[Server] Shutting down gracefully...');
  
  Logger.writeLog({
    flag: 'shutdown',
    action: 'Application shutdown',
    message: 'ShuftiPro KYC application shutting down',
    critical: true,
    data: { time: Date.now() }
  });

  // Only disconnect ngrok if we started it ourselves
  if (ngrokUrl && ngrokStartedByApp) {
    try {
      await ngrok.disconnect();
      await ngrok.kill();
      console.log('[Server] ngrok tunnel closed');
    } catch (error) {
      console.error('[Server] Error closing ngrok:', error.message);
    }
  }

  process.exit(0);
});

// Start the server
if (require.main === module) {
  start();
}

module.exports = app;

