import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config();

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

// Test endpoint for pipeline verification (Disabled in production)
app.post("/test-invoice", async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({ error: "FORBIDDEN", message: "Development endpoint disabled in production." });
  }
  const { invoiceId, tenantId, objectName } = req.body;
  const { invoiceQueue } = require("./queue");
  const job = await invoiceQueue.add("process-invoice", {
    invoiceId: invoiceId || "test-id",
    tenantId: tenantId || "test-tenant",
    objectName: objectName || "test-object",
    cid: `TEST-${Date.now()}`
  });
  console.log("JOB QUEUED:", job.id);
  res.json({ jobId: job.id });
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
}

export default app;
