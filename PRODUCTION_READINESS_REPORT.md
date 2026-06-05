# Production Readiness Report

**Date:** 2026-06-04
**System:** Full-stack invoice processing application (Valeron/Malrock)
**Scope:** Backend, frontend, database, infrastructure, deployment, monitoring, reliability
**Reviewer:** Production Readiness Review

---

## Executive Summary

The system has **3 CRITICAL** and **5 HIGH** severity production blockers that must be addressed before production deployment. The system is functional for development/staging but has gaps in security, reliability, and observability that make it unready for production workloads.

---

## Critical Issues (Must Fix Before Production)

### CR-1: Backend Uses Supabase ANON Key Instead of Service Role Key
- **Severity:** CRITICAL
- **File:** `backend/src/services/storage.ts:9,20`
- **Evidence:**
```typescript
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
supabaseInstance = createClient(url, key); // key is ANON_KEY
```
- **Business Impact:** RLS policies block backend storage operations. Invoice uploads/downloads fail, blocking the entire processing pipeline.
- **Recommended Fix:** Use `SUPABASE_SERVICE_ROLE_KEY` for backend. Keep `SUPABASE_ANON_KEY` only for frontend.
- **Confidence:** 99%

### CR-2: `/api/invoices/:id/render` Was Unauthenticated and Missing Tenant Isolation
- **Severity:** CRITICAL
- **File:** `backend/src/routes/invoices.ts:497-507`
- **Evidence:** See `SECURITY_REMEDIATION_REPORT.md` Findings 2.1 and 3.1.
- **Status:** FIXED in current commit.
- **Business Impact:** Cross-tenant document exposure. Financial documents accessible without authentication.

### CR-3: Hardcoded Auth Bypass Secret
- **Severity:** CRITICAL
- **File:** `backend/src/middleware/auth.ts:14`
- **Evidence:** See `SECURITY_REMEDIATION_REPORT.md` Finding 1.1.
- **Status:** FIXED in current commit.
- **Business Impact:** Complete authentication bypass possible if env var not set.

---

## High Issues (Must Fix Within Sprint)

### HI-1: No Version-Controlled RLS Policies
- **Severity:** HIGH
- **Evidence:** No `supabase/migrations/` or policy files in repository.
- **Business Impact:** RLS policies are managed manually in Supabase UI. Accidental changes or deletions cannot be recovered. This is the root cause of the "new row violates row-level security policy" error.
- **Recommended Fix:** Export policies to SQL files, version control them, and deploy via `supabase-cli` in CI/CD.
- **Confidence:** 99%

### HI-2: `qa_upload_bypass` Route Unauthenticated
- **Severity:** HIGH
- **File:** `backend/src/routes/invoices.ts:300`
- **Evidence:**
```typescript
router.post("/qa_upload_bypass", upload.single("file"), async (req: any, res) => {
```
- **Business Impact:** Unauthenticated file uploads. Could be used to exhaust storage quota or inject malicious PDFs.
- **Recommended Fix:** Remove route in production, or add `authMiddleware`.
- **Confidence:** 99%

### HI-3: `/test-invoice` Route Registered in Production
- **Severity:** HIGH
- **File:** `backend/src/index.ts:59-73`
- **Evidence:** Route is registered unconditionally. The production check is inside the handler.
- **Business Impact:** If `NODE_ENV` is misconfigured, this becomes an unauthenticated job injection endpoint.
- **Recommended Fix:** Only register the route when `NODE_ENV !== "production"`.
- **Confidence:** 95%

### HI-4: Redis Connection Has No Retry/Reconnect Logic
- **Severity:** HIGH
- **File:** `backend/src/redis.ts:4-8`
- **Evidence:**
```typescript
const connection = new IORedis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  tls: {}
});
```
- **Business Impact:** If Redis is temporarily unavailable (e.g., during an Upstash maintenance window), the worker will crash and not recover. Jobs will stall.
- **Recommended Fix:** Add reconnection logic, exponential backoff, and a health check endpoint.
- **Confidence:** 90%

### HI-5: No Centralized Error Handling / Global Catch-All
- **Severity:** HIGH
- **Evidence:** Express routes use per-route `try/catch` with `res.status(500).json({ error: error.message })`. There is no global error handling middleware.
- **Business Impact:** Unhandled promise rejections can crash the server. Stack traces may leak in non-production environments.
- **Recommended Fix:** Add an Express global error handling middleware at the end of the middleware stack.
- **Confidence:** 90%

---

## Medium Issues (Should Fix Before Scale)

### MI-1: No Rate Limiting on Most Routes
- **Severity:** MEDIUM
- **Evidence:** Only `/api/auth/login` has `express-rate-limit`. Other routes (upload, render, download, metrics) have no rate limiting.
- **Business Impact:** Vulnerable to brute force, DDoS, and storage exhaustion attacks.
- **Recommended Fix:** Apply `express-rate-limit` globally or per-route. Use `slowDown` for expensive operations.
- **Confidence:** 95%

