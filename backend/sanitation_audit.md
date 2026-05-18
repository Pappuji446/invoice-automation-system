# Valeron Production Deployment Sanitation & Exposure Hardening Audit

This audit outlines the exposure-hardening plan and current sanitation status for Valeron as it prepares for pilot-safe external deployment (e.g., Railway/Vercel) and public internet exposure.

---

## 1. Application-Level API Surface Hardening (Gated Endpoints)
During the audit, we identified several unauthenticated testing, utility, and debug endpoints within the core Express router structure. If exposed publicly to the internet, these endpoints would represent critical vulnerabilities (such as database pollution, file injection, or AI token exhaustion).

We have proactively gated all unsafe dev-only endpoints by checking `process.env.NODE_ENV === "production"`. When deployed in a production context, these routes immediately respond with a `403 Forbidden` JSON response, shrinking our external attack surface to a absolute minimum.

| Endpoint / API Component | File Source | Purpose | Classification | Exposure Status |
| :--- | :--- | :--- | :--- | :--- |
| **`POST /api/invoices/upload`** | `src/routes/invoices.ts` | Authenticated tenant file upload pipeline. | **KEEP_PRODUCTION** | **Active & Secured** (Requires JWT `authMiddleware`) |
| **`POST /api/invoices/load-demo`** | `src/routes/invoices.ts` | Seeds clean demo dataset & POs for a tenant. | **OPTIONAL_DEMO_INFRA** | **Active & Secured** (Requires JWT `authMiddleware`) |
| **`GET /api/ai/health`** | `src/routes/ai.ts` | Supplies AI health and telemetry stats. | **OPTIONAL_DEMO_INFRA** | **Active** (Read-only metadata, safe) |
| **`GET /api/invoices/test-queue`** | `src/routes/invoices.ts` | Debug route to push direct jobs. | **DEV_ONLY** | **🔒 Gated in Production** (403 Forbidden) |
| **`POST /api/invoices/qa_upload_bypass`** | `src/routes/invoices.ts` | Upload bypass bypassing JWT for automated script testing. | **DEV_ONLY** | **🔒 Gated in Production** (403 Forbidden) |
| **`POST /test-invoice`** | `src/index.ts` | Pipeline queue test route. | **DEV_ONLY** | **🔒 Gated in Production** (403 Forbidden) |
| **`POST /api/tenants/ensure`** | `src/routes/tenants.ts` | Forces tenant upsert without JWT. | **DEV_ONLY** | **🔒 Gated in Production** (403 Forbidden) |

---

## 2. Local-Only Scripts, Utilities & Experimental Tools
Valeron features a comprehensive suite of benchmarking, accuracy validation, and queue recovery scripts. As these are **offline command-line utilities** run via `ts-node` or `node`, they are never imported, loaded, or exposed by the Express server (`src/index.ts`) or background worker (`src/worker.ts`). They are entirely safe to keep in the repository for developer access while remaining 100% inaccessible to internet traffic.

### A. Demonstration & Benchmarking Utilities
*Classified as:* **OPTIONAL_DEMO_INFRA** (Safe in codebase, offline-only)
*   **`backend/src/scripts/run_clean_benchmark.ts`**: Runs high-fidelity validation tests against pristine mock invoices.
*   **`backend/src/scripts/run_realistic_benchmark.ts`**: Evaluates accuracy against highly realistic real-world variance datasets.
*   **`backend/src/scripts/run_render_benchmark.ts`**: Tests and calculates SLA rendering cache efficiency (L1/L2 vs remote).
*   **`backend/src/scripts/run_pilot_simulation.ts` / `run_complex_simulation.ts`**: Feeds high-volume telemetry datasets to test queue durability.

### B. Validation & Stress-Testing Scripts
*Classified as:* **DEV_ONLY** (Safe in codebase, offline-only)
*   **`backend/src/scripts/accuracy_audit.ts` / `run_accuracy_tests.ts`**: Generates stats on extraction confidence and consensus rates.
*   **`backend/src/scripts/stability_test.ts` / `endurance_test.ts` / `invoice_stress_test.ts` / `po_sync_stress.ts` / `enterprise_stress_test.ts`**: Pushes multi-threaded high-concurrency loads to verify rate-limiting, error handling, and worker stability.

### C. Admin & Rescue Tools
*Classified as:* **DEV_ONLY** (Safe in codebase, offline-only)
*   **`backend/src/scripts/cleanup_all_invoices.ts` / `cleanup_variance.ts`**: Deletes target invoices to prune database bloat.
*   **`backend/src/scripts/fix_po_sync.ts` / `fix_source_url.ts`**: Fast patches for testing ERP endpoints.
*   **`backend/src/scripts/reenqueue_pending.ts` / `diagnose_queue.ts`**: Administrative tools to inspect/rescue stuck database processing states.
*   **`backend/provision_demo_user.js` / `reset_user_final.js` / `clear_acme.ts`**: Automated seeding and database pruning scripts for standard ACME demo users.

---

## 3. Directory & Cache Hardening
We analyzed non-code directories in the backend folder to verify they do not pose exposure risks.

*   **`backend/scratch/`**: Classified as **DEV_ONLY**. Contains manual CLI trigger files and simple validation templates. Ignored from build compilation.
*   **`backend/cache/`**: Classified as **KEEP_PRODUCTION**. Holds local rendering buffers. Safe, high-speed ephemeral filesystem storage.
*   **`backend/eng.traineddata`**: Classified as **KEEP_PRODUCTION**. Pre-compiled database required for high-accuracy local OCR when the AI layer is under load-balancer bypass.

---

## Summary of Completed Exposure Hardening
1.  **Strict Environment Isolation**: Gated all utility routes (`/test-invoice`, `/qa_upload_bypass`, `/test-queue`, `/tenants/ensure`) using `process.env.NODE_ENV === "production"`.
2.  **No Unauthenticated Writes**: The external production deployment surface has been reduced strictly to `/api/auth` (login/register) and JWT-protected resources. Unauthenticated users cannot create tenants, push test payloads to BullMQ, or bypass multer gates.
3.  **Zero Loss of Demo Capability**: All scripts for offline pilot benchmarking, simulation, and accuracy testing remain completely unhampered and fully functional for CLI developers.

Valeron is **fully sanitized** and verified ready for production-safe internet exposure.
