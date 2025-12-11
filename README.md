# ShuftiPro KYC Integration

Complete KYC (Know Your Customer) verification integration with ShuftiPro API, featuring ScyllaDB persistence, webhook handling, and session management.

## Features

- ✅ **Complete ShuftiPro Integration** - Document verification + Facial biometrics
- 🗄️ **ScyllaDB Storage** - Timeline-based event tracking with GSI support
- 🔄 **Session Management** - Smart reuse of active and validated sessions
- 🔐 **Webhook Verification** - HMAC-SHA256 signature validation
- 🚦 **Rate Limiting** - Configurable per-minute request limits
- 📊 **Comprehensive Logging** - Structured logging with PCI compliance support
- 🌍 **240+ Countries Supported** - Full global coverage (all available)
- 🗣️ **102 Languages Supported** - Multilingual verification UI (all available)
- 🧪 **Fully Tested** - Jest tests + self-contained test harness

## Architecture

```
┌─────────────┐         ┌──────────────┐         ┌─────────────┐
│   Frontend  │────────>│   Express    │────────>│  ShuftiPro  │
│   (iframe)  │<────────│   Server     │<────────│     API     │
└─────────────┘         └──────────────┘         └─────────────┘
                              │
                              │
                              v
                        ┌──────────────┐
                        │   ScyllaDB   │
                        │  (Alternator)│
                        └──────────────┘
```

## Installation

### Prerequisites

- Node.js 18+ 
- ScyllaDB with Alternator endpoint
- ShuftiPro account (Client ID + Secret Key)
- ngrok authtoken (for webhook testing)

### Setup

1. **Clone and install dependencies:**

```bash
npm install
```

2. **Configure environment variables:**

**⚠️ Important:** Choose the right template to avoid cross-origin issues.

```bash
# For local development (no webhooks, free testing)
cp env.local.example .env

# For ngrok testing (with webhooks, costs $1/test)
cp env.ngrok.example .env

# For production deployment
cp env.production.example .env
```

**Key Rule:** Access parent page and redirect URLs on the **same domain**!

Required variables:
- `SHUFTI_CLIENT_ID` - Your ShuftiPro client ID
- `SHUFTI_SECRET_KEY` - Your ShuftiPro secret key
- `SHUFTI_REDIRECT_URL` - Must match your access URL domain
- `SHUFTI_CALLBACK_URL` - Must match your access URL domain
- `NGROK_AUTHTOKEN` - Your ngrok authtoken (if using ngrok)
- `SCYLLA_CONTACT_POINTS` - ScyllaDB endpoints
- `SCYLLA_ACCESS_KEY` - ScyllaDB access key
- `SCYLLA_ACCESS_PASSWORD` - ScyllaDB password

**See [DEPLOYMENT_GUIDE.md](DEPLOYMENT_GUIDE.md) for complete setup instructions.**

3. **Start ScyllaDB:**

Ensure ScyllaDB is running with Alternator endpoint on port 8000:

```bash
# Example using Docker
docker run --name scylladb -p 9042:9042 -p 8000:8000 scylladb/scylla \
  --alternator-port=8000 --alternator-write-isolation=always
```

4. **Start the server:**

```bash
npm start
```

The server will:
- Initialize ScyllaDB connection
- Create the `kyc_shufti` table if it doesn't exist
- Start ngrok tunnel
- Configure ShuftiProKyc class
- Listen on port 3000 (or PORT from .env)

## API Documentation

### 1. Create KYC Session

**Endpoint:** `POST /kyc/shufti/session`

**Request Body:**
```json
{
  "userId": "user_12345",
  "userEmail": "user@example.com",
  "appLocale": "en-US",
  "userCountry": "US",
  "verificationMode": "image_only"
}
```

**Response:**
```json
{
  "reference": "ref-1701234567890-abc123",
  "verificationUrl": "https://shuftipro.com/verification/...",
  "alreadyValidated": false,
  "alreadyHasActive": false,
  "status": "request.pending"
}
```

**Session Reuse Logic:**

The system enforces "one session to complete" - users can only have one active session at a time:

