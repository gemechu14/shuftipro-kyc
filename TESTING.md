# Testing Infrastructure Documentation

This document describes the testing infrastructure for the KYC ShuftiPro integration, including database seeding, test data cleanup, and multi-environment testing.

## Overview

The testing infrastructure allows you to:
- Seed the database with realistic test data (no API calls required)
- Clean up test data after testing
- Query and manage sessions via admin interface
- Test endpoints across multiple environments (local, staging, production)

## Testing Attribute

All test records are marked with a `testing: true` attribute, making it easy to:
- Identify test data in the database
- Filter out test data in production queries
- Bulk delete test data after testing

## Scripts

### 1. Seed Test Data

**Purpose:** Create test users with various verification states without making API calls to ShuftiPro.

**Usage:**
```bash
node scripts/seed-test-data.js
```

**What it creates:**
- 6 test users with different verification statuses:
  - `test_user_001`: Accepted verification
  - `test_user_002`: Declined verification
  - `test_user_003`: Pending session
  - `test_user_004`: Timeout session
  - `test_user_005`: Cancelled verification
  - `test_user_006`: Verification pending

**Records created:**
- `verification_request` records (timeline)
- `meta` records (for querying by reference)
- `webhook_event` records (for accepted verifications)

All records have `testing: true` flag.

### 2. Cleanup Test Data

**Purpose:** Remove all test data from the database.

**Dry Run (preview what will be deleted):**
```bash
node scripts/cleanup-test-data.js
```

**Actual Deletion:**
```bash
node scripts/cleanup-test-data.js --confirm
```

**What it does:**
- Scans for all records where `testing: true`
- Shows count and breakdown by record type
- Prompts for confirmation before deletion
- Deletes all test records

**Safety Features:**
- Dry run mode by default
- Interactive confirmation prompt
- Shows sample records before deletion

### 3. Multi-Environment Testing

**Purpose:** Test all API endpoints across different environments.

**Test Local Environment:**
```bash
node scripts/test-endpoints.js
# or
node scripts/test-endpoints.js local
```

**Test Staging:**
```bash
node scripts/test-endpoints.js staging
```

**Test Production:**
```bash
node scripts/test-endpoints.js production
```

**Test All Environments:**
```bash
node scripts/test-endpoints.js local staging production
```

**Endpoints Tested:**
- `GET /health` - Health check
- `POST /kyc/shufti/session` - Create session (with testing flag)
- `GET /kyc/shufti/sessions` - Query sessions
- `GET /kyc/shufti/status/:reference` - Get status by reference
- `GET /kyc/shufti/user/:userId/validated` - Check user validation

**Configuration:**

Edit `src/configs/environments.js` to set environment URLs:

```javascript
module.exports = {
  local: {
    baseUrl: 'http://localhost:3000',
    description: 'Local development environment'
  },
  staging: {
    baseUrl: process.env.STAGING_URL || 'https://staging.example.com',
    description: 'Staging environment'
  },
  production: {
    baseUrl: process.env.PRODUCTION_URL || 'https://api.example.com',
    description: 'Production environment'
  }
};
```

Or set via environment variables:
```bash
export STAGING_URL=https://your-staging.com
export PRODUCTION_URL=https://your-production.com
```

## Admin Interface

### Access Admin Panel

Open in browser:
```
http://localhost:3000/admin-sessions.html
```

Or with ngrok:
```
https://your-ngrok-url.ngrok-free.dev/admin-sessions.html
```

### Features

**Filtering:**
- User ID
- Reference
- Status (Accepted, Declined, Pending, Timeout, Cancelled)
- Date Range (From/To)
- Limit (number of results)

**Actions:**
- **Search** - Query sessions with filters
- **Clear Filters** - Reset all filters
- **Export JSON** - Download results as JSON file
- **Delete Test Data** - Remove test records (shows instructions)
- **Refresh** - Reload current query

**Table View:**
- Reference ID
- User ID
- Email
- Status (color-coded badges)
- Created timestamp
- Country
- "TEST" badge for test data

**Details Modal:**
- Full session information
- Verification data (if available)
- Verification URL
- Complete JSON dump

## Testing Workflow

### Development Testing

1. **Seed test data:**
   ```bash
   node scripts/seed-test-data.js
   ```

2. **Start server:**
   ```bash
   npm start
   ```

3. **View test data:**
   - Open `http://localhost:3000/admin-sessions.html`
   - Or use: `node scripts/view-db.js test_user_001`

4. **Test endpoints:**
   ```bash
   node scripts/test-endpoints.js local
   ```

5. **Cleanup when done:**
   ```bash
   node scripts/cleanup-test-data.js --confirm
   ```

