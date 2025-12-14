# Testing Infrastructure - Quick Start

## 🎯 Goal
Test KYC functionality without spending money on ShuftiPro API calls ($1 per verification).

## 📦 What Was Implemented

### 1. Testing Flag
All sessions can now be marked as test data with `testing: true` flag.

### 2. Database Seeding
Create realistic test users instantly without API calls.

### 3. Test Data Cleanup
Remove all test data with one command.

### 4. Admin Panel
Web interface to view, filter, and manage all sessions.

### 5. Multi-Environment Testing
Test all endpoints against local, staging, and production.

## 🚀 Quick Commands

```bash
# 1. Seed test data (creates 6 test users)
npm run seed

# 2. View in admin panel
# Open: http://localhost:3000/admin-sessions.html

# 3. Test all endpoints
npm run test:local

# 4. Cleanup test data (dry run - preview only)
npm run cleanup

# 5. Cleanup test data (actual deletion)
npm run cleanup:confirm
```

## 📊 Test Data Created

Running `npm run seed` creates:

1. **test_user_001** - ✅ verification.accepted (with full verification data)
2. **test_user_002** - ❌ verification.declined
3. **test_user_003** - ⏳ request.pending
4. **test_user_004** - ⏱️ request.timeout
5. **test_user_005** - 🚫 verification.cancelled
6. **test_user_006** - 🔄 verification.pending

Each user has:
- `verification_request` record
- `meta` record
- `webhook_event` record (for accepted users)
- All marked with `testing: true`

## 🎨 Admin Panel

### Access
```
http://localhost:3000/admin-sessions.html
```

### Features
- 🔍 Filter by userId, reference, status, date
- 📊 Color-coded status badges
- 🏷️ "TEST" badges for test data
- 📄 Detailed view modal
- 📥 Export to JSON
- ↻ Real-time refresh

### Example Queries

**Find all test users:**
1. Open admin panel
2. Enter "test_user" in User ID filter
3. Click Search

**Find accepted verifications:**
1. Select "Accepted" in Status dropdown
2. Click Search

**Export results:**
1. Run any search
2. Click "Export JSON"
3. File downloads automatically

## 🧪 Testing Workflow

### Development Testing
```bash
# 1. Start fresh
npm run cleanup:confirm  # Remove old test data

# 2. Seed new data
npm run seed

# 3. View in browser
# Open: http://localhost:3000/admin-sessions.html

# 4. Test APIs
npm run test:local

# 5. Manual testing
# Use test_user_001, test_user_002, etc.

# 6. Cleanup when done
npm run cleanup:confirm
```

### Staging Testing
```bash
# 1. Set staging URL
export STAGING_URL=https://your-staging.com

# 2. Test endpoints
npm run test:staging

# 3. View results in staging admin panel
# https://your-staging.com/admin-sessions.html
```

### Production Testing
```bash
# 1. Set production URL
export PRODUCTION_URL=https://your-production.com

# 2. Test endpoints (read-only tests)
npm run test:production

# 3. Monitor via admin panel
# https://your-production.com/admin-sessions.html
```

## 💡 Pro Tips

### Tip 1: Always Use Testing Flag
When creating sessions via API for testing:
```bash
curl -X POST http://localhost:3000/kyc/shufti/session \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "my_test",
    "userEmail": "test@example.com",
    "testing": true
  }'
```

### Tip 2: Dry Run Before Cleanup
Always run without `--confirm` first:
```bash
npm run cleanup  # Shows what would be deleted
npm run cleanup:confirm  # Actually deletes
```

### Tip 3: Export Before Cleanup
If you want to keep records of test sessions:
```bash
# 1. Open admin panel
# 2. Search for test data
# 3. Click "Export JSON"
# 4. Then run cleanup
npm run cleanup:confirm
```

### Tip 4: Test One Environment at a Time
```bash
npm run test:local      # Local first
npm run test:staging    # Then staging
npm run test:production # Finally production
```

### Tip 5: Use Admin Panel for Debugging
Instead of viewing DB directly, use admin panel:
- Faster and more user-friendly
- Better data visualization
- Exportable results
- No SQL knowledge needed

## 🔧 Troubleshooting

### Issue: Seed script fails
**Solution:**
```bash
# Make sure DB is initialized
npm run init-db

# Then try seeding again
npm run seed
```

### Issue: Admin panel shows no data
**Solution:**
1. Check server is running: `http://localhost:3000/health`
2. Seed test data: `npm run seed`
3. Refresh admin panel

### Issue: Cleanup finds no records
**Solution:**
- Make sure you seeded data first: `npm run seed`
- Check if data was already cleaned up

### Issue: Endpoint tests fail
**Solution:**
1. Verify server is running
2. Check database is running: `docker-compose ps`
3. Verify endpoint URL in `src/configs/environments.js`

## 📚 Full Documentation

- **[TESTING.md](TESTING.md)** - Complete testing infrastructure guide
- **[IMPLEMENTATION_SUMMARY.md](IMPLEMENTATION_SUMMARY.md)** - Implementation details
- **[README.md](README.md)** - API documentation

## ✅ Checklist for Client

Before testing:
- [ ] Server is running (`npm start`)
- [ ] Database is running (`docker-compose ps`)
- [ ] Database is initialized (`npm run init-db`)

Development testing:
- [ ] Seed test data (`npm run seed`)
- [ ] Open admin panel (`http://localhost:3000/admin-sessions.html`)
- [ ] Test endpoints (`npm run test:local`)
- [ ] Cleanup test data (`npm run cleanup:confirm`)

Staging deployment:
- [ ] Deploy code to staging
- [ ] Configure `STAGING_URL` in environment or config
- [ ] Test endpoints (`npm run test:staging`)
- [ ] Verify admin panel works
- [ ] Test KYC flow manually

Production deployment:
- [ ] Deploy code to production
- [ ] Configure `PRODUCTION_URL` in environment or config
- [ ] Test endpoints (`npm run test:production`)
- [ ] Verify admin panel works
- [ ] Monitor logs

## 🎉 Summary

You now have:
- ✅ Cost-free testing with seeded data
- ✅ Easy cleanup of test records
- ✅ Beautiful admin panel for session management
- ✅ Automated endpoint testing
- ✅ Multi-environment support

**No more $1 charges for testing!** 🎊