- **Already validated**: Returns existing `verification.accepted` session (user is verified)
- **Active session exists**: Returns existing pending session < 30 min old (complete this first)
- **Terminal sessions only**: Skips timeout/declined/cancelled sessions and creates new one
- **No sessions**: Creates new session

This prevents multiple concurrent verifications while allowing new attempts after failures/timeouts.

### 2. Webhook Callback

**Endpoint:** `POST /kyc/shufti/webhook`

**Headers:**
- `signature` or `x-signature`: HMAC-SHA256 signature

**Request Body:**
```json
{
  "reference": "ref-1701234567890-abc123",
  "event": "verification.accepted"
}
```

**Response:**
```json
{
  "ok": true,
  "reference": "ref-1701234567890-abc123",
  "event": "verification.accepted"
}
```

**Events:**
- `request.pending` - Session created
- `verification.accepted` - User verified successfully
- `verification.declined` - Verification failed
- `verification.cancelled` - User cancelled
- `request.timeout` - Session expired

### 3. Get KYC Status

**Endpoint:** `GET /kyc/shufti/status/:reference`

**Query Parameters:**
- `from_api` (optional): Set to `true` or `1` to get status directly from ShuftiPro API instead of database

**Response (from database - default):**
```json
{
  "reference": "ref-1701234567890-abc123",
  "status": "verification.accepted",
  "lastEvent": "verification.accepted",
  "lastEventAt": "2024-01-01T12:00:00.000Z",
  "userId": "user_12345",
  "verificationUrl": "https://...",
  "source": "database"
}
```

**Response (from API - when `?from_api=true`):**
```json
{
  "reference": "ref-1701234567890-abc123",
  "status": "verification.accepted",
  "source": "shuftipro_api",
  "data": { /* Full response from ShuftiPro API */ },
  "timestamp": "2024-01-01T12:00:00.000Z"
}
```

**Alternative Endpoint (always from API):**
`GET /kyc/shufti/status/:reference/api`

This endpoint always fetches the latest status directly from ShuftiPro API, bypassing the database.

### 4. Check User Validated

**Endpoint:** `GET /kyc/shufti/user/:userId/validated`

**Response:**
```json
{
  "userId": "user_12345",
  "isValidated": true,
  "timestamp": "2024-01-01T12:00:00.000Z"
}
```

### 5. Query Sessions

**Endpoint:** `GET /kyc/shufti/sessions`

**Query Parameters:**
- `userId` (optional): Filter by user ID
- `reference` (optional): Filter by reference ID
- `dateFrom` (optional): Filter by date from (ISO date string, e.g., `2024-01-01T00:00:00.000Z`)
- `dateTo` (optional): Filter by date to (ISO date string, e.g., `2024-01-31T23:59:59.999Z`)
- `status` (optional): Filter by status (e.g., `verification.accepted`, `verification.declined`)
- `limit` (optional): Maximum number of results (default: 100, max: 1000)

**Examples:**
```bash
# Get all sessions for a user
GET /kyc/shufti/sessions?userId=user_12345

# Get sessions by reference
GET /kyc/shufti/sessions?reference=ref-1701234567890-abc123

# Get accepted verifications in date range
GET /kyc/shufti/sessions?status=verification.accepted&dateFrom=2024-01-01T00:00:00.000Z&dateTo=2024-01-31T23:59:59.999Z

# Get all sessions with limit
GET /kyc/shufti/sessions?limit=50

# Combine multiple filters
GET /kyc/shufti/sessions?userId=user_12345&status=verification.accepted&dateFrom=2024-01-01T00:00:00.000Z
```

**Response:**
```json
{
  "count": 2,
  "sessions": [
    {
      "reference": "ref-1701234567890-abc123",
      "userId": "user_12345",
      "userEmail": "user@example.com",
      "created_at": "2024-01-01T12:00:00.000Z",
      "verificationUrl": "https://...",
      "status": "verification.accepted",
      "lastEvent": "verification.accepted",
      "lastEventAt": "2024-01-01T12:05:00.000Z",
      "appLocale": "en",
      "userCountry": "US",
      "verificationMode": "image_only",
      "verificationData": {
        "firstName": "John",
        "lastName": "Doe",
        "fullName": "John Doe",
        "country": "US",
        "documentType": "passport",
        "documentNumber": "ABC123456"
      }
    }
  ],
  "filters": {
    "userId": "user_12345",
    "status": "verification.accepted"
  },
  "timestamp": "2024-01-01T12:00:00.000Z"
}
```

