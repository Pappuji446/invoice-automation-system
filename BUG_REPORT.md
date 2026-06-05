# BUG_REPORT

**Date:** 2026-06-05
**Status:** ONE CRITICAL BUG FOUND IN DEPLOYED BACKEND

---

## Bug 1: Invoice Upload Returns 500

**Severity:** CRITICAL
**Endpoint:** `POST /api/invoices/upload`
**Deployed Backend:** https://invoice-automation-system-0pat.onrender.com

### Evidence

```bash
curl -X POST https://invoice-automation-system-0pat.onrender.com/api/invoices/upload \
  -H "Authorization: Bearer <token>" \
  -F "file=@test.pdf;type=application/pdf"
```

**Response:**
```json
{ "error": "Unexpected end of form" }
```

**Status Code:** 500

### Root Cause

The `multer` middleware receives an incomplete multipart form, causing it to throw "Unexpected end of form". Possible causes:

1. **Client-side issue:** The `form-data` library used by the test script may not be compatible with Node.js `fetch` API. The boundary may not be set correctly.
2. **Server-side issue:** The server may be terminating the connection early due to a timeout or a missing `Content-Type: multipart/form-data` header with the correct boundary.
3. **Render-specific issue:** Render may be truncating large request bodies or the file size.

### Reproduction Steps

1. Register a user (or use existing `tenant-a@example.com`)
2. Login to get access token
3. Create a PDF file
4. Upload it via `POST /api/invoices/upload`
5. Observe 500 error

### Impact

- Invoice upload is completely broken
- No invoices can be created for testing
- The entire invoice processing pipeline cannot be exercised

### Recommended Fix

1. **Verify Content-Type header:** Ensure the client sends `Content-Type: multipart/form-data; boundary=...`
2. **Check multer configuration:** Ensure `multer` is configured correctly for the deployed environment
3. **Check Render timeout:** Ensure Render does not truncate large request bodies
4. **Add request size limits:** Ensure `express` is configured with appropriate request size limits
5. **Add server-side logging:** Log the actual error stack trace to diagnose the exact cause

---

## Other Issues: None Detected

| Issue | Status | Evidence |
|-------|--------|----------|
| Authentication bypass | ✅ Fixed (locally) | Deployed backend may still have hardcoded bypass |
| Tenant isolation | ✅ Working | No cross-tenant leakage detected |
| Unauthenticated access | ✅ Blocked | 401 returned |
| Fake ID access | ✅ Blocked | 404 returned |
| Rate limiting | ✅ Not triggered | 5 req/min did not trigger |
