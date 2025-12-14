# Production Deployment Checklist

## Pre-Deployment

### Environment Configuration

- [ ] **Update `.env` file with production values:**
  ```bash
  # Replace with your production domain
  SHUFTI_REDIRECT_URL=https://your-domain.com/kyc/redirect
  SHUFTI_CALLBACK_URL=https://your-domain.com/kyc/shufti/webhook
  
  # Use production credentials
  SHUFTI_CLIENT_ID=your_production_client_id
  SHUFTI_SECRET_KEY=your_production_secret_key
  
  # Set to production
  NODE_ENV=production
  ```

- [ ] **Verify all URLs use HTTPS (not HTTP)**

- [ ] **Ensure REDIRECT_URL and CALLBACK_URL match your production domain**

### Code Changes

- [ ] **Remove debug alerts** (should be done - verified in kyc-success.html and kyc-iframe.html)

- [ ] **Enable origin validation** in production:
  ```javascript
  // In kyc-iframe.html, uncomment origin validation:
  const allowedOrigins = [window.location.origin, 'https://your-production-domain.com'];
  if (!allowedOrigins.includes(event.origin)) {
    console.warn('[Parent] Message from untrusted origin:', event.origin);
    return;
  }
  ```

- [ ] **Update targetOrigin** in kyc-success.html:
  ```javascript
  // Change from '*' to specific origin
  const targetOrigin = window.location.origin;
  ```

### Security

- [ ] **Enable HTTPS** on production server
- [ ] **Configure SSL certificates**
- [ ] **Enable CORS** only for trusted origins
- [ ] **Set secure headers** (HSTS, CSP, X-Frame-Options)
- [ ] **Disable `SKIP_SIGNATURE_VERIFICATION`** (set to `false` in .env)

### Database

- [ ] **Use production ScyllaDB cluster**
- [ ] **Update SCYLLA_ALTERNATOR_ENDPOINT** to production endpoint
- [ ] **Set correct SCYLLA_ACCESS_KEY and SCYLLA_ACCESS_PASSWORD**
- [ ] **Run `npm run init-db`** to create tables
- [ ] **Test database connectivity**

## Testing Before Production

### Local Testing

- [ ] Test with localhost URLs (iframe works, no webhooks):
  ```bash
  SHUFTI_REDIRECT_URL=http://localhost:3000/kyc/redirect
  SHUFTI_CALLBACK_URL=http://localhost:3000/kyc/shufti/webhook
  ```
  - [ ] Access via: `http://localhost:3000/kyc-iframe.html`
  - [ ] Complete test KYC flow
  - [ ] Verify iframe communication works

### Staging/Ngrok Testing

- [ ] Test with ngrok URLs (full functionality):
  ```bash
  SHUFTI_REDIRECT_URL=https://your-ngrok.ngrok-free.dev/kyc/redirect
  SHUFTI_CALLBACK_URL=https://your-ngrok.ngrok-free.dev/kyc/shufti/webhook
  ```
  - [ ] Access via: `https://your-ngrok.ngrok-free.dev/kyc-iframe.html`
  - [ ] Complete real KYC verification
  - [ ] Verify webhooks are received
  - [ ] Check database records created
  - [ ] Test redirect flow works
  - [ ] Verify no cross-origin errors

### Staging Environment

- [ ] Deploy to staging server
- [ ] Test all endpoints:
  - [ ] `GET /health`
  - [ ] `POST /kyc/shufti/session`
  - [ ] `POST /kyc/shufti/webhook`
  - [ ] `GET /kyc/shufti/status/:reference`
  - [ ] `GET /kyc/shufti/sessions`
- [ ] Complete end-to-end KYC verification
- [ ] Check all logs for errors
- [ ] Monitor performance

## Deployment

### Build & Deploy

- [ ] **Install dependencies:**
  ```bash
  npm install --production
  ```

- [ ] **Run database initialization:**
  ```bash
  npm run init-db
  ```

- [ ] **Start server:**
  ```bash
  npm start
  ```
  Or use PM2/systemd for production:
  ```bash
  pm2 start src/server.js --name kyc-api
  pm2 save
  pm2 startup
  ```

### ShuftiPro Configuration