**Notes:**
- Results are sorted by `created_at` descending (newest first)
- If both `userId` and `reference` are provided, `reference` takes priority
- Date filters use ISO 8601 format
- Status values match the webhook event types (see section 2)

## Database Schema

### Table: `kyc_shufti`

**Primary Keys:**
- Partition Key: `pk` (String)
- Sort Key: `sk` (String)

**GSI1 (Global Secondary Index):**
- Partition Key: `ppk` (String) - Reference ID
- Sort Key: `created_at` (String) - ISO timestamp

**Row Types:**

1. **verification_request** (User timeline)
   - `pk`: `user_{userId}`
   - `sk`: ISO timestamp
   - `ppk`: reference
   - Contains: userId, userEmail, reference, verificationUrl, requestPayload, apiResponse, etc.

2. **meta** (Reference metadata)
   - `pk`: `meta_{reference}`
   - `sk`: `meta`
   - `ppk`: reference
   - Contains: status, lastEvent, lastEventAt, userId, requestPayload, apiResponseRaw, etc.
   - **Logged to**: `logs/kyc/meta/{reference}/{date}.log`

3. **webhook_event** (User timeline)
   - `pk`: `user_{userId}`
   - `sk`: ISO timestamp
   - `ppk`: reference
   - Contains: event, payload, receivedAt
   - **Logged to**: `logs/kyc/webhook/{reference}/{date}.log`

4. **status_change** (User timeline)
   - `pk`: `user_{userId}`
   - `sk`: ISO timestamp
   - `ppk`: reference
   - Contains: oldStatus, newStatus, manual flag

5. **rate_limit** (User timeline)
   - `pk`: `user_{userId}`
   - `sk`: ISO timestamp
   - `ppk`: `rate_limit`
   - Contains: count, limit

## Frontend Integration

### HTML/JavaScript Example

```html
<!DOCTYPE html>
<html>
<body>
  <div id="kyc-container">
    <iframe id="kyc-iframe" width="100%" height="600px"></iframe>
  </div>

  <script>
    async function startKYC(userId, userEmail) {
      // Call your backend
      const response = await fetch('/kyc/shufti/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, userEmail, appLocale: 'en' })
      });

      const data = await response.json();

      if (data.alreadyValidated) {
        alert('User already verified!');
        return;
      }

      // Load iframe
      document.getElementById('kyc-iframe').src = data.verificationUrl;
    }

    // Start KYC for current user
    startKYC('user_12345', 'user@example.com');
  </script>
</body>
</html>
```

### React Example

```jsx
import { useState } from 'react';

function KYCVerification({ userId, userEmail }) {
  const [verificationUrl, setVerificationUrl] = useState('');
  const [status, setStatus] = useState('');

  const startVerification = async () => {
    const response = await fetch('/kyc/shufti/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userId, userEmail, appLocale: 'en' })
    });

    const data = await response.json();
    
    if (data.alreadyValidated) {
      setStatus('Already verified!');
    } else {
      setVerificationUrl(data.verificationUrl);
      setStatus(`Session created: ${data.status}`);
    }
  };

  return (
    <div>
      <button onClick={startVerification}>Start KYC</button>
      <p>{status}</p>
      {verificationUrl && (
        <iframe src={verificationUrl} width="100%" height="600px" />
      )}
    </div>
  );
}
```

### Redirect Handler and Parent Communication

After KYC verification completes, ShuftiPro redirects to `REDIRECT_URL`. The redirect page communicates with the parent window via `postMessage`.

#### Setup

1. **Set redirect URL in `.env`:**
```bash
SHUFTI_REDIRECT_URL=https://your-app.com/kyc/redirect 

```

2. **Include parent handler in your app:**
```html
<script src="/kyc-parent-handler.js"></script>
<script>
  initKYCParentHandler({
    onSuccess: (data) => {
      console.log('KYC Verified!', data);
      // Navigate or update UI
    },
    onFailed: (data) => {
      console.log('KYC Failed', data);
      // Show error message
    },
    autoNavigate: true // Automatically navigate to data.route
  });
</script>
```

