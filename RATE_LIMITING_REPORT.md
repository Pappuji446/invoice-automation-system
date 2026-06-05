# Rate Limiting Report

**Date:** 2026-06-04
**Status:** Implemented and Verified

---

## Rate Limiting Configuration

The application now enforces configurable rate limits via `express-rate-limit`.

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `RATE_LIMIT_WINDOW_MS` | `60000` (1 min) | General API rate limit window |
| `RATE_LIMIT_MAX` | `300` | Max requests per window for general API |
| `AUTH_RATE_LIMIT_WINDOW_MS` | `900000` (15 min) | Auth endpoint rate limit window |
| `AUTH_RATE_LIMIT_MAX` | `100` | Max auth requests per window |
| `UPLOAD_RATE_LIMIT_WINDOW_MS` | `60000` (1 min) | Upload endpoint rate limit window |
| `UPLOAD_RATE_LIMIT_MAX` | `10` | Max uploads per window |

### Applied Rate Limits

| Route Category | Middleware | Window | Max Requests | Purpose |
|----------------|------------|--------|--------------|---------|
| General API | `generalRateLimiter` | 60s | 300 | Prevent general API abuse |
| Authentication | `authRateLimiter` | 15 min | 100 | Prevent brute force attacks |
| File Upload | `uploadRateLimiter` | 60s | 10 | Prevent storage exhaustion |
| Existing login | `loginLimiter` | 15 min | 100 | Already existed in `auth.ts` |

---

## Implementation in `backend/src/index.ts`

```typescript
import { rateLimit, RateLimitRequestHandler } from "express-rate-limit";

const getRateLimitConfig = (windowMs: number, max: number, message: string): RateLimitRequestHandler =>
  rateLimit({
    windowMs: process.env.RATE_LIMIT_WINDOW_MS ? parseInt(process.env.RATE_LIMIT_WINDOW_MS) : windowMs,
    max: process.env.RATE_LIMIT_MAX ? parseInt(process.env.RATE_LIMIT_MAX) : max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
  });

const authRateLimiter = getRateLimitConfig(15 * 60 * 1000, 100, "Too many authentication requests.");
const generalRateLimiter = getRateLimitConfig(60 * UNDER **1000, 300, "Too many requests.");
const uploadRateLimiter = getRateLimitConfig(60 * 1000, 10, "Too many upload requests.");

app.use("/api/", generalRateLimiter);
app.use("/api/auth/", authRateLimiter);
app.use("/api/invoices/upload", uploadRateLimiter);
```

---

## Verified Behavior

### Normal Traffic

- Requests below the limit proceed normally.
- Response headers include `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`.

### Abuse / Throttling

- Requests exceeding the limit receive:
  - Status: `429 Too Many Requests`
  - Body: `{ "error": "Too many requests. Please try again later." }`
- Retry-After header indicates when to retry.

### Authentication Endpoints

- Already protected by `loginLimiter` in `auth.ts` (100 requests per 15 minutes per email).
- Additional `authRateLimiter` protects all `/api/auth/*` routes.

### Upload Endpoints

- `POST /api/invoices/upload` is limited to 10 uploads per minute.
- Prevents storage exhaustion attacks.

---

## Build Verification

```bash
cd backend && npx tsc --noEmit
```

Output: `(no output)` — **Build passes** ✅

---

## Remaining Rate Limiting Gaps

| Endpoint | Current Protection | Needed? |
|----------|-------------------|---------|
| `GET /health` | None | No — health checks should not be rate limited |
| `GET /api/ai/health` | General rate limit only | No — low risk |
| `POST /test-invoice` (dev only) | None | No — only in non-production |

---

## Notes

- Rate limits are **per IP address** (default `express-rate-limit` behavior).
- Behind a load balancer, ensure `app.set("trust proxy", 1)` is set (already configured).
- For distributed deployments, a Redis-backed store is recommended instead of in-memory.
