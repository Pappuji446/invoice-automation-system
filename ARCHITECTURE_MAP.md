# Malrock Invoice Automation System - Complete Architecture Map

## 1. Frontend

### Routes (React Router v6)
| Route | Component | Auth Required |
|-------|-----------|---------------|
| `/login` | `LoginPage` | No |
| `/` | `Dashboard` | Yes (ProtectedRoute) |
| `/ops` | `OperationalDashboard` | Yes (ProtectedRoute) |
| `*` | Redirect to `/` | N/A |

### Pages
- **LoginPage** (`frontend/src/pages/LoginPage.tsx`)
  - Login/Register toggle
  - Uses `authApi.login()` / `authApi.register()`
  - Calls `login()` from AuthContext on success
  
- **Dashboard** (`frontend/src/Dashboard.tsx`)
  - Main invoice management view
  - Invoice table, PO table, file upload, system health
  - Integrates ReviewPanel for invoice review
  
- **OperationalDashboard** (`frontend/src/pages/OperationalDashboard.tsx`)
  - System metrics and health monitoring

### Components
| Component | File | Purpose |
|-----------|------|---------|
| **ReviewPanel** | `components/ReviewPanel.tsx` | Invoice review panel with document preview (iframe-based, fetches via Blob URL) |
| **InvoiceTable** | `components/InvoiceTable.tsx` | Displays invoice list with filtering |
| **POTable** | `components/POTable.tsx` | Purchase order listing |
| **FileDropzone** | `components/FileDropzone.tsx` | File upload drag-and-drop |
| **Badge** | `components/Badge.tsx` | Status badge component |
| **ProtectedRoute** | `components/ProtectedRoute.tsx` | Checks auth token, shows loading/server-unreachable states |
| **ErrorBoundary** | `components/ErrorBoundary.tsx` | Global error catching |
| **StatCard** | `components/StatCard.tsx` | Dashboard statistics cards |
| **FilterBar** | `components/FilterBar.tsx` | Invoice filtering controls |
| **ThemeToggle** | `components/ThemeToggle.tsx` | Dark/light mode switch |
| **POSourceConfig** | `components/POSourceConfig.tsx` | PO source configuration UI |
| **StatusBadge** | `components/StatusBadge.tsx` | Status display |
| **ConfidenceBadge** | `components/ConfidenceBadge.tsx` | AI confidence display |
| **SystemHealth** | `components/SystemHealth.tsx` | Health monitoring widget |

### Contexts
- **AuthContext** (`frontend/src/context/AuthContext.tsx`)
  - Manages JWT access token, user state
  - `refresh()` - silent token refresh via `/api/auth/refresh` with httpOnly cookie
  - `login()` / `logout()`
  - Handles `serverUnreachable` state for Render free tier cold starts

### API Layer (`frontend/src/api.ts`)
- Axios instance with baseURL = `/api`
- Request interceptor injects Bearer token from AuthContext
- Response interceptor handles 401 with auto-refresh
- Key exports: `getInvoices`, `getInvoiceDetail`, `uploadInvoice`, `updateInvoiceData`, `approveInvoice`, `authApi.login/register/logout`

---

## 2. Backend

### API Routes (Express)
| Route | File | Auth | Purpose |
|-------|------|------|---------|
| `/api/auth` | `routes/auth.ts` | No | Login, register, refresh, logout |
| `/api/invoices` | `routes/invoices.ts` | Yes (authMiddleware) | CRUD, upload, render, download, status |
| `/api/po` | `routes/pos.ts` | Yes | PO listing, sync, sources |
| `/api/tenants` | `routes/tenants.ts` | No (dev only) | Tenant creation/upsert |
| `/api/metrics` | `routes/metrics.ts` | Yes | System metrics, queue stats |
| `/api/ai` | `routes/ai.ts` | No | AI health status |
| `/health` | `index.ts` | No | Health check |

### Controllers/Routes Detail
- **invoices.ts** (991 lines)
  - `POST /upload` - Upload with multer, store to Supabase, queue for processing
  - `GET /` - List invoices by tenant
  - `GET /:id` - Invoice detail with PO matching
  - `GET /:id/render` - Document preview (PDF, image, text) - returns inline content
  - `GET /:id/download` - File download proxy
  - `PATCH /:id` - Update invoice data
  - `PATCH /:id/approve` - Approve invoice
  - `DELETE /` - Selective bulk delete
  - `DELETE /bulk` - Delete all invoices for tenant

- **auth.ts** (174 lines)
  - `POST /register` - Create tenant + user, issue tokens
  - `POST /login` - Authenticate, issue tokens
  - `POST /refresh` - Refresh access token via httpOnly cookie
  - `POST /logout` - Clear session

- **pos.ts** (195 lines)
  - `GET /` - List POs
  - `GET /:poNumber` - Single PO detail
  - `POST /sync` - Trigger PO sync
  - `GET /sources` - PO source configuration

- **metrics.ts** (192 lines)
  - Queue depth, invoice status distribution, avg processing time, extraction SLA

