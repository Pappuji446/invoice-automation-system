import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config();

import { rateLimit, RateLimitRequestHandler } from "express-rate-limit";

// === STARTUP VALIDATION ===
const REQUIRED_ENV_VARS = [
  "DATABASE_URL",
  "JWT_ACCESS_SECRET",
  "SUPABASE_URL",
];

const missingEnvVars = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
if (missingEnvVars.length > 0) {
  console.error(`[FATAL] Missing required environment variables: ${missingEnvVars.join(", ")}`);
  process.exit(1);
}

// Allow SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY
if (!process.env.SUPABASE_SERVICE_ROLE_KEY && !process.env.SUPABASE_ANON_KEY) {
  console.error(`[FATAL] Missing required environment variable: SUPABASE_SERVICE_ROLE_KEY or SUPABASE_ANON_KEY`);
  process.exit(1);
}

import invoiceRoutes from "./routes/invoices";
import authRoutes from "./routes/auth";
import tenantRoutes from "./routes/tenants";
import poRoutes from "./routes/pos";
import metricsRoutes from "./routes/metrics";
import { initStorage } from "./services/storage";
import { logger } from "./utils/logger";
import { prisma } from "./prisma";

const app = express();
app.set("trust proxy", 1); // Trust first proxy for correct client IPs behind load balancers
const port = process.env.PORT || 3001;

// Global rate limiting configuration (configurable via env vars)
const getRateLimitConfig = (windowMs: number, max: number, message: string): RateLimitRequestHandler =>
  rateLimit({
    windowMs: process.env.RATE_LIMIT_WINDOW_MS ? parseInt(process.env.RATE_LIMIT_WINDOW_MS) : windowMs,
    max: process.env.RATE_LIMIT_MAX ? parseInt(process.env.RATE_LIMIT_MAX) : max,
    message: { error: message },
    standardHeaders: true,
    legacyHeaders: false,
  });

// Apply stricter rate limits to auth endpoints
const authRateLimiter = getRateLimitConfig(
  15 * 60 * 1000, // 15 minutes
  100, // 100 requests per window
  "Too many authentication requests. Please try again later."
);

// Apply general rate limit to all API endpoints
const generalRateLimiter = getRateLimitConfig(
  60 * 1000, // 1 minute
  300, // 300 requests per minute
  "Too many requests. Please try again later."
);

// Apply upload rate limit
const uploadRateLimiter = getRateLimitConfig(
  60 * 1000, // 1 minute
  10, // 10 uploads per minute
  "Too many upload requests. Please try again later."
);

// Apply global rate limiting before route handlers
app.use("/api/", generalRateLimiter);
app.use("/api/auth/", authRateLimiter);
app.use("/api/invoices/upload", uploadRateLimiter);

// Security Middleware - Normalized to strip trailing slashes for strict CORS/CSP matches
const rawFrontendUrl = process.env.FRONTEND_URL || "";
const FRONTEND_URL = rawFrontendUrl.replace(/\/+$/, "");

app.use(helmet({
  crossOriginResourcePolicy: false,
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "frame-ancestors": ["'self'", ...(FRONTEND_URL ? [FRONTEND_URL] : [])],
    },
  },
  frameguard: false, // Allow embedding in iframes
}));
app.use(cookieParser());
app.use(cors({
  origin: FRONTEND_URL ? [FRONTEND_URL] : true,
  credentials: true
}));
app.use(express.json());

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/tenants", tenantRoutes);
app.use("/api/invoices", invoiceRoutes);
app.use("/api/po", poRoutes);
app.use("/api/metrics", metricsRoutes);

import aiRoutes from "./routes/ai";
app.use("/api/ai", aiRoutes);

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// Test endpoint for pipeline verification (Only registered in non-production environments)
if (process.env.NODE_ENV !== "production") {
  app.post("/test-invoice", async (req, res) => {
    const { invoiceId, tenantId, objectName } = req.body;
    const { invoiceQueue } = require("./queue");
    const job = await invoiceQueue.add("process-invoice", {
      invoiceId: invoiceId || "test-id",
      tenantId: tenantId || "test-tenant",
      objectName: objectName || "test-object",
      cid: `TEST-${Date.now()}`
    });
    logger.info({ jobId: job.id }, "Test invoice job queued");
    res.json({ jobId: job.id });
  });
}

// Global error handler (must be last middleware)
app.use((err: any, req: any, res: any, next: any) => {
  logger.error({ error: err.message, stack: err.stack }, "Unhandled error");
  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === "production" ? "Internal server error" : err.message,
  });
});

// Startup logic
const startServer = async () => {
  try {
    // Initialize services (Optional: can be moved to lazy init if preferred for serverless)
    await initStorage().catch(err => logger.warn({ error: err.message }, "Storage init failed, but continuing..."));
    
    if (process.env.NODE_ENV !== 'test' && !process.env.VERCEL) {
      app.listen(Number(port), '0.0.0.0', () => {
        logger.info({ port, host: '0.0.0.0' }, `Hardened Server running on http://127.0.0.1:${port}`);
      });
    }
  } catch (error: any) {
    logger.fatal({ error: error.message }, "Failed to start server");
    if (!process.env.VERCEL) process.exit(1); 
  }
};

// Only call startServer if this file is run directly (not imported)
// In Vercel, the app will be imported by the handler.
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

export default app;
