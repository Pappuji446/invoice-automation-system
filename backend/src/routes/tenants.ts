import { Router } from "express";
import { prisma } from "../prisma";


const router = Router();

router.post("/ensure", async (req: any, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({ error: "FORBIDDEN", message: "Development endpoint disabled in production." });
  }
  // Development-only: create or verify a tenant exists
  // In production, tenants should be created via the registration flow or admin tool
  const { tenantId, name } = req.body;

  try {
    const tenant = await prisma.tenant.upsert({
      where: { id: tenantId },
      update: {},
      create: { 
        id: tenantId, 
        name: name || tenantId 
      }
    });

    res.json(tenant);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
