# Webhook Testing Guide

This guide explains how to test webhooks for timeout and declined scenarios using both simulated and real webhook testing methods.

## Table of Contents

1. [Quick Start](#quick-start)
2. [Simulated Testing](#simulated-testing)
3. [Real Webhook Testing](#real-webhook-testing)
4. [Testing Scenarios](#testing-scenarios)
5. [Monitoring and Verification](#monitoring-and-verification)
6. [Troubleshooting](#troubleshooting)

## Quick Start

### Simulated Testing (Fastest Method)

1. **Start your server**:
   ```bash
   npm start
   ```

2. **Create a KYC session**:
   - Go to `http://localhost:3000`
   - Click "Start Verification"
   - Create a session with any user ID and email
   - Copy the reference ID

3. **Simulate webhook**:
   - Go to `http://localhost:3000/webhook-test`
   - Enter the reference ID
   - Select event type (e.g., `request.timeout` or `verification.declined`)
   - Click "Simulate Webhook"
   - View results immediately

### Real Webhook Testing (Most Realistic)

1. **Set up ngrok** (if not already configured):
   ```bash
   # Option 1: Let the app start ngrok automatically
   # Set NGROK_AUTHTOKEN in .env file
   
   # Option 2: Start ngrok manually
   ngrok http 3000
   ```

2. **Configure ShuftiPro Dashboard**:
   - Log into ShuftiPro dashboard
   - Set webhook URL to: `https://your-ngrok-url.ngrok-free.app/kyc/shufti/webhook`
   - Save configuration

3. **Create real session and wait for webhook**

## Simulated Testing

### Using the Web Interface

1. Navigate to `/webhook-test`
2. **Load Recent Sessions** (optional):
   - Click "Load Recent Sessions" button
   - Select a session from the list
   - Reference ID will be auto-filled

3. **Select Event Type**:
   - **Timeout Events**:
     - `request.timeout` - Session expired before user started verification
     - `verification.timeout` - User started but didn't complete in time
   - **Declined Events**:
     - `verification.declined` - Verification was rejected
   - **Other Events**:
     - `verification.accepted` - Verification passed
     - `verification.cancelled` - User cancelled

4. **Add Declined Reason** (if testing declined):
   - Enter reason in the text area
   - Example: "Document verification failed", "Photo mismatch", etc.

5. **Simulate**:
   - Click "Simulate Webhook"
   - Results appear immediately
   - Check database status and webhook logs

### Using the API Endpoint

```bash
# Simulate timeout webhook
curl -X POST http://localhost:3000/kyc/test/webhook/simulate \
  -H "Content-Type: application/json" \
  -d '{
    "reference": "ref-1234567890-abc123",
    "event": "request.timeout"
  }'

# Simulate declined webhook
curl -X POST http://localhost:3000/kyc/test/webhook/simulate \
  -H "Content-Type: application/json" \
  -d '{
    "reference": "ref-1234567890-abc123",
    "event": "verification.declined",
    "declinedReason": "Document verification failed - photo mismatch"
  }'

# Skip signature verification (for testing)
curl -X POST http://localhost:3000/kyc/test/webhook/simulate \
  -H "Content-Type: application/json" \
  -d '{
    "reference": "ref-1234567890-abc123",
    "event": "verification.timeout",
    "skipSignatureCheck": true
  }'
```

### Viewing Results

```bash
# Get test results for a reference
curl http://localhost:3000/kyc/test/webhook/results/ref-1234567890-abc123
```

Or use the web interface:
- Click "View Results" button on the test page
- Or navigate to `/kyc/test/webhook/results/:reference`

## Real Webhook Testing

### Prerequisites

1. **ngrok Setup**:
   - Server should auto-start ngrok if `NGROK_AUTHTOKEN` is set
   - Or start manually: `ngrok http 3000`
   - Copy the ngrok URL (e.g., `https://abc123.ngrok-free.app`)

2. **ShuftiPro Configuration**:
   - Log into ShuftiPro dashboard
   - Go to Settings → Webhooks
   - Set callback URL: `https://your-ngrok-url.ngrok-free.app/kyc/shufti/webhook`
   - Save configuration

3. **Environment Variables**:
   ```env
   SHUFTI_CLIENT_ID=your_client_id
   SHUFTI_SECRET_KEY=your_secret_key
   SKIP_SIGNATURE_VERIFICATION=false  # Keep false for real testing
   ```

### Testing Timeout Scenarios

#### Method 1: Wait for Natural Timeout

1. **Create a session**:
   ```bash
   curl -X POST http://localhost:3000/kyc/shufti/session \
     -H "Content-Type: application/json" \
     -d '{
       "userId": "test_user_001",
       "userEmail": "test@example.com"
     }'
   ```

2. **Configure short TTL** (optional):
   - In session creation, set `ttl: 60` (60 seconds) for faster testing
   - Default is 300 seconds (5 minutes)

3. **Wait for timeout**:
   - Don't complete the verification
   - Wait for the session to expire
   - Webhook will arrive automatically

4. **Monitor logs**:
   ```bash
   # Watch webhook logs
   tail -f logs/kyc/webhooks/$(date +%Y-%m-%d).log
   ```

#### Method 2: Use ShuftiPro Test Mode

1. Create session with `testing: true`
2. ShuftiPro may send timeout webhooks faster in test mode
3. Monitor webhook endpoint

### Testing Declined Scenarios

1. **Create a real session**:
   - Use the main dashboard or API
   - Get the verification URL

2. **Submit invalid documents**:
   - Open the verification URL
   - Submit documents that will fail verification:
     - Expired documents
     - Documents with mismatched photos
     - Low-quality images
     - Wrong document type

3. **Wait for webhook**:
   - ShuftiPro will process and send `verification.declined` webhook
   - Usually arrives within 1-5 minutes

4. **Check declined reason**:
   - Webhook payload includes `declined_reason`
   - Check logs for details

## Testing Scenarios

### Scenario 1: Request Timeout

**Simulated**:
```bash
POST /kyc/test/webhook/simulate
{
  "reference": "ref-xxx",
  "event": "request.timeout"
}
```

**Real**:
- Create session
- Don't start verification
- Wait for TTL to expire
- Webhook arrives automatically

**Expected Result**:
- Status changes to `request.timeout`
- Session marked as inactive
- User can create new session

### Scenario 2: Verification Timeout

**Simulated**:
```bash
POST /kyc/test/webhook/simulate
{
  "reference": "ref-xxx",
  "event": "verification.timeout"
}
```

**Real**:
- Create session
- Start verification
- Don't complete it
- Wait for timeout
- Webhook arrives

**Expected Result**:
- Status changes to `verification.timeout`
- Session marked as inactive
- User can retry

### Scenario 3: Verification Declined

**Simulated**:
```bash
POST /kyc/test/webhook/simulate
{
  "reference": "ref-xxx",
  "event": "verification.declined",
  "declinedReason": "Document verification failed"
}
```

**Real**:
- Create session
- Submit invalid documents
- Wait for ShuftiPro processing
- Webhook arrives with declined status

**Expected Result**:
- Status changes to `verification.declined`
- `declined_reason` stored in database
- User can retry with new documents

## Monitoring and Verification

### Check Webhook Logs

```bash
# View today's webhook logs
cat logs/kyc/webhooks/$(date +%Y-%m-%d).log

# Watch logs in real-time
tail -f logs/kyc/webhooks/$(date +%Y-%m-%d).log

# Search for specific reference
grep "ref-xxx" logs/kyc/webhooks/*.log
```

### Check Database Status

```bash
# Get status by reference
curl http://localhost:3000/kyc/shufti/status/ref-xxx

# Get all webhook payloads
curl http://localhost:3000/kyc/shufti/webhook/payloads/ref-xxx

# Get test results
curl http://localhost:3000/kyc/test/webhook/results/ref-xxx
```

### Verify Database Updates

1. **Check meta record**:
   - Status should be updated
   - `lastEvent` should match webhook event
   - `lastEventAt` should be recent

2. **Check webhook_event records**:
   - New record created for each webhook
   - Payload stored correctly
   - Timestamps accurate

3. **Verify terminal state protection**:
   - Once in terminal state (timeout/declined), cannot go backwards
   - Duplicate webhooks are skipped gracefully

## Comparison: Simulated vs Real

| Aspect | Simulated | Real |
|--------|-----------|------|
| **Speed** | Instant | 1-5 minutes |
| **Signature** | Generated automatically | From ShuftiPro |
| **Payload** | Customizable | Real ShuftiPro format |
| **Use Case** | Development, testing | Production validation |
| **Cost** | Free | May incur ShuftiPro charges |
| **Reliability** | Always works | Depends on ShuftiPro |

### When to Use Simulated

- ✅ Quick testing during development
- ✅ Testing edge cases and error handling
- ✅ Verifying database updates
- ✅ Testing UI responses
- ✅ CI/CD pipeline testing

### When to Use Real

- ✅ Final validation before production
- ✅ Testing signature verification
- ✅ Verifying webhook delivery
- ✅ Testing with real ShuftiPro payloads
- ✅ End-to-end integration testing

## Troubleshooting

### Simulated Webhook Fails

**Error: "Reference not found"**
- Solution: Create a session first before simulating webhook

**Error: "Invalid event type"**
- Solution: Use valid event types from the dropdown

**Error: "Failed to generate signature"**
- Solution: Check `SHUFTI_SECRET_KEY` is set in `.env`

### Real Webhook Not Arriving

**Check ngrok**:
```bash
# Verify ngrok is running
curl http://localhost:4040/api/tunnels

# Check ngrok URL matches ShuftiPro config
```

**Check ShuftiPro Configuration**:
- Verify webhook URL in dashboard
- Ensure URL is accessible (test with curl)
- Check for typos in URL

**Check Server Logs**:
```bash
# Check if webhook endpoint is receiving requests
tail -f logs/kyc/webhooks/*.log

# Check server console for errors
```

**Signature Verification Failing**:
- Check `SHUFTI_SECRET_KEY` matches ShuftiPro dashboard
- Temporarily set `SKIP_SIGNATURE_VERIFICATION=true` for testing
- Check webhook logs for signature details

### Database Not Updating

**Check Database Connection**:
```bash
# Verify ScyllaDB is running
curl http://localhost:8000/

# Check connection in logs
```

**Check Webhook Processing**:
- Verify webhook was received (check logs)
- Check if webhook processing succeeded
- Verify reference exists in database

## Best Practices

1. **Always test simulated first** before real webhooks
2. **Keep server running** during real webhook testing
3. **Monitor logs** in real-time during testing
4. **Use test mode** in ShuftiPro to avoid charges
5. **Verify database updates** after each test
6. **Compare simulated vs real** webhook payloads
7. **Test all event types** (timeout, declined, accepted)
8. **Test edge cases** (duplicate webhooks, out-of-order)

## Quick Reference

### Endpoints

- **Simulate Webhook**: `POST /kyc/test/webhook/simulate`
- **View Results**: `GET /kyc/test/webhook/results/:reference`
- **Webhook Endpoint**: `POST /kyc/shufti/webhook`
- **Get Status**: `GET /kyc/shufti/status/:reference`
- **Get Webhooks**: `GET /kyc/shufti/webhook/payloads/:reference`

### Event Types

- `request.timeout` - Session expired before starting
- `verification.timeout` - Session expired during verification
- `verification.declined` - Verification rejected
- `verification.accepted` - Verification passed
- `verification.cancelled` - User cancelled

### Log Files

- Webhook logs: `logs/kyc/webhooks/YYYY-MM-DD.log`
- Error logs: `logs/kyc/errors/*/YYYY-MM-DD.log`
- System logs: `logs/system/*/YYYY-MM-DD.log`

## Next Steps

1. Test timeout scenarios (simulated and real)
2. Test declined scenarios (simulated and real)
3. Compare results between simulated and real
4. Verify database updates
5. Check UI displays correctly
6. Test error handling
7. Document any issues found






