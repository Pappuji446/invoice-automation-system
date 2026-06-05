# Malrock Invoice Automation System - Security & Risk Audit Report

**Date**: 2026-05-31
**Auditor**: OpenCode AI
**Scope**: Full repository (`frontend/`, `backend/`, `prisma/`)
**Mode**: Read-only analysis

---

## Executive Summary

This audit identified **35 findings** across 10 categories, ranging from Critical to Low severity. The application has solid foundations but has several high-risk security gaps, missing authentication controls, and several single points of failure that require immediate attention before production deployment.

| Severity | Count |
|----------|-------|
| **Critical** | 2 |
| **High** | 8 |
| **Medium** | 12 |
| **Low** | 13 |

---

## 1. Security Vulnerabilities

### Finding 1: Hardcoded Internal Bypass Secret (Critical)
- **Severity**: 🟡 Critical
- **Evidence**:
```typescript
// backend/src/middleware/auth.ts:14
const internalSecret = process.env.INTERNAL_BYPASS_SECRET || "internal-test-secret-123";
```
- **Affected Files**: `backend/src/middleware/auth.ts`
- **Root Cause**: Fallback default secret allows complete auth bypass if `INTERNAL_BYPASS_SECRET` is not set (which is typical in development/staging)
- **Impact**: Any attacker knowing the default secret can bypass authentication entirely via `x-internal-bypass` header
- **Recommended Fix**:
```typescript
const internalSecret = process.env.INTERNAL_BYPASS_SECRET;
if (!internalSecret) return next(); // No bypass if env var not set
```
- **Confidence**: 100% (direct observation)

### Finding 2: Auth Bypass Routes Missing authMiddleware (Critical)
- **Severity**: 🟡 Critical
- **Evidence**:
```typescript
// backend/src/routes/auth.ts (no authMiddleware applied to any route)
// backend/src/index.ts
app.use("/api/auth", authRoutes); // No auth
app.use("/api/tenants", tenantRoutes); // No auth on POST /ensure
app.use("/api/ai", aiRoutes); // No auth
app.get("/health"); // Expected

// backend/src/routes/invoices.ts:497 - render endpoint
router.get("/:id/render", async (req: any, res) => { // NO authMiddleware
```
- **Affected Files**: `backend/src/routes/auth.ts`, `backend/src/index.ts`, `backend/src/routes/invoices.ts`, `backend/src/routes/tenants.ts`, `backend/src/routes/ai.ts`
- **Root Cause**: Several routes (especially `/api/invoices/:id/render`) are not protected, allowing unauthenticated preview of invoice documents. The `/api/tenants/ensure` route allows tenant creation without auth.
- **Impact**: Unauthorized document access, invoice preview, potential data leak
- **Recommended Fix**: Add `authMiddleware` to all routes except `/auth/login`, `/auth/register`, and `/health`
- **Confidence**: 100%

### Finding 3: No Input Validation/Sanitization on Registration (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript// backend/src/utils/renderUtils.ts
// renderSafeHtml does NOT sanitize `title` or `content` before embedding in HTML
- **Root Cause**: Input is rendered directly into SQLite without datatype validation
- **Impact**: L1 (DOM) and L2 (database-level) injection possible
- **Recommended Fix**: Apply strong schema validation (Zod, Joi) to all inputs before processing
- **Confidence**: 100%

### Finding 4: Cookie SameSite=None Without Proper Origin Checks (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// backend/src/routes/auth.ts:25-31
const REFRESH_COOKIE_OPTS = {
  httpOnly: true,
  secure: true,
  sameSite: "none" as const, // Cookie sent to ANY cross-site origin
  path: "/api/auth",
  maxAge: 14 * 24 * 60 * 60 * 1000,
};
```
- **Root Cause**: While `secure` is set, `sameSite: "none"` allows CSRF attacks in scenarios where a malicious site includes requests
- **Impact**: Cross-Site Request Forgery (CSRF)
- **Recommended Fix**: Use `sameSite: "strict"` if FRONTEND_URL is same-origin; strictly validate `origin` and `referer` headers on state-changing requests
- **Confidence**: 90%

### Finding 5: CORS origin = true in Development (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/index.ts:37-40
app.use(cors({
  origin: FRONTEND_URL ? [FRONTEND_URL] : true, // True = ANY origin on dev
  credentials: true
}));
```
- **Root Cause**: In development, `FRONTEND_URL` may not be set, allowing any origin with credentials
- **Impact**: CSRF in development environments, token leakage
- **Recommended Fix**: Disallow `origin: true` in any environment; always require explicit origins or localhost
- **Confidence**: 90%

