import { Router } from "express";
import { prisma } from "../prisma";


const router = Router();

router.post("/ensure", async (req: any, res) => {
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
