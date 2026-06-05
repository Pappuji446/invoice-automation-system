# RLS Audit Report

**Date:** 2026-06-04
**Scope:** Row-Level Security policies for PostgreSQL database
**Status:** RLS Not Currently Enforced at Database Level

---

## Executive Summary

The application relies on **application-level tenant isolation** (via `authMiddleware` and `req.tenantId`) but does not enforce RLS at the database level. This means:

1. Direct database access (e.g., via psql, admin tools, compromised credentials) bypasses all tenant isolation.
2. Prisma does not natively support PostgreSQL RLS — application-level filtering is the current mechanism.
3. If any query forgets `tenantId` (as was the case with `/:id/render`), cross-tenant access is possible.

---

## Tables Used by Application

| Table | Tenant-Scoped? | Application-Level Filter | Database-Level RLS |
|-------|---------------|------------------------|-------------------|
| `Invoice` | ✅ Yes | `tenantId` required | ❌ Not enforced |
| `PurchaseOrder` | ✅ Yes | `tenantId` required | ❌ Not enforced |
| `GoodsReceipt` | ✅ Yes | `tenantId` required | ❌ Not enforced |
| `VendorMap` | ✅ Yes | `tenantId` required | ❌ Not enforced |
| `PurchaseOrderSource` | ✅ Yes | `tenantId` required | ❌ Not enforced |
| `AuditLog` | ✅ Yes | `tenantId` required | ❌ Not enforced |
| `User` | ✅ Yes | `tenantId` implicit via email | ❌ Not enforced |
| `Session` | ⚠️ Indirect | Via `userId` → `User` | ❌ Not enforced |
| `Tenant` | ❌ No | N/A (global table) | ❌ Not applicable |
| `AICache` | ❌ No | Global (shared across tenants) | ❌ Not applicable |
| `AIHealth` | ❌ No | Global (singleton) | ❌ Not applicable |

---

## Required RLS Policies (If Enabling PostgreSQL RLS)

### Enable RLS on Tenant-Scoped Tables

```sql
-- Enable RLS
ALTER TABLE "Invoice" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseOrder" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "GoodsReceipt" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VendorMap" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PurchaseOrderSource" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "AuditLog" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Session" ENABLE ROW LEVEL SECURITY;

-- Create policies (application connects via service role, so apply to all roles)
CREATE POLICY tenant_isolation_invoice ON "Invoice"
  FOR ALL
  USING ("tenantId" = current_setting('app.current_tenant_id', true));

CREATE POLICY tenant_isolation_po ON "PurchaseOrder"
  FOR ALL
  USING ("tenantId" = current_setting('app.current_tenant_id', true));

CREATE POLICY tenant_isolation_gr ON "GoodsReceipt"
  FOR ALL
  USING ("tenantId" = current_setting('app.current_tenant_id', true));

CREATE POLICY tenant_isolation_vm ON "VendorMap"
  FOR ALL
  USING ("tenantId" = current_setting('app.current_tenant_id', true));

CREATE POLICY tenant_isolation_pos ON "PurchaseOrderSource"
  FOR ALL
  USING ("tenantId" = current_setting('app.current_tenant_id', true));

CREATE POLICY tenant_isolation_audit ON "AuditLog"
  FOR ALL
  USING ("tenantId" = current_setting('app.current_tenant_id', true));

CREATE POLICY tenant_isolation_user ON "User"
  FOR ALL
  USING ("tenantId" = current_setting('app.current_tenant_id', true));

CREATE POLICY tenant_isolation_session ON "Session"
  FOR ALL
  USING ("userId" IN (
    SELECT id FROM "User" WHERE "tenantId" = current_setting('app.current_tenant_id', true)
  ));
```

### Application Changes Required for RLS

1. **Set tenant context on each request:**
```typescript
// In authMiddleware, after verifying JWT:
await prisma.$executeRaw`SELECT set_config('app.current_tenant_id', ${req.tenantId}, true)`;
```

2. **Reset tenant context after request:**
```typescript
// In global error handler / after each request
await prisma.$executeRaw`SELECT set_config('app.current_tenant_id', '', true)`;
```

---

## Current Application-Level Tenant Isolation

The application enforces tenant isolation at the code level via:

1. **`authMiddleware`**: Sets `req.tenantId` from JWT payload
2. **Every API route**: Queries include `where: { tenantId: req.tenantId }`
3. **Composite unique keys**: Prevent tenant-scoped ID collisions

### Verified Tenant Isolation Points

| Endpoint | Tenant Filter Evidence |
|----------|-----------------------|
| `GET /api/invoices` | `where: { tenantId: req.tenantId }` |
| `GET /api/invoices/:id` | `where: { id_tenantId: { id, tenantId: req.tenantId } }` |
| `GET /api/invoices/:id/render` | `where: { id_tenantId: { id, tenantId: req.tenantId } }` ✅ Fixed |
| `POST /api/invoices/upload` | `tenantId` set from auth payload |
| `GET /api/po` | `where: { tenantId: req.tenantId }` |
| `GET /api/metrics` | All queries scoped to `tenantId` |

### Known Tenant Isolation Gaps (Fixed)

| Issue | File | Status |
|-------|------|--------|
| `/:id/render` used `findFirst` without `tenantId` | `invoices.ts:505` | ✅ Fixed |
| `qa_upload_bypass` used `x-api-key` header | `invoices.ts:300` | ✅ Fixed (now requires auth) |

---

## Recommendation

**Do NOT enable PostgreSQL RLS at this time.**

The application correctly enforces tenant isolation at the application layer. Enabling RLS would require:

1. Significant code changes (tenant context per request)
2. Prisma raw SQL for context setting
3. Performance overhead on every query
4. Testing across all 149 database access points

**Mitigation:** Continue application-level tenant isolation. Audit all new queries to ensure `tenantId` is included.

**Exception:** If direct database access is required (e.g., BI tools, admin panels), enable RLS then.

---

## Migration Files

No migration files created — RLS not recommended at this stage.

If RLS is needed later, use the SQL above in a Prisma migration:

```bash
npx prisma migrate dev --name add_rls_policies
```

Then add the SQL to the generated migration `.sql` file.
