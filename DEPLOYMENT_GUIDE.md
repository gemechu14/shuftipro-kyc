# Deployment Guide - Cross-Origin Fix & Production Setup

## 🎯 Problem & Solution

### The Cross-Origin Issue

**Problem:**
```
Parent page: http://localhost:3000
Redirect URL: https://ngrok-url.ngrok-free.dev
❌ Browser blocks iframe communication (different origins)
```

**Solution:**
**Use the SAME origin for everything!**

---

## 📦 Three Configuration Files

We've created three `.env` templates for different scenarios:

| File | Purpose | Origin | Webhooks Work? | Cost |
|------|---------|--------|----------------|------|
| `env.local.example` | Local dev without webhooks | localhost | ❌ No | Free |
| `env.ngrok.example` | Full testing with webhooks | ngrok | ✅ Yes | $1/test |
| `env.production.example` | Production deployment | your-domain | ✅ Yes | Production |

---

## 🚀 Setup Instructions

### Option 1: Local Development (Free, No Webhooks)

**Use case:** Testing iframe flow, UI, database operations without ShuftiPro API calls

**Steps:**
```bash
# 1. Copy local config
cp env.local.example .env

# 2. Start server
npm start

# 3. Access parent page via localhost
http://localhost:3000/kyc-iframe.html

# 4. Use seeded test data
npm run seed
```

**What works:**
- ✅ Iframe communication (no cross-origin)
- ✅ Database operations
- ✅ UI testing
- ✅ Admin panel
- ❌ ShuftiPro webhooks (they need public URL)

**Access URLs (all localhost):**
- Parent page: `http://localhost:3000/kyc-iframe.html`
- Admin panel: `http://localhost:3000/admin-sessions.html`
- Dashboard: `http://localhost:3000/`

---

### Option 2: Ngrok Testing (Full ShuftiPro Integration)

**Use case:** Testing complete KYC flow with real webhooks

**Steps:**
```bash
# 1. Copy ngrok config
cp env.ngrok.example .env

# 2. Update NGROK_URL in .env with your current ngrok URL
# (or let the app auto-create one)

# 3. Start server
npm start

# 4. IMPORTANT: Access parent page via ngrok (not localhost!)
https://balmily-unlightened-holden.ngrok-free.dev/kyc-iframe.html
```

**What works:**
- ✅ Iframe communication (same origin)
- ✅ Database operations
- ✅ ShuftiPro webhooks
- ✅ Complete KYC flow
- ✅ Redirect after verification

**Access URLs (all ngrok):**
- Parent page: `https://your-ngrok.ngrok-free.dev/kyc-iframe.html`
- Admin panel: `https://your-ngrok.ngrok-free.dev/admin-sessions.html`
- Dashboard: `https://your-ngrok.ngrok-free.dev/`

**Cost:** $1 per real verification

---

### Option 3: Production Deployment

**Use case:** Live production environment

**Steps:**
```bash
# 1. Copy production config
cp env.production.example .env

# 2. Update .env with your production values:
# - SHUFTI_REDIRECT_URL=https://your-domain.com/kyc/redirect
# - SHUFTI_CALLBACK_URL=https://your-domain.com/kyc/shufti/webhook
# - Production database credentials
# - Production ShuftiPro credentials

# 3. Initialize database
npm run init-db

# 4. Start server (use PM2 or systemd)
pm2 start src/server.js --name kyc-api
pm2 save
```

**What works:**
- ✅ Everything
- ✅ Production-ready
- ✅ Secure HTTPS
- ✅ Full ShuftiPro integration

**Access URLs (all your domain):**
- Parent page: `https://your-domain.com/kyc-iframe.html`
- Admin panel: `https://your-domain.com/admin-sessions.html`
- Dashboard: `https://your-domain.com/`

---

## 🔧 Current Issue - Quick Fix

### Your Current Problem:

You're accessing localhost but redirect URLs are ngrok = **cross-origin blocking**

### Quick Fix (Choose One):

#### Fix A: Use Ngrok for Everything (Recommended for Testing)

```bash
# 1. Your current .env already has ngrok URLs ✅

# 2. Just access via ngrok instead of localhost:
https://balmily-unlightened-holden.ngrok-free.dev/kyc-iframe.html

# NOT: http://localhost:3000/kyc-iframe.html
```

✅ **This will work immediately - no code changes needed!**

#### Fix B: Use Localhost for Everything (Free Testing)

```bash
# 1. Update your .env:
SHUFTI_REDIRECT_URL=http://localhost:3000/kyc/redirect
SHUFTI_CALLBACK_URL=http://localhost:3000/kyc/shufti/webhook

# 2. Restart server

# 3. Access via localhost:
http://localhost:3000/kyc-iframe.html

# 4. Use test data (webhooks won't work):
npm run seed
```

