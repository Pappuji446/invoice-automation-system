import { Request, Response, NextFunction } from "express";
import { verifyAccessToken, TokenPayload } from "../utils/auth";
import { logger } from "../utils/logger";

// Extend Express Request interface to include tenant and user information
export interface AuthenticatedRequest extends Request {
  userId?: string;
  tenantId?: string;
}

export const authMiddleware = async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
  // Internal bypass for automation/testing scripts
  const bypassSecret = req.headers["x-internal-bypass"];
  const internalSecret = process.env.INTERNAL_BYPASS_SECRET || "internal-test-secret-123";
  
  if (bypassSecret === internalSecret) {
    req.tenantId = (req.headers["x-tenant-id"] as string) || "demo@brex";
    return next();
  }

  const authHeader = req.headers.authorization;
  const queryToken = req.query.token as string;
  const token = (authHeader && authHeader.startsWith("Bearer ")) ? authHeader.split(" ")[1] : queryToken;

  if (!token) {
    return res.status(401).json({ error: "Authentication required (Access Token missing)" });
  }

  try {
    const decoded: TokenPayload = verifyAccessToken(token);

    // Attach identity to request
    req.userId = decoded.sub;
    req.tenantId = decoded.tenantId;

    next();
  } catch (error: any) {
    if (error.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Access token expired", code: "TOKEN_EXPIRED" });
    }
    logger.warn({ stage: "auth_middleware", error: error.message }, "Invalid access token");
    return res.status(401).json({ error: "Invalid access token" });
  }
};
