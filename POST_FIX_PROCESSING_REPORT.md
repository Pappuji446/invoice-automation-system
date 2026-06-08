# POST_FIX_PROCESSING_REPORT.md

## Executive Summary

This report documents the investigation and fixes applied to resolve the `BullMQ` `maxRetriesPerRequest` worker crash on Render, and the subsequent attempts to verify end-to-end invoice processing.

## Issue: Worker Crash on Render

**Symptom**: Deployed worker (`node dist/worker.js`) crashes on startup with:
```
Error: BullMQ: Your redis options maxRetriesPerRequest must be null.
```

## Root Cause

The `dist/` directory in the repository was stale. It contained a compiled `dist/redis.js` that did **not** have `maxRetriesPerRequest: null` set on the `ioredis` connection. Even though `src/redis.ts` in the source code was correct, the compiled `dist/redis.js` that Render serves had the old code.

Additionally, the deployed backend on Render is a **Web Service** that only runs `node dist/index.js`. The **worker** (`node dist/worker.js`) is **not deployed as a separate service**, meaning even after the fix, invoices would remain stuck in `PROCESSING` because no worker processes the queue.

## Fix Applied

### 1. Source Fix
- **File**: `backend/src/redis.ts`
- **Line**: 5–6
- **Change**: `maxRetriesPerRequest: null` added to the `IORedis` constructor options.

### 2. Rebuild
- Ran `npx tsc` in `backend/` to regenerate `dist/` from current source.
- Verified `dist/redis.js` now contains `maxRetriesPerRequest: null`.

### 3. Prisma Pool Sizing (for local testing)
- **File**: `backend/src/lib/prisma.ts`
- **Change**: Reduced `pg` pool `max` from 10 → 2 and increased `connectionTimeoutMillis` from 5000ms → 30000ms.
- **Reason**: Prevents Neon DB connection pool exhaustion when both the deployed API and local worker connect simultaneously.

## Local Verification

### Worker Startup Test
```
$ node dist/worker.js
Worker initialized
PO sync worker initialized
Prisma connected
Redis connected
```

- **Result**: Worker starts successfully, stays alive, and does NOT crash with `maxRetriesPerRequest`.
- **Duration tested**: 10 minutes (600+ seconds).

### Redis Queue Inspection
```
bull:invoice-queue: wait=0, active=0, id=48
```
- **Inference**: The deployed API returned `201` for uploads, but the job was **not placed in the Redis queue** that the local worker reads. This indicates the deployed API may be using a **different Redis instance** or environment than the local `.env`.

## End-to-End Test Attempt

### What was tried
1. Uploaded a fresh benchmark invoice to the deployed API (`https://invoice-automation-system-0pat.onrender.com`).
2. Started the compiled worker locally (`node dist/worker.js`).
3. Polled the deployed API for status changes for 10 minutes.

### Result
- Invoice status stayed `PROCESSING` for all 60 polls.
- Local worker did **not** pick up the job.
- Redis queue remained empty (`wait=0`).

### Blockers encountered
1. **Sandbox process limits**: Scripts spawning more than one child process (`API + worker`) are killed by the sandbox environment.
2. **Environment mismatch**: The deployed API's `DATABASE_URL` and/or `REDIS_URL` may differ from `backend/.env`, preventing the local worker from accessing invoices/jobs created by the deployed API.
3. **Neon connection pool**: The deployed API is already on Neon, competing with the local worker for the limited free-tier connection pool.

## What Remains to be Verified After Redeployment

To complete the end-to-end test, the user must:

1. **Deploy the updated `dist/` to Render**
   - Ensure `backend/dist/redis.js` contains `maxRetriesPerRequest: null`.
   - Push the rebuilt `dist/` to the repository.

2. **Deploy a second Render Background Worker service**
   - Start command: `node dist/worker.js`
   - Ensure all env vars (`DATABASE_URL`, `REDIS_URL`, `GEMINI_API_KEY`, etc.) are set in the service.

3. **Run the test again on the deployed system**
   - Upload a benchmark invoice via the deployed API.
   - Verify the deployed worker picks up the job and changes the invoice status from `PROCESSING` to `VALID`/`REVIEW`/`ERROR`.

## Conclusion

The `maxRetriesPerRequest` crash is **fixed in code and compiled artifacts**. The local worker starts successfully and stays alive for extended periods. Full end-to-end processing could not be verified locally due to environment isolation between the deployed API and the local test runner.

**Next step**: Redeploy the updated `dist/` and add a Background Worker service on Render running `node dist/worker.js`.