3. **Custom route handling:**
```javascript
initKYCParentHandler({
  onRouteChange: (route, data) => {
    // Custom navigation logic (e.g., using React Router, Vue Router)
    yourRouter.push(route);
  },
  autoNavigate: false // Disable automatic navigation
});
```

#### Message Format

The redirect page sends this message to parent:

```javascript
{
  type: 'KYC_VERIFICATION_COMPLETE',
  data: {
    reference: 'ref-xxx',
    event: 'verification.accepted',
    status: 'accepted',
    verificationResult: '1',
    route: '/kyc/complete?status=success',
    timestamp: '2024-01-01T12:00:00.000Z'
  }
}
```

#### Security

In production, validate `event.origin`:

```javascript
window.addEventListener('message', function(event) {
  // Only accept messages from your domain
  if (event.origin !== 'https://your-domain.com') return;
  
  // Process message...
});
```

## Admin Panel

Access the admin panel to query, filter, and manage KYC sessions:

```
http://localhost:3000/admin-sessions.html
```

Or with ngrok:
```
https://your-ngrok-url.ngrok-free.dev/admin-sessions.html
```

**Features:**
- Filter by userId, reference, status, date range
- View detailed session information
- Export data to JSON
- Color-coded status badges
- Real-time data refresh

For complete testing documentation, see [TESTING.md](TESTING.md).

## Testing

### Quick Start Scripts

```bash
# Seed test data (no API calls)
npm run seed

# Cleanup test data (dry run)
npm run cleanup

# Cleanup test data (actual deletion)
npm run cleanup:confirm

# Test local endpoints
npm run test:local

# Test staging endpoints
npm run test:staging

# Test production endpoints
npm run test:production

# Test all environments
npm run test:all
```

### 1. Jest Test Suite

Run comprehensive Jest tests with coverage:

```bash
npm test
```

This runs all unit tests including:
- Configuration tests
- Session creation tests
- Session reuse logic
- Webhook handling and signature verification
- Rate limiting
- Status queries
- Error handling

### 2. Self-Contained Test Harness

Run the test harness without external dependencies:

```bash
npm run test:harness
```

This runs 12 test scenarios:
1. Configuration
2. New session creation
3. Reuse active session
4. Webhook processing
5. Reuse validated session
6. Check user validated
7. Invalid webhook signature
8. Invalid JSON webhook
9. Rate limiting
10. Network error handling
11. Manual status update
12. Get record by reference

**Note:** The test harness uses mocked dependencies and doesn't call the real ShuftiPro API or require a database.

## Supported Countries

**All 240+ countries are supported** as per ShuftiPro's global coverage. The system does not restrict countries - validation is handled by ShuftiPro API.

**Country codes:** ISO 3166-1 alpha-2 format (e.g., US, GB, AU, CA, FR, DE, IT, ES, BR, IN, CN, JP, KR)