⚠️ **Webhooks from ShuftiPro won't work (needs public URL)**

---

## 📋 Configuration Comparison

### Your Current .env (Mixed - BROKEN)
```bash
# Parent accessed via: http://localhost:3000 ❌
SHUFTI_REDIRECT_URL=https://balmily-unlightened-holden.ngrok-free.dev/kyc/redirect
SHUFTI_CALLBACK_URL=https://balmily-unlightened-holden.ngrok-free.dev/kyc/shufti/webhook
# Result: Cross-origin blocked ❌
```

### Fixed - Ngrok Everywhere (WORKS)
```bash
# Parent accessed via: https://balmily-unlightened-holden.ngrok-free.dev ✅
SHUFTI_REDIRECT_URL=https://balmily-unlightened-holden.ngrok-free.dev/kyc/redirect
SHUFTI_CALLBACK_URL=https://balmily-unlightened-holden.ngrok-free.dev/kyc/shufti/webhook
# Result: Everything works ✅
```

### Fixed - Localhost Everywhere (WORKS)
```bash
# Parent accessed via: http://localhost:3000 ✅
SHUFTI_REDIRECT_URL=http://localhost:3000/kyc/redirect
SHUFTI_CALLBACK_URL=http://localhost:3000/kyc/shufti/webhook
# Result: Iframe works, no webhooks ⚠️
```

---

## 🧪 Testing Workflow

### For Development (Free)

1. Use `env.local.example`
2. Seed test data: `npm run seed`
3. Test iframe flow
4. Verify UI/UX
5. Cleanup: `npm run cleanup:confirm`

### For Integration Testing (Costs $1/test)

1. Use `env.ngrok.example`
2. Access via ngrok URL
3. Complete real KYC
4. Verify webhooks received
5. Check database updated
6. Test redirect flow

### For Production

1. Use `env.production.example`
2. Update with production domain
3. Deploy to production server
4. Follow `PRODUCTION_CHECKLIST.md`
5. Monitor logs and metrics

---

## 🔐 Production Security

### Required Changes for Production

#### 1. Enable Origin Validation

In `src/public/kyc-iframe.html`, uncomment origin validation:
```javascript
const allowedOrigins = [window.location.origin, 'https://your-production-domain.com'];
if (!allowedOrigins.includes(event.origin)) {
  console.warn('[Parent] Message from untrusted origin:', event.origin);
  return;
}
```

#### 2. Use Specific Target Origin

In `src/public/kyc-success.html`, change from '*' to specific origin:
```javascript
// Change this:
const targetOrigin = '*';

// To this:
const targetOrigin = window.location.origin;
```

#### 3. Remove Debug Code

- ✅ Already done - debug alerts removed
- ✅ Console logs remain for troubleshooting

---

## 📖 Summary

### The Rule: **Same Origin Everywhere**

| Component | Must Use Same Domain |
|-----------|---------------------|
| Parent page URL | ✅ |
| REDIRECT_URL | ✅ |
| CALLBACK_URL | ✅ |
| Success page | ✅ (loaded from redirect) |
| Container page | ✅ (loaded from parent) |

### Examples

**Local Development:**
```
http://localhost:3000/kyc-iframe.html
http://localhost:3000/kyc/redirect
http://localhost:3000/kyc-success.html
```

**Ngrok Testing:**
```
https://your-ngrok.ngrok-free.dev/kyc-iframe.html
https://your-ngrok.ngrok-free.dev/kyc/redirect
https://your-ngrok.ngrok-free.dev/kyc-success.html
```

**Production:**
```
https://your-domain.com/kyc-iframe.html
https://your-domain.com/kyc/redirect
https://your-domain.com/kyc-success.html
```

---

## 🎯 Next Steps

### Immediate Fix (Right Now)

**Access via ngrok instead of localhost:**
```
https://balmily-unlightened-holden.ngrok-free.dev/kyc-iframe.html
```

The redirect will work immediately!

### For Future

1. **Choose your testing strategy** (local vs ngrok)
2. **Copy the appropriate .env template**
3. **Follow the usage instructions**
4. **Before production, follow PRODUCTION_CHECKLIST.md**

---

## 🆘 Troubleshooting

### Issue: "Unsafe attempt to initiate navigation"

**Cause:** Cross-origin blocking (mixed localhost + ngrok)

**Fix:** Use same origin everywhere

### Issue: Webhooks not received

**Cause:** Using localhost (ShuftiPro can't reach it)

**Fix:** Use ngrok or deploy to public server

### Issue: Redirect not working

**Cause:** Cross-origin or missing route

**Fix:** 
1. Check browser console for errors
2. Verify same origin
3. Check `/dashboard` route exists

---

**Remember: The key to making it work is accessing the parent page and all redirects on the SAME domain!**









