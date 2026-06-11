# Production Outage Response Report

## Incident: Worker Startup Failure on Render

**Date:** 2025-06-12
**Status:** Fix deployed, awaiting Render build confirmation
**Severity:** Priority 1 — invoices stuck in PROCESSING, no worker processing jobs

---

## 1. Problem Statement

**Observed Error (Render logs):**
```
Error: BullMQ: Your redis options maxRetriesPerRequest must be null.
  at RedisConnection.checkBlockingOptions
  at new Worker(...)
  at /usr/src/app/dist/worker.js:21
```

**Impact:**
- Production API (invoice upload) works correctly
- Invoices are queued to Redis successfully
- Worker never starts, so invoices remain in `PROCESSING` permanently
- PO sync jobs never run

---

## 2. Root Cause Investigation

### Audit Methodology
1. Searched entire codebase for `new IORedis(`, `new Redis(`, `maxRetriesPerRequest`, `new Worker(`
2. Read all files involved in the Redis → BullMQ connection chain
3. Compared source code (`src/`) with compiled code (`dist/`)
4. Checked `package.json` and `package-lock.json` for dependency versions

### Audit Findings

| Component | Source Code | Compiled `dist/` | Status |
|-----------|------------|-----------------|--------|
| `src/redis.ts` | `maxRetriesPerRequest: null` ✅ | `maxRetriesPerRequest: null` ✅ | Correct locally |
| `src/worker.ts` (invoice) | Uses shared `connection` singleton | `connection: redis_1.default` ✅ | Correct locally |
| `src/worker.ts` (po-sync) | Uses shared `connection` singleton | `connection: redis_1.default` ✅ | Correct locally |
| `BullMQProvider` (Queue) | Uses shared `connection` singleton | `connection: redis_1.default` ✅ | Correct locally |
| Additional Redis instances | 0 | 0 | No duplicates |

**Conclusion from audit:** The source code is correct. The local compiled code is correct. The worker starts successfully in local testing.

**Remaining hypothesis:** Production is running a stale `dist/` build from before the `maxRetriesPerRequest: null` fix was introduced.

---

## 3. Actions Taken

### Step 1 — Audit (completed)
- File: `AUDIT_VERIFICATION.md` (separate report)
- Verified all Redis connection points
- Verified all BullMQ Worker/Queue instantiations
- Confirmed only ONE `new IORedis()` exists in the entire codebase

### Step 2 — Added Runtime Diagnostics
Modified `backend/src/redis.ts` to log the exact runtime state of `maxRetriesPerRequest`:
```typescript
// TEMPORARY DIAGNOSTIC — remove after verification
try {
  const ioredisInfo = require("ioredis/package.json");
  console.log("[DIAG] ioredis version:", ioredisInfo.version);
  console.log("[DIAG] connection.options:", JSON.stringify(connection.options, null, 2));
  console.log("[DIAG] maxRetriesPerRequest:", connection.options.maxRetriesPerRequest);
  console.log("[DIAG] typeof maxRetriesPerRequest:", typeof connection.options.maxRetriesPerRequest);
} catch (e: any) {
  console.error("[DIAG] Failed to log redis diagnostics:", e.message);
}
```

Modified `backend/src/worker.ts` to log before each Worker constructor:
```typescript
console.log("[DIAG] worker.ts loaded — connection.options.maxRetriesPerRequest:", (connection as any).options?.maxRetriesPerRequest);
console.log("[DIAG] typeof:", typeof (connection as any).options?.maxRetriesPerRequest);
// ...
console.log("[DIAG] About to create invoice-queue Worker");
const worker = new Worker(
// ...
console.log("[DIAG] About to create po-sync Worker");
const poSyncWorker = new Worker(
```

### Step 3 — Single-Service Deployment Fix
Modified `backend/src/index.ts` to start the worker inside the same API process (required for Render Free Tier, which only allows one service):
```typescript
if (require.main === module) {
  startServer();

  // Start the invoice worker in the same process (single-service deployment)
  try {
    require("./worker");
    logger.info("Invoice worker initialized in API process");
  } catch (err: any) {
    logger.error({ error: err.message }, "Failed to start invoice worker");
  }
}
```

### Step 4 — Git Commit and Push
**Commit:** `0ffee32`
```
diag: add runtime diagnostics to trace maxRetriesPerRequest in production

- Log ioredis version, connection.options, and maxRetriesPerRequest
- Log before each Worker constructor
- Add single-service worker start from API process
- Push to trigger a fresh Render build
```

**Files changed:**
- `backend/src/index.ts`
- `backend/src/redis.ts`
- `backend/src/worker.ts`

**Pushed to:** `origin/main`

---

## 4. Verification Expected

After Render finishes the auto-deploy of commit `0ffee32`, check the application logs for `[DIAG]` entries.

**Expected log if `maxRetriesPerRequest` is correctly set:**
```
[DIAG] ioredis version: 5.10.1
[DIAG] maxRetriesPerRequest: null
[DIAG] typeof maxRetriesPerRequest: object
[DIAG] About to create invoice-queue Worker
```

If these logs appear AND the worker still crashes, then the issue is a deeper runtime conflict (e.g., BullMQ reading a different options object).

If these logs show a number (e.g., `20`) or `undefined` instead of `null`, then `ioredis` is overriding the explicit `null` value.

If these logs do NOT appear at all, then the deployed build is stale and not using the latest code.

---

## 5. Next Steps (Pending Render Build)

1. **Verify Render auto-deploy** completed successfully using commit `0ffee32`
2. **Check Render logs** for `[DIAG]` entries
3. **Confirm the API is still healthy** (`curl https://invoice-automation-system-0pat.onrender.com/health`)
4. **Upload a new invoice** and verify it transitions from `PROCESSING` → `REVIEW` within 60 seconds
5. **Remove diagnostics** after the issue is confirmed resolved (separate commit)

---

## 6. Dependency Versions Locked

| Package | Version | Source |
|---------|---------|--------|
| `bullmq` | 5.76.4 | `package-lock.json` |
| `ioredis` | 5.10.1 | `package-lock.json` |