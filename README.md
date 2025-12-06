# ShuftiPro KYC Integration

Complete KYC (Know Your Customer) verification integration with ShuftiPro API, featuring ScyllaDB persistence, webhook handling, and session management.

## Features

- ✅ **Complete ShuftiPro Integration** - Document verification + Facial biometrics
- 🗄️ **ScyllaDB Storage** - Timeline-based event tracking with GSI support
- 🔄 **Session Management** - Smart reuse of active and validated sessions
- 🔐 **Webhook Verification** - HMAC-SHA256 signature validation
- 🚦 **Rate Limiting** - Configurable per-minute request limits
- 📊 **Comprehensive Logging** - Structured logging with PCI compliance support
- 🌍 **240+ Countries Supported** - Full global coverage
- 🗣️ **45+ Languages** - Multilingual verification UI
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

Copy `env.example` to `.env` and fill in your credentials:

```bash
cp env.example .env
```

Required variables:
- `SHUFTI_CLIENT_ID` - Your ShuftiPro client ID
- `SHUFTI_SECRET_KEY` - Your ShuftiPro secret key
- `NGROK_AUTHTOKEN` - Your ngrok authtoken
- `SCYLLA_CONTACT_POINTS` - ScyllaDB endpoints
- `SCYLLA_ACCESS_KEY` - ScyllaDB access key
- `SCYLLA_ACCESS_PASSWORD` - ScyllaDB password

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

**Reuse Logic:**
- If user already has a validated session: returns `alreadyValidated: true`
- If user has an active session (< 30 min old): returns `alreadyHasActive: true`
- Otherwise: creates new session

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

**Response:**
```json
{
  "reference": "ref-1701234567890-abc123",
  "status": "verification.accepted",
  "lastEvent": "verification.accepted",
  "lastEventAt": "2024-01-01T12:00:00.000Z",
  "userId": "user_12345",
  "verificationUrl": "https://..."
}
```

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
   - Contains: userId, userEmail, reference, verificationUrl, etc.

2. **meta** (Reference metadata)
   - `pk`: `meta_{reference}`
   - `sk`: `meta`
   - `ppk`: reference
   - Contains: status, lastEvent, lastEventAt, userId, etc.

3. **webhook_event** (User timeline)
   - `pk`: `user_{userId}`
   - `sk`: ISO timestamp
   - `ppk`: reference
   - Contains: event, payload, receivedAt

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

## Testing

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

240+ countries including: US, GB, AU, CA, FR, DE, IT, ES, BR, IN, CN, JP, KR, and more.

Full list: [ShuftiPro Coverage](https://developers.shuftipro.com/docs/coverage/countries/)

## Supported Languages

45+ languages including:
- English: `en`, `en-US`, `en-GB`, `en-AU`
- Spanish: `es`, `es-MX`
- French: `fr`
- German: `de`
- Portuguese: `pt`, `pt-BR`
- Arabic: `ar`
- Chinese: `zh`
- Japanese: `ja`
- Korean: `ko`
- And more...

Full list: [ShuftiPro Languages](https://developers.shuftipro.com/docs/coverage/languages/)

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

## Logging

Structured logging with flag-based routing:

```javascript
Logger.writeLog({
  flag: 'kyc_session_created',
  action: 'Session created',
  message: 'KYC session created for user',
  data: { userId: 'user_123', time: Date.now() }
});
```

**KYC Flags:**
- `kyc_session_created` - New session created
- `kyc_session_reused` - Existing session reused
- `kyc_webhook_received` - Webhook processed
- `kyc_rate_limit` - Rate limit exceeded (critical)
- `kyc_signature_invalid` - Invalid signature (critical)
- `kyc_api_error` - API error (critical)
- `kyc_status_updated` - Manual status update

## Troubleshooting

### "ShuftiPro not configured" error

Ensure you call `ShuftiProKyc.configure()` before any other methods:

```javascript
ShuftiProKyc.configure({ /* config */ });
await ShuftiProKyc.createVerificationSession({ /* params */ });
```

### Webhook signature validation fails

1. Check that `SECRET_KEY` matches your ShuftiPro account
2. Ensure raw body is passed to `handleWebhook` (not parsed JSON)
3. Verify signature header name (`signature` or `x-signature`)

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

- ✅ Webhook signature verification enabled
- ✅ HTTPS only for all endpoints
- ✅ Secrets stored in environment variables
- ✅ Rate limiting configured
- ✅ Input validation on all endpoints
- ✅ Error messages don't leak sensitive data

## License

MIT

## Credits

Developed by Gemechu Bulti for secure, production-ready KYC verification.

## Support

For issues or questions:
- Check logs in `./logs/` directory
- Review test harness output
- Consult ShuftiPro documentation: https://developers.shuftipro.com/