### Services
| Service | File | Purpose |
|---------|------|---------|
| **Storage** | `services/storage.ts` | Supabase Storage L1/L2/L3 cache, upload/download |
| **Processor** | `services/processor.ts` | Invoice processing pipeline (text extraction, AI consensus, validation) |
| **POSync** | `services/poSync.ts` | Purchase order synchronization |

### Utils
| Util | File | Purpose |
|------|------|---------|
| **Auth** | `utils/auth.ts` | JWT sign/verify, bcrypt password handling |
| **Extraction** | `utils/extraction.ts` | Regex-based text extraction |
| **GeminiExtraction** | `utils/geminiExtraction.ts` | Google Gemini AI extraction |
| **ConsensusEngine** | `utils/consensusEngine.ts` | Hybrid AI consensus scoring |
| **Validation** | `utils/validation.ts` | Decision engine (approve/review/reject) |
| **Retry** | `utils/retry.ts` | Exponential backoff utility |
| **Logger** | `utils/logger.ts` | Pino structured logging |
| **RenderUtils** | `utils/renderUtils.ts` | Safe HTML wrapper for document preview |
| **RenderSLA** | `utils/renderSla.ts` | Rendering SLA metrics |
| **SafeNum** | `utils/safeNum.ts` | Safe number parsing |
| **VendorIntelligence** | `utils/vendorIntelligence.ts` | Vendor normalization |
| **AIOrchestrator** | `utils/aiOrchestrator.ts` | AI provider health & routing |

### Middleware
- **auth.ts** (`middleware/auth.ts`)
  - Extracts Bearer token from header or `?token=` query param
  - Internal bypass for testing scripts
  - Attaches `userId` and `tenantId` to request

---

## 3. Database

### Prisma Schema (`backend/prisma/schema.prisma`)

**Models:**
| Model | Key Fields | Relationships |
|-------|-----------|---------------|
| **Tenant** | id, name, createdAt, updatedAt | Has: users, invoices, pos, poSources, vendorMaps, auditLogs |
| **User** | id, email, password, tenantId | Belongs to: Tenant. Has: sessions |
| **Session** | id, userId, refreshToken, userAgent, ipAddress, expiresAt | Belongs to: User |
| **Invoice** | id, invoiceNumber, vendor, amount, poNumber, status, fileUrl, fileHash, tenantId, confidenceScores, debugTrace, rawText, etc. | Belongs to: Tenant. Has: auditLogs |
| **PurchaseOrder** | id, poNumber, amount, vendor, tenantId, fileUrl, documentUrl, source | Belongs to: Tenant. Has: goodsReceipts |
| **GoodsReceipt** | id, grNumber, poNumber, tenantId, receivedAmount, fileUrl | Belongs to: PurchaseOrder |
| **VendorMap** | id, tenantId, rawName, normalized | Belongs to: Tenant |
| **PurchaseOrderSource** | id, tenantId, sourceType, sourceUrl, lastSyncedAt, isHealthy | Belongs to: Tenant |
| **AuditLog** | id, action, metadata, invoiceId, tenantId | Belongs to: Invoice, Tenant |
| **AICache** | id, textHash, extractionResult, provider, model | Independent |
| **AIHealth** | id (singleton), status, quotaRemaining, lastError, cooldownUntil | Singleton health status |

**Indexes:**
- Invoice: `tenantId + status`, `tenantId + fileHash`, `tenantId + poNumber`
- Session: `userId`
- AICache: `textHash`

---

## 4. Infrastructure

### Deployment
- **Platform**: Render (free tier backend) + Vercel (frontend)
- **Server/Worker Split**: Backend runs API server (`index.ts`) + separate worker process (`worker.ts`)
- **Docker**: `docker-compose.yml` with PostgreSQL, Redis, MinIO (all commented out; using cloud services)

### Vercel
- Frontend deployed to Vercel
- `vercel.json` / serverless config not present in repo
- Backend imports `app` for serverless handler in Vercel

### Neon (PostgreSQL)
- Database URL from `DATABASE_URL` env var
- Prisma client with PostgreSQL adapter (`@prisma/adapter-pg`)
- Neon cold start handling in processor (retry logic)

### Supabase
- **Storage**: Invoice files stored in Supabase Storage bucket (`invoices`)
- **Bucket**: Configurable via `STORAGE_BUCKET` env var
- L1 Memory Cache (Map) + L2 Disk Cache + L3 Supabase Remote
- Public URL generation for downloads

### Redis (Upstash)
- **URL**: `REDIS_URL` env var
- Used by BullMQ for queue operations
- `maxRetriesPerRequest: null`, TLS enabled
- Also used for metrics in `/api/metrics`

---

## 5. Workers

### Queue Architecture
- **Factory**: `lib/queue/factory.ts` - Creates queue instances
- **BullMQProvider** (`lib/queue/providers/BullMQProvider.ts`) - Production Redis-backed queue
- **MockQueueProvider** (`lib/queue/providers/MockQueueProvider.ts`) - Throttled local execution, max 4 concurrent

