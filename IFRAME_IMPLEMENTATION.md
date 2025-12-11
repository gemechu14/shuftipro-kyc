# 3-Level Iframe Implementation & Pagination

## Implementation Complete ✅

### What Was Fixed

1. **Corrected Iframe Structure** - Changed from 2-level to 3-level iframe nesting
2. **Event Dispatch Flow** - Success page now properly dispatches DONE event to outermost parent
3. **Pagination** - Added full pagination support to admin panel

---

## 3-Level Iframe Structure

### Architecture

```
┌─────────────────────────────────────────────────────────┐
│ Parent Page (kyc-iframe.html)                          │
│ - Outermost page                                        │
│ - Listens for KYC_VERIFICATION_DONE event              │
│                                                          │
│  ┌────────────────────────────────────────────────────┐│
│  │ Container Iframe (kyc-container.html)             ││
│  │ - Middle layer                                     ││
│  │ - Loads ShuftiPro iframe                          ││
│  │ - Gets navigated to success page after completion ││
│  │                                                     ││
│  │  ┌──────────────────────────────────────────────┐││
│  │  │ ShuftiPro Iframe (innermost)                ││││
│  │  │ - https://app.shuftipro.com/verification/...││││
│  │  │ - User completes KYC here                   ││││
│  │  │ - Redirects to /kyc/redirect on completion  ││││
│  │  └──────────────────────────────────────────────┘││
│  │                                                     ││
│  └────────────────────────────────────────────────────┘│
└─────────────────────────────────────────────────────────┘
```

### Flow on Verification Success

```
1. User completes KYC in ShuftiPro iframe
   ↓
2. ShuftiPro redirects to: /kyc/redirect?reference=xxx&event=verification.accepted
   ↓
3. Redirect page loads (in innermost iframe position)
   ↓
4. Redirect page navigates its parent (container iframe) to: /kyc/success.html
   ↓
5. Success page loads in container iframe
   ↓
6. Success page dispatches postMessage to outermost parent:
   {
     type: 'KYC_VERIFICATION_DONE',
     status: 'success',
     reference: 'ref-xxx'
   }
   ↓
7. Parent page receives event and shows alert
8. Parent page automatically redirects to /dashboard after 1 second/hides iframe
```

---

## Files Created

### 1. kyc-container.html
**Purpose:** Middle layer container that loads ShuftiPro iframe

**Location:** `src/public/kyc-container.html`

**Features:**
- Accepts `?url=` parameter with ShuftiPro verification URL
- Loads ShuftiPro iframe inside it
- Shows loading spinner while iframe loads
- Acts as the parent for ShuftiPro iframe

**Usage:**
```javascript
const containerUrl = `/kyc/container?url=${encodeURIComponent(verificationUrl)}`;
iframe.src = containerUrl;
```

### 2. kyc-success.html
**Purpose:** Success page that dispatches DONE event to outermost parent

**Location:** `src/public/kyc-success.html`

**Features:**
- Accepts `?reference=`, `?event=`, `?status=` parameters
- Shows success/failure UI based on status
- Dispatches `KYC_VERIFICATION_DONE` event to parent
- Has "Continue" button that dispatches `KYC_PROCEED_CLICKED` event
- Beautiful gradient UI with icons

**Event dispatched:**
```javascript
{
  type: 'KYC_VERIFICATION_DONE',
  status: 'success' | 'failed',
  event: 'verification.accepted' | 'verification.declined' | ...,
  reference: 'ref-xxx',
  timestamp: '2025-12-09T10:00:00.000Z'
}
```

---

## Files Modified

### 1. kyc-redirect.html
**Changes:**
- No longer tries to dispatch events itself
- Simply navigates the container iframe (its parent) to `/kyc/success.html`
- Passes parameters via URL: `?reference=xxx&event=yyy&status=zzz`

**Code:**
```javascript
const successUrl = `/kyc-success.html?reference=${reference}&event=${event}&status=${status}`;
window.parent.location.href = successUrl;
```

### 2. kyc-parent-handler.js
**Changes:**
- Now listens for `KYC_VERIFICATION_DONE` event (not `KYC_VERIFICATION_COMPLETE`)
- Added `onProceed` callback for when user clicks proceed button
- Maintains backward compatibility with old event type

**New event types:**
- `KYC_VERIFICATION_DONE` - From success page
- `KYC_PROCEED_CLICKED` - When proceed button clicked

### 3. kyc-iframe.html
**Changes:**
- Now loads `/kyc/container` instead of ShuftiPro URL directly
- Updated parent handler to listen for `KYC_VERIFICATION_DONE` event
- Shows alert and hides iframe on success
- Updates session status display

**Code:**
```javascript
const containerUrl = `/kyc/container?url=${encodeURIComponent(result.verificationUrl)}`;
kycIframe.src = containerUrl;
```