### MI-2: Public URLs for Storage Instead of Signed URLs
- **Severity:** MEDIUM
- **File:** `backend/src/services/storage.ts:162-166`
- **Evidence:**
```typescript
const { data: publicUrlData } = getSupabaseClient().storage.from(BUCKET_NAME).getPublicUrl(objectName);
return publicUrlData.publicUrl;
```
- **Business Impact:** Once a public URL is generated, it is accessible forever (or until the object is deleted). There is no access control.
- **Recommended Fix:** Use `createSignedUrl()` with a short expiry (e.g., 1 hour) instead of `getPublicUrl()`.
- **Confidence:** 90%

### MI-3: `maxRetriesPerRequest: null` in Redis
- **Severity:** MEDIUM
- **File:** `backend/src/redis.ts:5`
- **Evidence:** `maxRetriesPerRequest: null` means BullMQ commands will wait forever if Redis is down.
- **Business Impact:** Worker threads may hang indefinitely during Redis outages.
- **Recommended Fix:** Set `maxRetriesPerRequest: 3` and handle connection errors.
- **Confidence:** 90%

### MI-4: No Input Validation on Most Routes
- **Severity:** MEDIUM
- **Evidence:** Routes accept `req.body` and `req.params` without validation (e.g., Zod schemas). Only basic checks like `if (!email || !password)` exist.
- **Business Impact:** Vulnerable to injection, malformed data, and unexpected errors.
- **Recommended Fix:** Add Zod schemas for all request bodies, params, and queries.
- **Confidence:** 95%

### MI-5: `console.log` Used in Production Code
- **Severity:** MEDIUM
- **Files:** `backend/src/worker.ts:16,50,207,208,209,210,391,392`, `backend/src/index.ts:71,83`
- **Evidence:**
```typescript
console.log("WORKER PICKED JOB:", job.id);
```
- **Business Impact:** `console.log` bypasses the structured logger (pino). Logs are not JSON-formatted, not aggregated, and not searchable in log platforms.
- **Recommended Fix:** Replace all `console.log/error/warn` with `logger.info/warn/error`.
- **Confidence:** 99%

---

## Low Issues (Nice to Have)

### LO-1: No Health Check for Worker
- **Severity:** LOW
- **Evidence:** The `/health` endpoint only checks the API server. There is no health endpoint for the BullMQ worker.
- **Recommended Fix:** Add a `/health` or `/health/worker` endpoint that checks queue depth, Redis connectivity, and recent job success rate.
- **Confidence:** 90%

### LO-2: `pnpm-lock.yaml` or `yarn.lock` Not Found
- **Severity:** LOW
- **Evidence:** Only `package.json` exists. No lock file is present in the repository.
- **Business Impact:** Dependency versions may drift between builds, causing "works on my machine" issues.
- **Recommended Fix:** Commit `package-lock.json` (or `pnpm-lock.yaml` / `yarn.lock`).
- **Confidence:** 95%

### LO-3: No CI/CD Configuration
- **Severity:** LOW
- **Evidence:** No `.github/workflows/`, `.gitlab-ci.yml`, or similar CI configuration.
- **Business Impact:** Manual deployments only. No automated testing, building, or deployment.
- **Recommended Fix:** Create a GitHub Actions or GitLab CI pipeline for build, test, and deploy.
- **Confidence:** 95%

---

## Risk Estimates

| Risk | Level | Rationale |
|------|-------|-----------|
| Data Loss | MEDIUM | No backup/restore strategy. Neon does not guarantee point-in-time recovery on free tier. |
| Tenant Data Leakage | LOW (after fixes) | Was HIGH before authentication and tenant isolation fixes on `/render` endpoint. |
| Service Outage | MEDIUM | Redis single point of failure. No worker health checks. Storage can block uploads. |
| Account Quota Exhaustion | HIGH | Unauthenticated `qa_upload_bypass` + no global rate limiting = easy quota exhaustion. |

---

## Summary Table

| ID | Issue | Severity | Status |
|----|-------|----------|--------|
| CR-1 | Supabase ANON key for backend | CRITICAL | Open |
| CR-2 | Render endpoint unauthenticated | CRITICAL | Fixed |
| CR-3 | Hardcoded bypass secret | CRITICAL | Fixed |
| HI-1 | No version-controlled RLS policies | HIGH | Open |
| HI-2 | QA upload bypass unauthenticated | HIGH | Open |
| HI-3 | Test endpoint in production | HIGH | Open |
| HI-4 | Redis no reconnect logic | HIGH | Open |
| HI-5 | No global error handler | HIGH | Open |
| MI-1 | No rate limiting (most routes) | MEDIUM | Open |
| MI-2 | Public storage URLs | MEDIUM | Open |
| MI-3 | Redis maxRetriesPerRequest: null | MEDIUM | Open |
| MI-4 | No input validation | MEDIUM | Open |
| MI-5 | console.log in production | MEDIUM | Open |
| LO-1 | No worker health endpoint | LOW | Open |
| LO-2 | No lock file | LOW | Open |
| LO-3 | No CI/CD | LOW | Open |