### Queues
| Queue | Purpose |
|-------|---------|
| `invoice-queue` | Invoice processing pipeline |
| `po-sync-queue` | Purchase order synchronization |

### Worker (`worker.ts`)
- BullMQ worker consuming `invoice-queue`
- Calls `processInvoice()` from `services/processor.ts`
- Handles extraction, AI consensus, validation, database updates
- 567 lines, includes dedup and retry logic

---

## 6. Environment Variables

| Variable | Where Used | Purpose |
|----------|-----------|---------|
| `DATABASE_URL` | `prisma.ts`, `prisma.config.js` | PostgreSQL/Neon connection |
| `REDIS_URL` | `redis.ts` | Redis (Upstash) connection |
| `SUPABASE_URL` | `services/storage.ts` | Supabase project URL |
| `SUPABASE_ANON_KEY` | `services/storage.ts` | Supabase anon key |
| `STORAGE_BUCKET` | `services/storage.ts` | Storage bucket name (default: `invoices`) |
| `JWT_ACCESS_SECRET` | `utils/auth.ts` | JWT signing secret |
| `JWT_REFRESH_SECRET` | `utils/auth.ts` | Refresh token signing (if used) |
| `OPENAI_API_KEY` | `utils/extraction.ts` (assumed) | OpenAI API for extraction |
| `NODE_ENV` | `index.ts`, many files | Environment mode |
| `FRONTEND_URL` | `index.ts` | CORS origin |
| `PORT` | `index.ts` | Server port (default: 3001) |
| `QUEUE_MODE` | `lib/queue/factory.ts` | `production` or `mock` |
| `INTERNAL_BYPASS_SECRET` | `middleware/auth.ts` | Internal auth bypass |
| `VITE_API_URL` | `frontend/src/api.ts` | Frontend API base URL |

---

## 7. Data Flow

### Invoice Upload Flow
```
Frontend FileDropzone
  → POST /api/invoices/upload
    → multer.memoryStorage (10MB limit)
    → Security gate (MIME type + extension)
    → SHA256 hash dedup check
    → uploadBuffer() → Supabase Storage
    → Proactive persistence verification (fetch back from storage)
    → prisma.invoice.create({ status: "PROCESSING" })
    → invoiceQueue.add("process-invoice", { invoiceId, tenantId, objectName, cid })
    → Return 201 { invoiceId, status: "PROCESSING" }
```

### Invoice Processing Flow
```
Worker picks up job from invoice-queue
  → processInvoice(invoiceId, tenantId, objectName, cid)
    → prisma.invoice.findUnique() (with retry for Neon cold start)
    → getObjectBuffer(objectName) → L1/L2/L3 cache
    → Text extraction (PDF/DOCX/Image/Txt)
    → performExtraction() [regex] + extractWithGemini() [AI] (parallel)
    → buildConsensus() - merges results with confidence scoring
    → decide() - validation engine (VALID / REVIEW / REJECT)
    → prisma.invoice.update() with extracted fields + status
    → Audit log creation
```

### Authentication Flow
```
User submits credentials
  → POST /api/auth/login
    → prisma.user.findUnique() + bcrypt.compare()
    → generateAccessToken() + generateRefreshToken()
    → prisma.session.create() with hashed refresh token
    → Set httpOnly cookie "refreshToken"
    → Return { accessToken, user }

Frontend stores accessToken in memory (AuthContext)
  → Axios interceptor adds "Bearer <token>" header
  → On 401: call refresh() 
    → POST /api/auth/refresh (with httpOnly cookie)
    → New accessToken issued
    → Retry original request
```

### Document Preview Flow
```
User clicks invoice → ReviewPanel opened
  → getInvoiceDetail(invoice.id)
    → GET /api/invoices/:id
    → Backend returns: previewUrl = "/api/invoices/:id/render?type=invoice"
  → ReviewPanel useEffect fetches with Authorization: Bearer <token>
    → Receives PDF blob or image blob or text/html content
    → Creates Blob URL (or data URL for PDFs)
    → Displays in <iframe src={blobUrl} />
  → On error: shows "No preview available" with retry button
```

---

## Key Architecture Notes

1. **Multi-tenant**: All data scoped by `tenantId` in routes and Prisma queries
2. **Queue abstraction**: BullMQ for production, MockQueue for local dev
3. **Storage tiering**: L1 Memory → L2 Disk → L3 Supabase with TTL and retry
4. **AI consensus**: Regex + Gemini AI results merged with confidence scoring
5. **SLA tracking**: `renderSla` tracks rendering performance metrics
6. **Auth refresh**: httpOnly cookie for refresh, in-memory JWT for API calls
7. **Invoice preview**: Currently fetches via blob URL in iframe after API call (avoids direct iframe src to API route)
8. **Error handling**: Extensive use of structured logging with pino, SLA metrics, and graceful degradation
