import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
dotenv.config();

import invoiceRoutes from "./routes/invoices";
import authRoutes from "./routes/auth";
import tenantRoutes from "./routes/tenants";
import { initStorage } from "./services/storage";
import { logger } from "./utils/logger";
import { prisma } from "./prisma";

const app = express();
const port = process.env.PORT || 3001;

// Security Middleware
app.use(helmet({
  crossOriginResourcePolicy: false,
  crossOriginEmbedderPolicy: false,
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      "frame-ancestors": ["'self'", ...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : [])],
    },
  },
  frameguard: false, // Allow embedding in iframes
}));
app.use(cookieParser());
app.use(cors({
  origin: process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : true,
  credentials: true
}));
app.use(express.json());

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/tenants", tenantRoutes);
app.use("/api/invoices", invoiceRoutes);

// Health check
app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

// Startup logic
const startServer = async () => {
  try {
    // Initialize services
    await initStorage();

    logger.info("Storage services synchronized.");
    
    app.listen(Number(port), '0.0.0.0', () => {
      logger.info({ port, host: '0.0.0.0' }, `Hardened Server running on http://127.0.0.1:${port}`);
    });
  } catch (error: any) {
    logger.fatal({ error: error.message }, "Failed to start server due to service initialization failure");
    process.exit(1); // Exit if critical services like MinIO are down
  }
};

startServer();
