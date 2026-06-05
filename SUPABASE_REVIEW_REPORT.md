# Supabase Review Report

**Date:** 2026-06-04
**Scope:** Supabase Storage, RLS policies, bucket configuration, and service-role usage
**Reviewer:** Production Readiness Review

---

## 1. Bucket Configuration

### Evidence
- **File:** `backend/src/services/storage.ts`
- **Line 8-9:** `const SUPABASE_URL = process.env.SUPABASE_URL; const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;`
- **Line 10:** `const BUCKET_NAME = process.env.STORAGE_BUCKET || "invoices";`

### Finding 1.1: Backend Uses ANON_KEY Instead of SERVICE_ROLE_KEY
- **Severity:** CRITICAL
- **Evidence:** `backend/src/services/storage.ts:9,20` — backend server uses `SUPABASE_ANON_KEY` to create a Supabase client. This means all storage operations respect RLS policies, which can block backend uploads/downloads if policies are misconfigured.
- **Business Impact:** Storage failures can block invoice processing pipeline. Workers cannot download files. Uploads fail with 403/RLS errors.
- **Recommended Fix:** Add `SUPABASE_SERVICE_ROLE_KEY` to `.env.example`. Create a second Supabase client using the service role key for backend operations. Keep the anon key for frontend-only operations.
- **Confidence:** 99%

### Finding 1.2: Bucket Name Defaults to "invoices"
- **Severity:** LOW
- **Evidence:** `backend/src/services/storage.ts:10` — fallback bucket name is hardcoded to `"invoices"`.
- **Business Impact:** Minimal if env var is set. If not set, operations may fail or target the wrong bucket.
- **Recommended Fix:** Make `STORAGE_BUCKET` a required env var (no fallback) and fail fast if missing.
- **Confidence:** 90%

---

## 2. RLS Policies

### Evidence
- **File:** `backend/src/services/storage.ts:36` — checks if bucket exists via `getSupabaseClient().storage.getBucket(BUCKET_NAME)`
- No RLS policy configuration files found in the repository.

### Finding 2.1: No RLS Policy Configuration in Repository
- **Severity:** HIGH
- **Evidence:** No `supabase/migrations/`, `supabase/policies/`, or similar files exist in the repo. RLS policies are not version-controlled.
- **Business Impact:** If a developer or DBA accidentally changes RLS policies in the Supabase UI, there is no way to recover, audit, or redeploy them. This caused the "new row violates row-level security policy" error previously.
- **Recommended Fix:** 
  1. Export existing RLS policies from Supabase using `supabase db dump` or the SQL editor.
  2. Save them to `supabase/migrations/` or `infrastructure/supabase/policies.sql`.
  3. Use `supabase-cli` or a migrations framework to deploy policies in CI/CD.
- **Confidence:** 99%

### Finding 2.2: "new row violates row-level security policy" Root Cause
- **Severity:** HIGH
- **Evidence:** The error occurs when the backend (using ANON_KEY) tries to upload a file without a valid authenticated user context. The anon client respects RLS, which may require `auth.uid() = user_id` or similar. Since backend has no auth session, the insert is rejected.
- **Business Impact:** Invoice uploads fail silently or with 500 errors, blocking the entire processing pipeline.
- **Recommended Fix:** Use the service role key for all backend storage operations. Service role bypasses RLS by design.
- **Confidence:** 95%

---

## 3. Storage Access Patterns

### Evidence
- **File:** `backend/src/services/storage.ts:138-142`
```typescript
const { data, error } = await getSupabaseClient().storage
  .from(BUCKET_NAME)
  .upload(objectName, buffer, {
    contentType,
    upsert: true,
  });
```

### Finding 3.1: Public URL Generation Without Access Control
- **Severity:** MEDIUM
- **Evidence:** `backend/src/services/storage.ts:162-166` — `getPublicUrl()` is used to generate download URLs.
- **Business Impact:** Anyone with the URL can access the file (no signed URLs or time-limited access). If the bucket is public, invoice documents are world-readable.
- **Recommended Fix:** 
  - If bucket is NOT public: use `createSignedUrl()` with expiry (e.g., 1 hour) instead of `getPublicUrl()`.
  - If bucket IS public: enforce at the application level that only authenticated tenants can access the `/api/invoices/:id/download` route (already has `authMiddleware`, which is good).
- **Confidence:** 90%

---

## 4. Service Role vs Anon Key Usage Matrix

| Component | Current Key | Should Be | Risk |
|-----------|------------|-----------|------|
| Backend uploads | `SUPABASE_ANON_KEY` | `SUPABASE_SERVICE_ROLE_KEY` | RLS blocks uploads |
| Backend downloads | `SUPABASE_ANON_KEY` | `SUPABASE_SERVICE_ROLE_KEY` | RLS blocks downloads |
| Backend deletion | `SUPABASE_ANON_KEY` | `SUPABASE_SERVICE_ROLE_KEY` | RLS blocks deletions |
| Frontend direct access | N/A (goes through API) | N/A | Low |

---

## Summary of Risks

| Risk | Level | Cause |
|------|-------|-------|
| Storage operations blocked by RLS | HIGH | Backend uses anon key |
| No version-controlled RLS policies | HIGH | Policies only in Supabase UI |
| Public URLs expose files | MEDIUM | `getPublicUrl()` instead of signed URLs |
| Fallback bucket name | LOW | Hardcoded default |

