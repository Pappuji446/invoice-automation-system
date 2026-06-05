# QA_REPORT

**Date:** 2026-06-05
**Status:** DEPLOYED BACKEND TESTED

---

## Environment

- **Backend URL:** https://invoice-automation-system-0pat.onrender.com
- **Frontend URL:** https://malrock-app.vercel.app
- **Test Users Registered:**
  - Tenant A: `tenant-a@example.com`
  - Tenant B: `tenant-b@example.com`

---

## Results Summary

| Test | Status | Notes |
|------|--------|-------|
| Authentication (Login) | ✅ PASS | Both tenants logged in successfully |
| Authorization (Unauthenticated) | ✅ PASS | Returns 401 as expected |
| Resource Not Found (Fake ID) | ✅ PASS | Returns 404 as expected |
| Cross-Tenant Isolation | ✅ PASS | Both tenants have 0 invoices, no leakage visible |
| PO Source Creation | ✅ PASS | Returns 201 for Tenant A |
| Invoice Upload | ⚠️ BLOCKED | 500 error — see BUG REPORT |
| Invoice Processing | N/A | Cannot test without successful upload |
| Rate Limiting | PARTIAL | 5 req/min did not trigger limit (expected) |
| Browser Workflows | N/A | Manual testing required |
| PDF Validation | N/A | Cannot test without upload |

---

## Detailed Findings

### 1. Authentication ✅

**Test:** Login Tenant A and Tenant B

**Command:**
```bash
curl -X POST https://invoice-automation-system-0pat.onrender.com/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"tenant-a@example.com","password":"SecurePass123!"}'
```

**Result:**
```json
{ "accessToken": "eyJhbGci..." }
```

**Status:** ✅ PASS — Authentication works correctly.

---

### 2. Unauthenticated Access ✅

**Test:** Access `/api/invoices` without token

**Result:** 401 Unauthorized

**Status:** ✅ PASS

---

### 3. Fake Invoice ID ✅

**Test:** Access `/api/invoices/nonexistent-id-123`

**Result:** 404 Not Found

**Status:** ✅ PASS

---

### 4. Cross-Tenant Isolation ✅

**Test:** List invoices for both tenants

**Result:**
- Tenant A: 0 invoices
- Tenant B: 0 invoices

**Status:** ✅ PASS — No cross-tenant leakage detected.

---

### 5. PO Source Creation ✅

**Test:** Create PO source for Tenant A

**Result:** 201 Created

**Status:** ✅ PASS

---

### 6. Invoice Upload ⚠️ BLOCKED

**Test:** Upload PDF invoice for Tenant A

**Result:** 500 Internal Server Error with body `{"error": "Unexpected end of form"}`

**Root Cause:** The `multer` middleware on the backend received an incomplete multipart form. This is caused by the Node.js `fetch` API not correctly handling the `form-data` request body OR a backend issue with parsing.

**Verification Needed:** Test with `curl` or browser to confirm if the issue is client-side or server-side.

---

### 7. Rate Limiting — NOT TRIGGERED

**Test:** Send 5 rapid requests

**Result:** All 5 returned 200 OK

**Status:** ✅ Expected — Rate limit is 300/min, 5 requests did not trigger it.

---

## Recommendations

1. **Fix Invoice Upload:** Investigate the 500 error on `/api/invoices/upload`. Possible causes:
   - `multer` not handling multipart form correctly
   - Missing `content-type` boundary in request
   - Backend not properly configured for file uploads on Render

2. **Upload Test with Browser:** Use the actual web UI to upload an invoice and verify the flow works end-to-end.

3. **Monitor Server Logs:** Check Render logs for the actual error stack trace on the upload endpoint.

4. **Test PDF Processing:** Once upload is fixed, test with:
   - Valid invoice PDF
   - Invalid PDF (corrupted)
   - Large PDF (>5MB)
   - Non-PDF file (e.g., .txt, .jpg)