- [ ] **Update ShuftiPro dashboard:**
  - [ ] Set Callback URL: `https://your-domain.com/kyc/shufti/webhook`
  - [ ] Verify webhook signature is enabled
  - [ ] Test webhook delivery

- [ ] **Verify credentials:**
  - [ ] CLIENT_ID matches dashboard
  - [ ] SECRET_KEY matches dashboard
  - [ ] Test API connectivity

## Post-Deployment

### Verification

- [ ] **Test complete KYC flow:**
  - [ ] Access: `https://your-domain.com/kyc-iframe.html`
  - [ ] Create verification session
  - [ ] Complete verification
  - [ ] Verify webhook received
  - [ ] Check redirect works
  - [ ] Confirm database updated

- [ ] **Test admin panel:**
  - [ ] Access: `https://your-domain.com/admin-sessions.html`
  - [ ] Query sessions
  - [ ] Verify pagination works
  - [ ] Check filters work

- [ ] **Check all routes:**
  - [ ] `/` - Dashboard
  - [ ] `/health` - Health check
  - [ ] `/kyc-iframe.html` - Test page
  - [ ] `/admin-sessions.html` - Admin panel

### Monitoring

- [ ] **Set up monitoring:**
  - [ ] Application logs
  - [ ] Error tracking (e.g., Sentry)
  - [ ] Uptime monitoring
  - [ ] Webhook delivery monitoring

- [ ] **Check logs for:**
  - [ ] No cross-origin errors
  - [ ] Webhooks being received
  - [ ] Sessions being created
  - [ ] No authentication errors

- [ ] **Monitor metrics:**
  - [ ] API response times
  - [ ] Database performance
  - [ ] Error rates
  - [ ] Webhook success rate

### Cleanup

- [ ] **Remove test data:**
  ```bash
  npm run cleanup:confirm
  ```

- [ ] **Disable debug logging** (if any)

- [ ] **Remove development comments** from code

## Rollback Plan

- [ ] **Document rollback procedure**
- [ ] **Keep previous version backup**
- [ ] **Know how to restore database**
- [ ] **Have emergency contacts ready**

## Common Issues & Solutions

### Cross-Origin Errors

**Issue:** `Unsafe attempt to initiate navigation` error

**Solution:** Ensure all URLs (parent page, redirect URL, callback URL) use the same domain:
- ✅ All `https://your-domain.com`
- ❌ Mixed `http://localhost` and `https://your-domain.com`

### Webhooks Not Received

**Issue:** ShuftiPro webhooks not arriving

**Solution:**
- [ ] Verify CALLBACK_URL is publicly accessible
- [ ] Check ShuftiPro dashboard webhook configuration
- [ ] Test webhook endpoint manually
- [ ] Check server logs for webhook errors

### Database Connection Failed

**Issue:** Cannot connect to ScyllaDB

**Solution:**
- [ ] Verify SCYLLA_ALTERNATOR_ENDPOINT is correct
- [ ] Check credentials (ACCESS_KEY, ACCESS_PASSWORD)
- [ ] Test connectivity from server
- [ ] Check firewall rules

### Redirect Not Working

**Issue:** No redirect after KYC completion

**Solution:**
- [ ] Check browser console for JavaScript errors
- [ ] Verify parent page is receiving postMessage events
- [ ] Check `/dashboard` route exists
- [ ] Ensure no cross-origin blocking

## Production Monitoring Checklist

### Daily

- [ ] Check error logs
- [ ] Monitor webhook delivery rate
- [ ] Check API response times

### Weekly

- [ ] Review failed verifications
- [ ] Check database size/performance
- [ ] Analyze user completion rates

### Monthly

- [ ] Review security logs
- [ ] Update dependencies
- [ ] Review and optimize database queries

## Support Contacts

- **ShuftiPro Support:** support@shuftipro.com
- **Database Admin:** [Your DB admin contact]
- **DevOps Team:** [Your DevOps contact]

## Sign-off

- [ ] **Developer:** Verified all code changes
- [ ] **QA:** Tested all functionality
- [ ] **DevOps:** Deployed and monitoring
- [ ] **Product Owner:** Approved for production

---

**Deployment Date:** __________

**Deployed By:** __________

**Verified By:** __________









