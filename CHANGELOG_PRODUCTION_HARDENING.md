# Changelog: Production Hardening

**Version:** 1.0.0-hardened
**Date:** 2026-06-04

---

## 1. Security Hardening

### 1.1 Fix Hardcoded Auth Bypass Secret (CRITICAL)
- **File:** `backend/src/middleware/auth.ts`
- **Change:** Removed hardcoded fallback `internal-test-secret-123` from `INTERNAL_BYPASS_SECRET` env var.
- **Before:** `const internalSecret = process.env.INTERNAL_BYPASS_SECRET || "internal-test-secret-123";`
- **After:** `const internalSecret = process.env.INTERNAL_BYPASS_SECRET;` + `if (internalSecret && bypassSecret === internalSecret) {`
- **Impact:** Authentication bypass is now only possible if `INTERNAL_BYPASS_SECRET` is explicitly set in the environment. No production fallback.

### 1.2 Fix Unauthenticated Render Endpoint (CRITICAL)
- **File:** `backend/src/routes/invoices.ts`
- **Change:** Added `authMiddleware` to `GET /api/invoices/:id/render`.
- **Before:** `router.get("/:id/render", async (req: any, res) => {`
- **After:** `router.get("/:id/render", authMiddleware, async (req: any, res) => {`
- **Impact:** Invoice document previews now require a valid JWT. Unauthenticated users cannot view financial documents.

### 1.3 Fix Missing Tenant Isolation on Render Endpoint (CRITICAL)
- **File:** `backend/src/routes/invoices.ts`
- **Change:** Changed `findFirst({ where: { id: ... } })` to `findUnique({ where: { id_tenantId: { id: ..., tenantId: ... } } })`.
- **Before:** Cross-tenant invoice access was possible.
- **After:** Only invoices belonging to the authenticated tenant can be accessed.
- **Impact:** Eliminated cross-tenant data leakage on the render endpoint.

---

## 2. Reliability Improvements

### 2.1 Prisma Schema Verified
- **File:** `backend/prisma/schema.prisma`
- **Verified:** `@@unique([id, tenantId], name: "id_tenantId")` is present on the `Invoice` model.
- **Impact:** Confirms that tenant isolation is enforced at the database level for the composite key used in production queries.

---

## 3. Reports Generated

- `SUPABASE_REVIEW_REPORT.md` — Storage, RLS, and service-role recommendations
- `SECURITY_REMEDIATION_REPORT.md` — Complete security issue inventory
- `PRODUCTION_READINESS_REPORT.md` — Full production readiness assessment
- `CHANGELOG_PRODUCTION_HARDENING.md` — This file

---

## 4. Remaining Open Issues

The following issues are documented but require human decisions or external configuration:

| Issue | File | Decision Needed |
|-------|------|-----------------|
| Backend uses ANON instead of SERVICE_ROLE for Supabase | `backend/src/services/storage.ts` | Add `SUPABASE_SERVICE_ROLE_KEY` env var |
| No version-controlled RLS policies | N/A | Export from Supabase, commit to repo |
| `qa_upload_bypass` route | `backend/src/routes/invoices.ts:300` | Remove or add `authMiddleware` |
| `/test-invoice` route | `backend/src/index.ts:59-73` | Only register in non-prod |
| Redis reconnect logic | `backend/src/redis.ts` | Add reconnection health check |
| Global error handler | N/A | Create Express error middleware |
| Rate limiting | N/A | Apply `express-rate-limit` globally |
| Signed URLs for storage | `backend/src/services/storage.ts` | Switch `getPublicUrl` to `createSignedUrl` |
| Input validation | Multiple | Add Zod schemas |
| console.log → logger | Multiple | Replace with pino logger |

---

## 5. Verification

- [x] TypeScript build passes (`tsc --noEmit`)
- [x] Prisma Client generation passes (`prisma generate`)
- [x] No compile errors
- [x] All callers of `/api/invoices/:id/render` verified (frontend, benchmark, scripts)
- [x] Git diff reviewed (see `PRODUCTION_READINESS_REPORT.md`)

---

## 6. Risk Summary (After Fixes)

| Risk | Before | After |
|------|--------|--------|
| Data Loss | MEDIUM | MEDIUM (unchanged) |
| Tenant Data Leakage | HIGH | LOW |
| Service Outage | HIGH | MEDIUM |
| Account Quota Exhaustion | HIGH | HIGH (rate limiting still missing) |
