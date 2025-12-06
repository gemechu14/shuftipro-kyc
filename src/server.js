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

const app = express();
const PORT = config.port;

// Track ngrok URL and whether we started it
let ngrokUrl = null;
let ngrokStartedByApp = false;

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

// Serve static files
app.use(express.static(path.join(__dirname, 'public')));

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
      verificationMode: { value: req.body.verificationMode, type: 'string', default: 'image_only' }
    });

    const documentConfig = req.body.documentConfig || {};

    // Create session
    const result = await ShuftiProKyc.createVerificationSession({
      userId: validated.userId,
      userEmail: validated.userEmail,
      appLocale: validated.appLocale,
      userCountry: validated.userCountry,
      verificationMode: validated.verificationMode,
      documentConfig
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
    const signatureHeader = 
      req.headers['x-signature'] || 
      req.headers['signature'] ||
      req.headers['x-shufti-signature'] ||
      '';

    if (!signatureHeader) {
      console.error('[Server] No signature header found in webhook');
      return res.status(403).json({ ok: false, error: 'Missing signature' });
    }

    // Handle webhook
    const result = await ShuftiProKyc.handleWebhook({
      rawBodyString,
      signatureHeader
    });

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
 * Get KYC status by reference
 */
app.get('/kyc/shufti/status/:reference', async (req, res) => {
  try {
    const reference = req.params.reference;
    const record = await ShuftiProKyc.getRecordByReference(reference);
    
    if (!record.meta) {
      return res.status(404).json({ error: 'Reference not found' });
    }

    res.json({
      reference,
      status: record.meta.status,
      lastEvent: record.meta.lastEvent,
      lastEventAt: record.meta.lastEventAt,
      userId: record.meta.userId,
      verificationUrl: record.meta.verificationUrl
    });
  } catch (error) {
    console.error('[Server] Get status error:', error);
    res.status(500).json({ error: error.message });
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