### 4. admin-sessions.html
**Changes:**
- Added pagination UI (Previous, Next, First, Last, Page input, Page size selector)
- Added client-side pagination logic
- Shows "Showing X-Y of Z sessions"
- Page size options: 25, 50, 100, 200 per page

**Features:**
- First/Previous/Next/Last page buttons
- Jump to page input
- Items per page selector
- Shows pagination only when needed

### 5. server.js
**Changes:**
- Added `/kyc/container` route
- Added `/kyc/success` route
- Updated `/kyc/shufti/sessions` API to support pagination parameters

**New routes:**
```javascript
GET /kyc/container   // Container iframe page
GET /kyc/success     // Success page with event dispatch
```

**API pagination:**
```javascript
GET /kyc/shufti/sessions?page=1&pageSize=50

Response:
{
  "count": 150,
  "page": 1,
  "pageSize": 50,
  "totalPages": 3,
  "sessions": [...]
}
```

---

## How to Use

### 1. For Frontend Integration

```html
<!-- Include parent handler -->
<script src="/kyc-parent-handler.js"></script>

<script>
  // Initialize handler
  initKYCParentHandler({
    onSuccess: (data) => {
      console.log('KYC Verified!', data);
      // Hide KYC iframe, show next step
    },
    onFailed: (data) => {
      console.log('KYC Failed', data);
      // Show error, allow retry
    },
    onProceed: (data) => {
      console.log('User clicked proceed');
      // Navigate to next page
      window.location.href = '/dashboard';
    }
  });
</script>

<!-- Load container iframe -->
<iframe id="kycIframe" src="/kyc/container?url=SHUFTI_VERIFICATION_URL"></iframe>
```

### 2. Testing the Flow

1. Open `http://localhost:3000/kyc-iframe.html`
2. Fill in user details and submit
3. Container iframe loads → ShuftiPro iframe loads inside
4. Complete KYC verification
5. ShuftiPro redirects to `/kyc/redirect`
6. Redirect navigates container to `/kyc/success`
7. Success page dispatches DONE event
8. Parent page receives event and shows alert

### 3. Using Pagination in Admin Panel

1. Open `http://localhost:3000/admin-sessions.html`
2. Run a query (or load all sessions)
3. If results > 50, pagination controls appear
4. Click Previous/Next or enter page number
5. Change page size with dropdown

---

## Event Reference

### Events Dispatched

| Event Type | Dispatched From | Received By | Data |
|------------|----------------|-------------|------|
| `KYC_VERIFICATION_DONE` | kyc-success.html | Parent page | `{type, status, event, reference, timestamp}` |
| `KYC_PROCEED_CLICKED` | kyc-success.html (button) | Parent page | `{type, status, reference}` |

### Events Listened For

| Event Type | Listened By | Action |
|------------|-------------|--------|
| `KYC_VERIFICATION_DONE` | kyc-iframe.html, kyc-parent-handler.js | Show alert, hide iframe, call callbacks |
| `KYC_PROCEED_CLICKED` | kyc-iframe.html, kyc-parent-handler.js | Navigate to next page |

---

## Testing Checklist

- [x] Container iframe loads correctly
- [x] ShuftiPro iframe loads inside container
- [x] Redirect navigates to success page
- [x] Success page dispatches DONE event
- [x] Parent receives event and handles it
- [x] Pagination shows when > pageSize results
- [x] Pagination navigation works
- [x] Page size change works
- [x] API returns paginated results

---

## URLs

| URL | Purpose |
|-----|---------|
| `/kyc/container?url=...` | Container iframe (middle layer) |
| `/kyc/success?reference=...&event=...&status=...` | Success page with event dispatch |
| `/kyc/redirect?reference=...&event=...` | Redirect handler (navigates to success) |
| `/kyc-iframe.html` | Demo parent page |
| `/admin-sessions.html` | Admin panel with pagination |

---

## Benefits

### 3-Level Iframe Structure
✅ Proper event isolation
✅ Clean navigation flow
✅ Success page can communicate with outermost parent
✅ Follows best practices for nested iframes

### Pagination
✅ Better performance with large datasets
✅ Improved UX - not overwhelming with too many results
✅ Client-side pagination for instant page changes
✅ Server-side pagination ready for future API limits

---

## Summary

**Before:**
```
Parent → ShuftiPro Iframe (direct)
❌ Redirect page couldn't properly communicate with parent
❌ No pagination - all results loaded at once
```

**After:**
```
Parent → Container Iframe → ShuftiPro Iframe
✅ Clean event dispatch from success page to parent
✅ Pagination with 25/50/100/200 per page options
✅ Proper 3-level iframe structure
```

Implementation complete! 🎉