### Staging Testing

1. **Deploy to staging**

2. **Configure staging URL:**
   ```bash
   export STAGING_URL=https://your-staging.com
   ```

3. **Test endpoints:**
   ```bash
   node scripts/test-endpoints.js staging
   ```

4. **Manual testing:**
   - Open `https://your-staging.com/admin-sessions.html`
   - Create test session via API
   - Verify in admin panel

### Production Testing

1. **Deploy to production**

2. **Configure production URL:**
   ```bash
   export PRODUCTION_URL=https://your-production.com
   ```

3. **Test endpoints:**
   ```bash
   node scripts/test-endpoints.js production
   ```

4. **Monitor:**
   - Check health endpoint
   - Verify webhooks are working
   - Monitor logs

## API Testing with Testing Flag

### Create Test Session

When creating a session for testing, include `testing: true`:

```bash
curl -X POST http://localhost:3000/kyc/shufti/session \
  -H "Content-Type: application/json" \
  -d '{
    "userId": "test_manual_user",
    "userEmail": "test@example.com",
    "appLocale": "en",
    "userCountry": "US",
    "testing": true
  }'
```

This will:
- Mark the session as test data
- Allow easy cleanup later
- Appear with "TEST" badge in admin panel

### Query Test Sessions Only

To query only test sessions, you can filter by userId pattern:

```bash
curl "http://localhost:3000/kyc/shufti/sessions?userId=test_"
```

Or reference pattern:

```bash
curl "http://localhost:3000/kyc/shufti/sessions?reference=ref-test-"
```

## Database Schema for Testing

### Testing Attribute

All test records include:

```javascript
{
  testing: true,  // Boolean flag
  // ... other fields
}
```

This attribute is added to:
- `verification_request` records
- `meta` records
- `webhook_event` records (if manually created)

### Querying Test Data

ScyllaDB scan with filter:

```javascript
const testRecords = await ScyllaDb.scan('kyc_shufti', {
  FilterExpression: '#testing = :true',
  ExpressionAttributeNames: {
    '#testing': 'testing'
  },
  ExpressionAttributeValues: {
    ':true': true
  }
});
```

## Troubleshooting

### Seed Script Fails

**Error:** Table does not exist

**Solution:**
```bash
npm run init-db
```

### Cleanup Script Finds No Records

**Possible causes:**
- No test data seeded yet
- Test data already cleaned up
- Database connection issue

**Solution:**
```bash
# Seed test data first
node scripts/seed-test-data.js

# Then cleanup
node scripts/cleanup-test-data.js --confirm
```

### Endpoint Tests Fail

**Check:**
1. Server is running: `curl http://localhost:3000/health`
2. Database is running: `docker-compose ps`
3. Environment URL is correct in `src/configs/environments.js`

### Admin Panel Shows No Data

**Check:**
1. Database has data: `node scripts/view-db.js`
2. Server is running
3. API endpoint works: `curl http://localhost:3000/kyc/shufti/sessions`

## Best Practices

1. **Always use testing flag** for test sessions
2. **Clean up test data** regularly to avoid clutter
3. **Test in order:** local → staging → production
4. **Monitor logs** during testing
5. **Backup production data** before major changes
6. **Use dry-run mode** before actual cleanup
7. **Document test scenarios** for reproducibility

## Environment Variables

Add to `.env` file:

```bash
# Testing Configuration
STAGING_URL=https://staging.example.com
PRODUCTION_URL=https://api.example.com
```

## Integration with CI/CD

### Example GitHub Actions Workflow

```yaml
name: Test KYC Endpoints

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    
    steps:
      - uses: actions/checkout@v2
      
      - name: Setup Node.js
        uses: actions/setup-node@v2
        with:
          node-version: '18'
      
      - name: Install dependencies
        run: npm install
      
      - name: Start ScyllaDB
        run: docker-compose up -d
      
      - name: Wait for database
        run: sleep 10
      
      - name: Initialize database
        run: npm run init-db
      
      - name: Start server
        run: npm start &
        
      - name: Wait for server
        run: sleep 5
      
      - name: Seed test data
        run: node scripts/seed-test-data.js
      
      - name: Run endpoint tests
        run: node scripts/test-endpoints.js local
      
      - name: Cleanup test data
        run: node scripts/cleanup-test-data.js --confirm
```

## Support

For issues or questions:
1. Check this documentation
2. Review script output messages
3. Check server logs
4. Verify database connection

## Summary

The testing infrastructure provides:
- ✅ No-cost testing with seeded data
- ✅ Easy cleanup of test records
- ✅ Admin interface for session management
- ✅ Multi-environment endpoint testing
- ✅ CI/CD integration ready