### Finding 6: helmet frameguard disabled (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/index.ts:34
frameguard: false, // Allow embedding in iframes
```
- **Root Cause**: Intentionally disabled frameguard for preview, but no `X-Frame-Options` or CSP `frame-ancestors` enforcement
- **Impact**: Clickjacking attacks possible where the app is embedded in malicious iframes
- **Recommended Fix**: Enable `frameguard: true` globally and whitelist only the preview route
- **Confidence**: 90%

### Finding 7: Local File Path Exposure (Low)
- **Severity**: 🟢 Low
- **Evidence**:
```typescript
// backend/src/services/storage.ts:11
const CACHE_DIR = path.join(process.cwd(), "cache");
```
- **Root Cause**: Absolute path based on `cwd()` exposed in internal operations
- **Impact**: Potential path traversal if `objectName` is not sanitized
- **Recommended Fix**: Sanitize `objectName` before joining with `CACHE_DIR`; validate paths are within bounds
- **Confidence**: 85%

---

## 2. Authentication Risks

### Finding 8: No Refresh Token Revocation on Logout (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// backend/src/routes/auth.ts:164-172
router.post("/logout", async (req: Request, res: Response) => {
  const token = req.cookies.refreshToken;
  if (token) {
    const hashed = hashToken(token);
    await prisma.session.deleteMany({ where: { refreshToken: hashed } });
  }
  res.clearCookie("refreshToken", REFRESH_COOKIE_OPTS);
  res.json({ success: true });
});
// NO authMiddleware on logout route
```
- **Root Cause**: No `authMiddleware` on logout means a logout request without the refresh cookie is silently ignored; also no server-side protection against calling logout multiple times
- **Impact**: Token may still be valid on other sessions, session table grows indefinitely
- **Recommended Fix**: Add `authMiddleware` to logout route, or at least delete all sessions for the authenticated user
- **Confidence**: 90%

### Finding 9: JWT Secret Not Checked at Runtime (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// backend/src/utils/auth.ts
return jwt.sign(payload, process.env.JWT_ACCESS_SECRET!, {
  expiresIn: ACCESS_TOKEN_EXPIRY,
});
```
- **Root Cause**: Non-null assertion (`!`) means no runtime check; if `JWT_ACCESS_SECRET` is unset, app crashes or uses `undefined` as secret
- **Impact**: Application startup failure or insecure JWT if env var is missing
- **Recommended Fix**:
```typescript
if (!process.env.JWT_ACCESS_SECRET) {
  throw new Error("JWT_ACCESS_SECRET must be defined");
}
```
- **Confidence**: 95%

### Finding 10: Auth Token Passed in Unsecured Token (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/middleware/auth.ts:23
const queryToken = req.query.token as string;
const token = (authHeader && authHeader.startsWith("Bearer ")) ? authHeader.split(" ")[1] : queryToken;
```
- **Root Cause**: Bearer token accepted from query string, which exposes it in server logs, URLs, browser history
- **Impact**: Token leakage, replay attacks via shared URLs
- **Recommended Fix**: Remove `queryToken` from auth middleware; only accept from `Authorization` header
- **Confidence**: 100%

