import { Router } from "express";
import { orchestrator } from "../utils/aiOrchestrator";

const router = Router();

// GET /api/ai/health
router.get("/health", async (req, res) => {
  try {
    const health = await orchestrator.getHealth();
    const preferred = (process.env.PREFERRED_PROVIDER as any) || "gemini";
    
    // Consolidate for the dashboard UI
    const summary = {
      status: health[preferred]?.status || "HEALTHY",
      quotaRemaining: Object.values(health).reduce((acc, h) => acc + h.quotaRemaining, 0),
      cooldownUntil: health[preferred]?.cooldownUntil,
      lastError: health[preferred]?.lastError,
      providers: health // Keep full details for advanced debugging
    };
    
    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch AI health" });
  }
});

export default router;
