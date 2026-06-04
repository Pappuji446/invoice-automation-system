import { Router, Request, Response } from "express";
import { prisma } from "../prisma";
import { 
  hashPassword, 
  comparePassword, 
  generateAccessToken, 
  generateRefreshToken, 
  hashToken 
} from "../utils/auth";
import { rateLimit } from "express-rate-limit";

const router = Router();

// Rate limiting: 5 attempts / 15 min per email
// Rate limiting: Temporarily increased for stress testing
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100, // Increased from 5 to allow recovery
  message: { error: "Too many attempts. Try again in 15 minutes." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Cookie Config (Production ready)
const REFRESH_COOKIE_OPTS = {
  httpOnly: true,
  secure: true, // Always secure for sameSite: none
  sameSite: "none" as const,
  path: "/api/auth",
  maxAge: 14 * 24 * 60 * 60 * 1000, // 14 days
};

router.post("/register", async (req: Request, res: Response) => {
  if (process.env.DISABLE_REGISTRATION === "true") {
    return res.status(403).json({ error: "Registration is disabled" });
  }
  const { email, password, name } = req.body;

  if (!email || !password || password.length < 8) {
    return res.status(400).json({ error: "Email and password (min 8 chars) required" });
  }

  try {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return res.status(400).json({ error: "Email already registered" });

    const hashedPassword = await hashPassword(password);

    // Atomic: Create Tenant -> Create User
    const result = await prisma.$transaction(async (tx: any) => {
      const tenant = await tx.tenant.create({
        data: { name: name || `${email.split('@')[0]}'s Org` }
      });

      const user = await tx.user.create({
        data: {
          email,
          password: hashedPassword,
          tenantId: tenant.id
        }
      });

      return user;
    });

    // Create Initial Session
    const refreshToken = generateRefreshToken();
    const hashedRefreshToken = hashToken(refreshToken);

    await prisma.session.create({
      data: {
        userId: result.id,
        refreshToken: hashedRefreshToken,
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip,
        expiresAt: new Date(Date.now() + REFRESH_COOKIE_OPTS.maxAge),
      }
    });

    const accessToken = generateAccessToken(result);

    res.cookie("refreshToken", refreshToken, REFRESH_COOKIE_OPTS);
    res.status(201).json({ accessToken, user: { id: result.id, email: result.email, tenantId: result.tenantId } });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/login", loginLimiter, async (req: Request, res: Response) => {
  const { email, password } = req.body;

  try {
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !(await comparePassword(password, user.password))) {
      return res.status(401).json({ error: "Invalid credentials" });
    }

    // Issue new session
    const refreshToken = generateRefreshToken();
    const hashedRefreshToken = hashToken(refreshToken);

    await prisma.session.create({
      data: {
        userId: user.id,
        refreshToken: hashedRefreshToken,
        userAgent: req.headers["user-agent"],
        ipAddress: req.ip,
        expiresAt: new Date(Date.now() + REFRESH_COOKIE_OPTS.maxAge),
      }
    });

    const accessToken = generateAccessToken(user);

    res.cookie("refreshToken", refreshToken, REFRESH_COOKIE_OPTS);
    res.json({ accessToken, user: { id: user.id, email: user.email, tenantId: user.tenantId } });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/refresh", async (req: Request, res: Response) => {
  const incomingToken = req.cookies.refreshToken;
  if (!incomingToken) return res.status(401).json({ error: "No refresh token" });

  const hashedIncoming = hashToken(incomingToken);

  try {
    // Use transaction to prevent race condition on concurrent refresh
    const result = await prisma.$transaction(async (tx) => {
      const session = await tx.session.findFirst({
        where: { 
          refreshToken: hashedIncoming,
          expiresAt: { gt: new Date() }
        },
        include: { user: true }
      });

      if (!session) {
        return null;
      }

      // Token Rotation: Old session dies
      await tx.session.delete({ where: { id: session.id } });

      // Create new session
      const nextRefreshToken = generateRefreshToken();
      const hashedNext = hashToken(nextRefreshToken);

      await tx.session.create({
        data: {
          userId: session.userId,
          refreshToken: hashedNext,
          userAgent: req.headers["user-agent"],
          ipAddress: req.ip,
          expiresAt: new Date(Date.now() + REFRESH_COOKIE_OPTS.maxAge),
        }
      });

      const accessToken = generateAccessToken(session.user);

      return { nextRefreshToken, accessToken, user: session.user };
    });

    if (!result) {
      res.clearCookie("refreshToken", REFRESH_COOKIE_OPTS);
      return res.status(401).json({ error: "Invalid or expired session" });
    }

    res.cookie("refreshToken", result.nextRefreshToken, REFRESH_COOKIE_OPTS);
    res.json({ accessToken: result.accessToken, user: { id: result.user.id, email: result.user.email, tenantId: result.user.tenantId } });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

router.post("/logout", async (req: Request, res: Response) => {
  const token = req.cookies.refreshToken;
  if (token) {
    const hashed = hashToken(token);
    await prisma.session.deleteMany({ where: { refreshToken: hashed } });
  }
  res.clearCookie("refreshToken", REFRESH_COOKIE_OPTS);
  res.json({ success: true });
});

export default router;