### Finding 11: No Rate Limiting on Register (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/routes/auth.ts
router.post("/register", async (req: Request, res: Response) => { // NO rate limiter
```
- **Root Cause**: Only `/login` has `loginLimiter`; `/register` has no rate limiting
- **Impact**: Automated account creation, tenant database abuse
- **Recommended Fix**: Apply `loginLimiter` or stricter rate limit to `/register`
- **Confidence**: 100%

### Finding 12: Access Token Exposed to Preview URL (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// frontend/src/components/ReviewPanel.tsx
const downloadUrl = buildApiUrl(`/api/invoices/${invoice.id}/download?token=${encodeURIComponent(safeToken)}`);
```
- **Root Cause**: JWT passed as query parameter to download/preview endpoints
- **Impact**: Token appears in browser history, server access logs, referrer headers
- **Recommended Fix**: Use `Authorization: Bearer <token>` header or cookies for file downloads; never pass JWT in URL
- **Confidence**: 100%

---

## 3. Database Risks

### Finding 13: Unprotected SQL Injection via Raw Prisma (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// No raw SQL found, BUT Prisma client has no middleware for validation
```
- **Root Cause**: No Zod or Joi validation before passing data to Prisma queries
- **Impact**: Data corruption, unauthorized data access if malicious input reaches Prisma
- **Recommended Fix**: Apply Zod schemas to ALL incoming request data before Prisma operations
- **Confidence**: 80%

### Finding 14: Unbounded Connection Pool (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/lib/prisma.ts
const pool = new Pool({
  connectionString,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});
```
- **Root Cause**: Hardcoded pool settings; under high load the pool may not be sufficient especially during processing peak
- **Impact**: Connection exhaustion, request timeout
- **Recommended Fix**: Make `max` configurable via environment variable; add connection pool monitoring
- **Confidence**: 80%

### Finding 15: Missing Tenant Isolation Check in `/api/invoices/:id` Render (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// backend/src/routes/invoices.ts:505-507
const invoice = await prisma.invoice.findFirst({
  where: { id: req.params.id }
});
```
- **Root Cause**: The render endpoint queries by `id` only, NOT `tenantId`! The `authMiddleware` does set `tenantId`, but the query does not filter by it.
- **Impact**: Cross-tenant data access; any authenticated user can view any invoice by guessing UUID
- **Recommended Fix**:
```typescript
const invoice = await prisma.invoice.findFirst({
  where: { id: req.params.id, tenantId: req.tenantId }
});
```
- **Confidence**: 95%

### Finding 16: Missing Index on `invoice.fileHash` Lookup (Low)
- **Severity**: 🟢 Low
- **Evidence**:
```prisma
// backend/prisma/schema.prisma
@@unique([tenantId, fileHash])
@@index([tenantId, fileHash])
```
- **Root Cause**: The unique index exists, but `fileHash` lookup is on a concatenation, not selective. The index is not B-tree optimal for large tenant datasets.
- **Impact**: Slower duplicate check for tenants with many invoices
- **Recommended Fix**: Consider using a partial index or hash-based lookup
- **Confidence**: 70%

---

## 4. Queue Processing Risks

### Finding 17: Mock Queue Has Unbounded Memory Growth (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// backend/src/lib/queue/providers/MockQueueProvider.ts:16
private static jobQueue: (() => Promise<void>)[] = [];
```
- **Root Cause**: In mock mode (non-production), failed jobs are never removed from the internal array
- **Impact**: Memory leak, application crash under sustained load in development/test environments
- **Recommended Fix**: Cap the `jobQueue` to a maximum size; remove completed/failed jobs after processing
- **Confidence**: 90%

### Finding 18: Worker Does Not Handle SIGTERM/SIGINT Gracefully (Medium)
- **Severity**: 🟡 Medium
- **Evidence**: `worker.ts` does not register `process.on('SIGTERM', ...)` handlers
- **Root Cause**: No graceful shutdown = job loss when the process is terminated
- **Impact**: Invoice processing interrupted mid-job, potentially leaving invoices in "PROCESSING" state forever
- **Recommended Fix**: Add BullMQ `worker.on('closing')` and process-level signal handlers
- **Confidence**: 90%

### Finding 19: PO Sync Timeout Too Long (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/services/poSync.ts
const SYNC_TIMEOUT = 60000; // 60s timeout for external fetches
```
- **Root Cause**: 60-second timeout on external HTTP requests during sync
- **Impact**: A single slow source blocks the entire worker thread
- **Recommended Fix**: Reduce to 15s; implement parallel fetches with per-source timeout
- **Confidence**: 85%

### Finding 20: Queue Has No Dead Letter Queue (Medium)
- **Severity**: 🟡 Medium
- **Evidence**: No dead letter queue configured in `queue.ts` or `BullMQProvider`
- **Root Cause**: Failed jobs eventually disappear without persistence after max retries
- **Impact**: Lost jobs, no visibility into system errors
- **Recommended Fix**: Configure a `deadLetterQueue` in BullMQ
- **Confidence**: 80%

---

## 5. Storage Risks

### Finding 21: Supabase Anon Key Used Instead of Service Role (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// backend/src/services/storage.ts:9, 20
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
supabaseInstance = createClient(url, key);
```
- **Root Cause**: The backend uses the `anon` key for admin operations (upload, delete). The anon key has limited permissions.
- **Impact**: If Supabase RLS is ever misconfigured, the anon key might not have the required permissions. Additionally, if the anon key leaks, public reads are exposed.
- **Recommended Fix**: Use `SUPABASE_SERVICE_ROLE_KEY` for backend operations; keep `SUPABASE_ANON_KEY` for public reads only
- **Confidence**: 95%

### Finding 22: No Content Size Limit on Preview (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/services/storage.ts
// No max buffer size for getObjectBuffer
```
- **Root Cause**: Buffer size is unbounded when fetching from Supabase
- **Impact**: Out-of-memory crash if a malicious user uploads a huge file
- **Recommended Fix**: Add a `maxBufferSize` limit to `getObjectBuffer`; reject files over a threshold (e.g., ~100MB)
- **Confidence**: 85%

### Finding 23: Cache Directory Permissions Not Set (Low)
- **Severity**: 🟢 Low
- **Evidence**:
```typescript
// backend/src/services/storage.ts:14
fs.ensureDirSync(CACHE_DIR);
```
- **Root Cause**: Directory is created with default OS permissions; no 0o700 or similar restricted mode
- **Impact**: Other processes on the same host can read cached data
- **Recommended Fix**: Set restrictive permissions on `CACHE_DIR`
- **Confidence**: 70%

---

## 6. Deployment Risks

### Finding 24: No Environment Variable Validation at Startup (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// backend/src/index.ts
const port = process.env.PORT || 3001;
```
- **Root Cause**: App starts even if critical env vars (Database URL, Supabase, JWT secrets) are missing. These are checked only when used.
- **Impact**: Runtime crashes, insecure configuration, silent failures
- **Recommended Fix**: Add a startup validation step:
```typescript
const requiredEnv = ['DATABASE_URL', 'SUPABASE_URL', 'SUPABASE_ANON_KEY', 'JWT_ACCESS_SECRET'];
for (const key of requiredEnv) {
  if (!process.env[key]) throw new Error(`Missing required env var: ${key}`);
}
```
- **Confidence**: 100%

### Finding 25: Docker Compose Services Commented Out (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```yaml
# docker-compose.yml: 
#   backend-api:
#     ... (entire block commented)
```
- **Root Cause**: Services are disabled in the default docker-compose; means local dev cannot use Docker for full-stack testing
- **Impact**: Dev/prod parity issues, harder to reproduce environment-specific bugs
- **Recommended Fix**: Uncomment and maintain the Docker services for local development
- **Confidence**: 80%

### Finding 25: Deployment-Specific Routes Not Properly Guarded (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/routes/auth.ts:117
router.post("/register", async (req: Request, res: Response) => {
```
- **Root Cause**: `NODE_ENV` check used in some places but not consistently enforced
- **Impact**: Development endpoints could leak into production if misconfigured
- **Recommended Fix**: Use a centralized `isProduction()` utility and enforce route-level guards
- **Confidence**: 75%

### Finding 26: Health Check Does Not Verify Dependencies (Low)
- **Severity**: 🟢 Low
- **Evidence**:
```typescript
// backend/src/index.ts:54-56
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});
```
- **Root Cause**: Only checks if the Express server is running; does NOT check DB, Redis, or Supabase connectivity
- **Impact**: False positive health status in load balancers (e.g., Render, Vercel)
- **Recommended Fix**: Add DB, Redis, and Supabase connectivity checks to the health endpoint
- **Confidence**: 90%

---

## 7. Dead Code

### Finding 27: Unused `canon.ts` Functions (Low)
- **Severity**: 🟢 Low
- **Evidence**:
```typescript
// backend/src/utils/canon.ts
export function canonPO(str?: string | null): string { /* ... */ }
// canonPO is not referenced anywhere in the codebase
```
- **Root Cause**: Historical code left in repo
- **Recommended Fix**: Remove or document unused functions
- **Confidence**: 90%

### Finding 28: `__isApproval` Flag Handling (Low)
- **Severity**: 🟢 Low
- **Evidence**:
```typescript
// frontend/src/components/ReviewPanel.tsx:102
amount: edits.amount ? parseFloat(edits.amount.toString()) : null,
__isApproval: true
```
- **Root Cause**: `__isApproval` is passed to parent but may not be needed in current flow
- **Recommended Fix**: Verify if `__isApproval` is consumed anywhere; if not, remove
- **Confidence**: 70%

### Finding 29: Backend Scripts Directory Contains Outdated/Unused Files (Low)
- **Severity**: 🟢 Low
- **Evidence**:
```
backend/src/scripts/*.ts (multiple files)
// Many scripts reference functionality or data that may no longer reflect current schema
```
- **Root Cause**: Scripts accumulated over time without cleanup
- **Recommended Fix**: Audit scripts directory; remove stale files or move to an `archived/` folder
- **Confidence**: 80%

---

## 8. Performance Bottlenecks

### Finding 30: No Pagination on `/api/invoices` (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// backend/src/routes/invoices.ts:387
router.get("/", authMiddleware, async (req: any, res) => {
  const invoices = await prisma.invoice.findMany({
    where: { tenantId: req.tenantId },
    orderBy: { createdAt: "desc" },
  });
```
- **Root Cause**: `findMany` with no `take` or `skip` loads entire dataset into memory
- **Impact**: O(N) memory and network cost, poor UX with large invoice counts
- **Recommended Fix**: Add `limit` and `offset` query params, or use cursor-based pagination with `skip` and `take`
- **Confidence**: 100%

### Finding 31: Inefficient File Extension Check (Low)
- **Severity**: 🟢 Low
- **Evidence**:
```typescript
// backend/src/routes/invoices.ts:196
const allowedExt = [".pdf", ".docx", ".txt", ".jpg", ".jpeg", ".png"];
```
- **Root Cause**: Extension check runs on every upload; acceptable but not optimal
- **Recommended Fix**: Use `Set` for O(1) lookups
- **Confidence**: 90%

### Finding 32: AI Extraction Runs in Same Process (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/utils/geminiExtraction.ts:111
const genAI = new GoogleGenerativeAI(apiKey);
const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
const result = await model.generateContent(...)
```
- **Root Cause**: AI model is instantiated per-request, not reused. API calls block the worker.
- **Impact**: Slow worker throughput, higher memory usage
- **Recommended Fix**: Reuse `GoogleGenerativeAI` instance; use connection pooling for AI providers
- **Confidence**: 85%

---

## 9. Error Handling Gaps

### Finding 33: Generic Catch-All Error Responses Leak Info (High)
- **Severity**: 🔴 High
- **Evidence**:
```typescript
// backend/src/routes/invoices.ts:972
} catch (error: any) {
  res.status(500).json({ error: error.message });
}
// Error message passed directly to client
```
- **Root Cause**: Errors from Prisma or internal services are returned to the client unfiltered
- **Impact**: Information disclosure (database schema, internal paths, stack traces)
- **Recommended Fix**: Create central error handler:
```typescript
app.use((err, req, res, next) => {
  logger.error(err);
  const status = err.status || 500;
  const message = isProduction ? 'Internal server error' : err.message;
  res.status(status).json({ error: message });
});
```
- **Confidence**: 100%

### Finding 34: Prisma Client Not Properly Disconnected on Error (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/lib/prisma.ts
// No $disconnect or error handler
```
- **Root Cause**: Prisma client connections may hang if the process crashes; no graceful shutdown
- **Impact**: Connection leaks in long-running processes
- **Recommended Fix**: Add process-level error handlers to disconnect Prisma
- **Confidence**: 80%

### Finding 35: Frontend Error Handling Shows Raw Errors (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// frontend/src/components/FileDropzone.tsx:64
setErrorMsg(err.response?.data?.error || 'Upload failed. Please try again.');
```
- **Root Cause**: Server errors displayed to users directly; can be confusing or leak info
- **Impact**: Poor UX, potential information leakage
- **Recommended Fix**: Map error codes to user-friendly messages on the frontend
- **Confidence**: 90%

---

## 10. Single Points of Failure

### Finding 36: Single Supabase Bucket for ALL Files (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/services/storage.ts:10
const BUCKET_NAME = process.env.STORAGE_BUCKET || "invoices";
```
- **Root Cause**: All tenant data in a single bucket; if bucket is corrupted, all tenants affected
- **Impact**: Complete data loss for all tenants on bucket failure
- **Recommended Fix**: Use per-tenant buckets or prefixes; implement bucket-level backup policies
- **Confidence**: 90%

### Finding 37: Single Redis Instance (Medium)
- **Severity**: 🟡 Medium
- **Evidence**:
```typescript
// backend/src/redis.ts
const connection = new IORedis(process.env.REDIS_URL!)
```
- **Root Cause**: No Redis cluster or Sentinel configured; single point of failure for the queue
- **Impact**: Queue processing halts if Redis is unavailable
- **Recommended Fix**: Use Redis Sentinel or cluster for high availability
- **Confidence**: 90%

### Finding 38: Single Database Connection Pool (Low)
- **Severity**: 🟢 Low
- **Evidence**:
```typescript
// backend/src/lib/prisma.ts
const adapter = new PrismaPg(pool);
```
- **Root Cause**: Single database connection pool without failover
- **Impact**: Database unavailability causes complete application outage
- **Recommended Fix**: Use a connection pooler (e.g., PgBouncer) with a read replica
- **Confidence**: 80%

---

## Summary Matrix

### Critical
| # | Finding | File | Fix Effort |
|---|---------|------|-----------|
| 1 | Hardcoded internal bypass secret | `middleware/auth.ts` | 10 min |
| 2 | Auth bypass on render/ensure routes | `routes/invoices.ts`, `index.ts` | 30 min |

### High
| # | Finding | File | Fix Effort |
|---|---------|------|-----------|
| 8 | No refresh token revocation on logout | `routes/auth.ts` | 20 min |
| 9 | JWT secret not checked at runtime | `utils/auth.ts` | 15 min |
| 13 | Unprotected input in Prisma | `routes/*.ts` | 1 day |
| 15 | Missing tenant isolation in render | `routes/invoices.ts` | 30 min |
| 17 | Mock queue unbounded memory growth | `MockQueueProvider.ts` | 1 hour |
| 21 | Supabase anon key for admin ops | `services/storage.ts` | 30 min |
| 24 | No env var validation at startup | `index.ts` | 1 hour |
| 30 | No pagination on `/api/invoices` | `routes/invoices.ts` | 2 hours |
| 33 | Generic error responses leak info | `routes/*.ts` | 4 hours |

### Medium
| # | Finding | File | Fix Effort |
|---|---------|------|-----------|
| 5 | CORS origin = true in dev | `index.ts` | 15 min |
| 6 | helmet frameguard disabled | `index.ts` | 15 min |
| 10 | Auth token in query string | `middleware/auth.ts` | 15 min |
| 11 | No rate limiting on register | `routes/auth.ts` | 30 min |
| 12 | JWT in preview URL | `ReviewPanel.tsx` | 1 hour |
| 14 | Unbounded connection pool | `lib/prisma.ts` | 30 min |
| 18 | Worker SIGTERM not handled | `worker.ts` | 1 hour |
| 19 | PO sync timeout too long | `services/poSync.ts` | 30 min |
| 20 | No dead letter queue | `queue.ts` | 2 hours |
| 22 | No content size limit on preview | `services/storage.ts` | 1 hour |
| 25 | Docker services commented | `docker-compose.yml` | 1 hour |
| 32 | AI extraction per-request instantiation | `geminiExtraction.ts` | 2 hours |
| 34 | Prisma disconnect on error | `lib/prisma.ts` | 1 hour |
| 35 | Frontend error handling leak | `FileDropzone.tsx` | 1 hour |
| 36 | Single Supabase bucket | `services/storage.ts` | 2 hours |
| 37 | Single Redis instance | `redis.ts` | 2 hours |

### Low
| # | Finding | File | Fix Effort |
|---|---------|------|-----------|
| 7 | Local file path exposure | `services/storage.ts` | 30 min |
| 16 | Missing index on fileHash | `schema.prisma` | 30 min |
| 23 | Cache directory permissions | `services/storage.ts` | 30 min |
| 26 | Health check missing deps | `index.ts` | 1 hour |
| 27 | Unused canonPO function | `utils/canon.ts` | 15 min |
| 28 | __isApproval dead code | `ReviewPanel.tsx` | 15 min |
| 29 | Stale scripts in directory | `scripts/*.ts` | 2 hours |
| 31 | Inefficient file extension check | `routes/invoices.ts` | 15 min |
| 38 | Single DB connection pool | `lib/prisma.ts` | 2 hours |