Full list: [ShuftiPro Country Coverage](https://developers.shuftipro.com/docs/coverage/countries/)

## Supported Languages

**All 102 languages are supported** for end-user verification flow. The system does not restrict languages - validation is handled by ShuftiPro API.

**Language codes:** ISO 639-1 format (e.g., en, es, fr, de, pt, ar, zh, ja, ko)

Common examples:
- English: `en` | Spanish: `es` | French: `fr` | German: `de` | Portuguese: `pt`
- Arabic: `ar` | Chinese: `zh` | Japanese: `ja` | Korean: `ko` | Hindi: `hi`
- Russian: `ru` | Italian: `it` | Dutch: `nl` | Turkish: `tr` | And 90+ more...

Full list: [ShuftiPro Language Coverage](https://developers.shuftipro.com/docs/coverage/languages/)

## Utilities

The system includes comprehensive utility libraries:

### SafeUtils (`src/utils/SafeUtils.js`)
Defensive sanitizers and parsers for handling untrusted inputs:
- `sanitizeValidate()` - Schema-based validation with type coercion
- `sanitizeEmail()` - Email normalization and validation
- `sanitizeInteger()` / `sanitizeFloat()` - Safe number parsing
- `sanitizeBoolean()` - Boolean coercion with common string values
- `sanitizeUrl()` - URL validation with protocol whitelisting
- `sanitizeTextField()` - HTML tag stripping and text sanitization
- `sanitizeObject()` - Object cloning with prototype pollution protection

### ErrorHandler (`src/utils/ErrorHandler.js`)
Simple error logging and retrieval:
- `addError(message, data)` - Log errors with timestamp
- `hasErrors()` - Check for logged errors
- `getAllErrors()` - Retrieve all errors
- `clear()` - Clear error log

### DateTime (`src/utils/DateTime.js`)
Luxon-based date/time utilities (102 methods):
- `parseStringToLuxon()` - Parse date strings with format detection
- `formatDate()` - Convert dates between formats
- `parseDateToTimestamp()` - Convert to Unix timestamp
- `now()` - Current time in any timezone
- `isValidDate()` - Validate date format
- And 90+ more date/time manipulation methods

**Note:** DateTime utility requires [Luxon](https://moment.github.io/luxon/) library (included in dependencies).

## Configuration

### ShuftiProKyc Class

```javascript
const ShuftiProKyc = require('./src/ShuftiProKyc');

ShuftiProKyc.configure({
  CLIENT_ID: 'your_client_id',
  SECRET_KEY: 'your_secret_key',
  API_URL: 'https://api.shuftipro.com/',
  CALLBACK_URL: 'https://your-domain.com/kyc/shufti/webhook',
  REDIRECT_URL: 'https://your-domain.com/kyc/complete',
  TABLE: 'kyc_shufti',
  PER_MINUTE_LIMIT: 3  // Max requests per user per minute
});
```

### Rate Limiting

The system enforces rate limiting per user:
- Default: 3 requests per minute
- Configurable via `PER_MINUTE_LIMIT`
- Tracks requests in last 60 seconds
- Writes `rate_limit` row when exceeded
- Logs critical alert
- **Security:** Fails closed (denies request) if rate limit check fails
- Prevents bypassing rate limits due to database errors

## Logging

Structured logging with flag-based routing. Both database and file logs are created for comprehensive audit trails.

```javascript
Logger.writeLog({
  flag: 'kyc_session_created',
  action: 'Session created',
  message: 'KYC session created for user',
  data: { userId: 'user_123', time: Date.now() }
});
```

**KYC Flags:**

| Flag | Path | Description | Data Included |
|------|------|-------------|---------------|
| `kyc_session_created` | `kyc/session/{userId}/{date}.log` | New session created | userId, reference, email, country, verificationUrl, requestPayload, apiResponse |
| `kyc_session_reused` | `kyc/session/{userId}/{date}.log` | Existing session reused | userId, reference, status |
| `kyc_meta_created` | `kyc/meta/{reference}/{date}.log` | Meta record created | reference, userId, email, status, requestPayload, apiResponse |
| `kyc_meta_updated` | `kyc/meta/{reference}/{date}.log` | Meta record updated | reference, userId, oldStatus, newStatus, verificationData, webhookPayload |
| `kyc_webhook_received` | `kyc/webhook/{reference}/{date}.log` | Webhook processed | reference, event, userId, email, country, verificationData, payload |
| `kyc_rate_limit` | `kyc/rate_limit/{userId}/{date}.log` | Rate limit exceeded (critical) | userId, count, limit |
| `kyc_rate_limit_error` | `kyc/errors/rate_limit/{date}.log` | Rate limit check failed (critical) | userId, error |
| `kyc_signature_invalid` | `kyc/errors/signature/{date}.log` | Invalid signature (critical) | - |
| `kyc_api_error` | `kyc/errors/api/{date}.log` | API error (critical) | error details |
| `kyc_status_updated` | `kyc/status/{reference}/{date}.log` | Manual status update | reference, oldStatus, newStatus |

**Logging Behavior:**
- All logs are written to both database (ScyllaDB) and files (local or S3)
- Critical logs also trigger Slack notifications (if configured)
- PCI-compliant logs are marked for special handling
- Enable console logging in development with `LOGGING_CONSOLE_ENABLED=1`

## Troubleshooting

### "ShuftiPro not configured" error

Ensure you call `ShuftiProKyc.configure()` before any other methods:

```javascript
ShuftiProKyc.configure({ /* config */ });
await ShuftiProKyc.createVerificationSession({ /* params */ });
```

### Webhook signature validation fails

#### Understanding "No signature method matched!" Error

When you see the warning `⚠️  No signature method matched!` with `SKIP_SIGNATURE_VERIFICATION=false`, it means the system tried multiple signature verification methods but none matched the signature sent by ShuftiPro.

**What the system tries:**

The code attempts **40+ different signature combinations**:

1. **Key Variations:**
   - `SECRET_KEY` (raw)
   - `SECRET_KEY` (base64-decoded)
   - `CLIENT_ID:SECRET_KEY` (colon-separated)
   - `Base64(CLIENT_ID:SECRET_KEY)` (base64-encoded auth string)

2. **Body Format Variations:**
   - Raw body (as received)
   - Trimmed body (whitespace removed)
   - JSON stringified (parsed and re-stringified)
   - JSON normalized (keys sorted alphabetically)

3. **Algorithm Variations:**
   - HMAC-SHA256 (hex encoding)
   - HMAC-SHA256 (base64 encoding)
   - HMAC-SHA1 (hex encoding)
   - HMAC-SHA1 (base64 encoding)
   - SHA256 hash (secret + body)
   - SHA256 hash (body + secret)

**Diagnosis Steps:**

1. **Check your credentials:**
   ```bash
   # Verify in .env file
   SHUFTI_CLIENT_ID=your_client_id
   SHUFTI_SECRET_KEY=your_secret_key
   ```
   - Ensure no extra spaces or quotes
   - Copy directly from ShuftiPro dashboard (don't modify)

2. **Check signature header:**
   - Look for `sp_signature` header in webhook logs
   - Check `logs/webhook-debug.json` for received headers
   - Verify the header is being received (not empty)

3. **Check webhook body:**
   - Ensure raw body is used (not parsed JSON)
   - Check for any body modifications (whitespace, encoding)
   - Verify body matches what ShuftiPro sent

4. **Review debug output:**
   When signature verification runs, you'll see:
   ```
   [ShuftiProKyc] Webhook signature verification:
     Raw body length: 1234
     Raw body (first 200 chars): {...}
     Received signature: abc123...
     ✗ HMAC-SHA256 (SECRET_KEY) on raw: def456...
     ✗ HMAC-SHA256 (SECRET_KEY) on trimmed: ghi789...
     ... (all methods shown)
     ⚠️  No signature method matched!
   ```

**How to Fix:**

**Option 1: Verify Credentials (Recommended)**
1. Log into ShuftiPro dashboard
2. Go to Settings → API Credentials
3. Copy `CLIENT_ID` and `SECRET_KEY` exactly (no spaces)
4. Update `.env` file:
   ```env
   SHUFTI_CLIENT_ID=X4QxUaR2g5mfZadVQ8nIlghLu7ubRdbLvpFVG7Rw3wq4M3avvY1683562425
   SHUFTI_SECRET_KEY=ufA0BCCA2Nuuuqd1cBeUBtYiH5XFo8dB
   ```
5. Restart the server

**Option 2: Check Signature Header Name**
- ShuftiPro may use different header names:
  - `sp_signature` (most common)
  - `signature`
  - `x-signature`
  - `x-shufti-signature`
- Check `logs/webhook-debug.json` to see which header contains the signature

**Option 3: Contact ShuftiPro Support**
If credentials are correct but signature still doesn't match:
1. Contact ShuftiPro support
2. Ask for their exact signature verification method:
   - Which key format? (SECRET_KEY only, or CLIENT_ID:SECRET_KEY?)
   - Which algorithm? (HMAC-SHA256, HMAC-SHA1, or other?)
   - Which encoding? (hex, base64, or other?)
   - Which body format? (raw, JSON normalized, or other?)
3. Share the debug output from your logs

**Option 4: Temporary Workaround (Testing Only)**
For development/testing, you can temporarily disable signature verification:
```env
SKIP_SIGNATURE_VERIFICATION=true
```
⚠️ **WARNING:** Only use this for testing! Never disable signature verification in production.

**Production Best Practices:**
- Always enable signature verification: `SKIP_SIGNATURE_VERIFICATION=false`
- Monitor `kyc_signature_invalid` logs for security issues
- If signatures consistently fail, contact ShuftiPro support immediately
- Never log or expose your `SECRET_KEY` in error messages

### Webhook Event Validation

- All webhook events are validated against an allowlist
- Invalid events are rejected with critical logging
- Events must match: `request.pending`, `verification.accepted`, `verification.declined`, etc.
- See `src/configs/constants.js` for full list of valid events

### Webhook Terminal State Protection

- Once a verification reaches a terminal state (`verification.accepted`, `verification.declined`, `verification.cancelled`, `request.timeout`, `verification.timeout`), it **cannot be moved backwards**
- If a webhook arrives with an earlier event (e.g., `request.pending` after `verification.accepted`), it is **rejected**
- This prevents out-of-order or duplicate webhooks from corrupting verification state
- Idempotent: duplicate terminal webhooks (same event) are skipped gracefully

### Sessions expire too quickly

- Default timeout: 30 minutes
- Check webhook events for timeout status
- Adjust timeout logic in `#checkExistingSessions` if needed

### Rate limit too strict

Adjust `PER_MINUTE_LIMIT` in configuration:

```javascript
ShuftiProKyc.configure({
  // ... other config
  PER_MINUTE_LIMIT: 5  // Allow 5 requests per minute
});
```

### ngrok tunnel issues

1. Ensure `NGROK_AUTHTOKEN` is set in .env
2. Update ShuftiPro dashboard with new ngrok URL after each restart
3. Or use a static ngrok domain (paid feature)

## Production Deployment

### Important Notes

1. **NEVER test on production API** - ShuftiPro charges $1 per verification
2. Use mock mode or test harness for development
3. Set up ngrok webhook domain in ShuftiPro dashboard
4. Configure S3 logging for production (see Logger config)
5. Use environment variables for all secrets
6. Enable ScyllaDB replication for high availability
7. Monitor rate limit logs for abuse

### Security Checklist

- ✅ Webhook signature verification enabled (timing-safe comparison)
- ✅ HTTPS only for all endpoints (enforced in production)
- ✅ Secrets stored in environment variables (never logged)
- ✅ Rate limiting configured (fails closed on errors)
- ✅ Input validation on all endpoints (SafeUtils sanitization)
- ✅ Error messages don't leak sensitive data
- ✅ Webhook event validation (allowlist-based)
- ✅ URL validation (HTTPS enforcement)
- ✅ Safe JSON serialization (error handling)
- ✅ Duplicate request protection (atomic writes)
- ✅ Session creation timeout (45s protection)
- ✅ API call timeout & retry logic (30s timeout, 3 retries)

### Security Improvements

**Recent Security Enhancements:**

1. **Credential Protection**
   - Removed all credential logging (CLIENT_ID, SECRET_KEY)
   - Added `getSafeConfig()` method that filters sensitive fields
   - Redacted credentials in all log outputs

2. **Webhook Security**
   - Timing-safe signature comparison (prevents timing attacks)
   - Event validation against allowlist
   - Input sanitization on all webhook fields
   - Redundant webhook processing prevention

3. **Network Security**
   - HTTPS enforcement for all URLs in production
   - URL format validation
   - API call timeout protection (30s)
   - Retry logic with exponential backoff

4. **Rate Limiting**
   - Fail-closed behavior (denies on errors for security)
   - Critical logging on rate limit failures
   - Per-user per-minute limits

5. **Data Protection**
   - Safe JSON serialization (prevents crashes)
   - Guard clauses for nested property access
   - Document config validation
   - Duplicate request handling (race condition protection)

## License

MIT

## Credits

Developed by Gemechu Bulti for secure, production-ready KYC verification.

## Support

For issues or questions:
- Check logs in `./logs/` directory
- Review test harness output
- Consult ShuftiPro documentation: https://developers.shuftipro.com/


