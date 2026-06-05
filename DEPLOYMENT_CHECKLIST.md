# Deployment Checklist

**Project:** Valeron Invoice Processing
**Date:** 2026-06-04
**Status:** Production Hardening Complete — Deploy When Checklist Passes

---

## Pre-Deployment Requirements

### 1. Security Checklist

- [ ] `SUPABASE_SERVICE_ROLE_KEY` is set in production environment variables
- [ ] `SUPABASE_ANON_KEY` is set (for frontend only)
- [ ] `INTERNAL_BYPASS_SECRET` is set to a strong random value (if bypass needed) OR removed entirely
- [ ] `JWT_ACCESS_SECRET` is a 256-bit+ random string
- [ ] `JWT_REFRESH_SECRET` is a different 256-bit+ random string
- [ ] All database credentials are in `.env`, NOT in code
- [ ] `NODE_ENV` is set to `production`
- [ ] Rate limiting is configured (or WAF is active)

### 2. Supabase / Storage Checklist

- [ ] RLS policies are exported to version-controlled SQL files
- [ ] Bucket `invoices` (or custom name) is created and accessible
- [ ] Bucket is NOT public (unless intentional)
- [ ] RLS policies allow service role inserts/updates/deletes
- [ ] Signed URLs are configured with short expiry for downloads

### 3. Database Checklist

- [ ] `DATABASE_URL` points to production Neon/Postgres instance
- [ ] `prisma migrate deploy` has been run against production
- [ ] `prisma generate` has been run during build
- [ ] Connection pool size (`max: 10`) is appropriate for production load
- [ ] Neon or Postgres backups are enabled

### 4. Redis / Queue Checklist

- [ ] `REDIS_URL` points to production Redis/Upstash instance
- [ ] Redis connection retries are configured (see `PRODUCTION_READINESS_REPORT.md` MI-3)
- [ ] BullMQ worker is running and processing jobs
- [ ] Dead letter queue / failed job retry strategy is configured

### 5. Application Checklist

- [ ] Both `npm run start` (API) and `npm run start:worker` (worker) are started
- [ ] `FRONTEND_URL` is set to the deployed frontend domain
- [ ] CORS origin is limited to `FRONTEND_URL` only
- [ ] Helmet security headers are active
- [ ] Cookie `sameSite: none` and `secure: true` are correct for the hosting setup

### 6. Monitoring & Observability

- [ ] `LOG_LEVEL` is set to `info` or `warn` (not `debug`)
- [ ] Application logs are being streamed to a log aggregator (Datadog, Loggly, CloudWatch, etc.)
- [ ] Health check endpoint (`/health`) is monitored by uptime service
- [ ] Queue metrics (depth, failed jobs) are visible in a dashboard
- [ ] Error alerting (PagerDuty, Opsgenie, etc.) is configured for 500 errors

### 7. Backup & Disaster Recovery

- [ ] Database backups are automated (daily or more frequent)
- [ ] Point-in-time recovery (PITR) is enabled for Neon
- [ ] Storage bucket has versioning or lifecycle rules configured
- [ ] Test restore procedure has been executed at least once

---

## Environment Variables Summary

| Variable | Required | Description |
|----------|----------|-------------|
| `DATABASE_URL` | Yes | Neon/Postgres connection string |
| `REDIS_URL` | Yes | Redis/Upstash connection string |
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_ANON_KEY` | Yes | For frontend (anon key) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | For backend (service role key) |
| `STORAGE_BUCKET` | Yes | Supabase storage bucket name |
| `JWT_ACCESS_SECRET` | Yes | Strong random secret for access tokens |
| `JWT_REFRESH_SECRET` | Yes | Strong random secret for refresh tokens |
| `NODE_ENV` | Yes | Set to `production` |
| `FRONTEND_URL` | Yes | Full URL of deployed frontend |
| `INTERNAL_BYPASS_SECRET` | No* | Only for QA/testing environments |
| `GEMINI_API_KEY` | No | For AI extraction (if using Gemini) |
| `NVIDIA_API_KEY` | No | For AI extraction (if using NVIDIA) |
| `OPENAI_API_KEY` | No | For AI extraction (if using OpenAI) |
| `LOG_LEVEL` | No | Defaults to `info` |
| `PREFERRED_PROVIDER` | No | Defaults to `gemini` |

---

## Deployment Steps

1. **Set all environment variables** on the hosting platform (Render, Railway, Vercel, etc.)
2. **Run Prisma migrations:** `npx prisma migrate deploy`
3. **Build the application:** `npm run build`
4. **Start the API server:** `npm run start`
5. **Start the worker:** `npm run start:worker`
6. **Verify health:** `curl https://<api>/health`
7. **Verify queue processing:** Upload a test invoice and confirm status changes to `PENDING` → `PROCESSING` → `VALID`
8. **Verify tenant isolation:** Ensure invoices from one tenant are not visible to another

---

## Post-Deployment Validation

- [ ] Authentication works (login, logout, refresh)
- [ ] Invoice upload works
- [ ] Invoice processing completes successfully
- [ ] `/api/metrics` returns data (if authenticated)
- [ ] Render endpoint (`/:id/render`) requires authentication
- [ ] No 500 errors in production logs
- [ ] Failed jobs are being retried appropriately
- [ ] Log ingestion is working correctly

