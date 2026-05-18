import crypto from "crypto";
import { logger } from "./logger";
import { prisma } from "../prisma";
import pLimit from "p-limit";

export type AIProviderStatus = "HEALTHY" | "DEGRADED" | "BLOCKED";
export type AIProvider = "gemini" | "nvidia" | "openai";

export interface AIHealthState {
  status: AIProviderStatus;
  quotaRemaining: number;
  lastError: string | null;
  cooldownUntil: Date | null;
}

/**
 * ENTERPRISE AI ORCHESTRATOR (Intelligence v3: Persistent)
 * Manages rate limiting, extraction caching, and automatic failover.
 * Uses Prisma for cluster-wide state synchronization.
 */
class AIOrchestrator {
  private static instance: AIOrchestrator;
  private limit = pLimit(3); // Global concurrency limit for this instance

  private constructor() {}

  public static getInstance(): AIOrchestrator {
    if (!AIOrchestrator.instance) {
      AIOrchestrator.instance = new AIOrchestrator();
    }
    return AIOrchestrator.instance;
  }

  /**
   * Orchestrates extraction with persistent caching and failover.
   */
  public async executeExtraction(
    ocrText: string,
    executeFn: (text: string, provider: AIProvider) => Promise<any>,
    tried: Set<AIProvider> = new Set()
  ): Promise<any> {
    const textHash = crypto.createHash("sha256").update(ocrText).digest("hex");

    // 1. PERSISTENT CACHE CHECK (L2)
    try {
      const cached = await prisma.aICache.findUnique({ where: { textHash } });
      if (cached) {
        logger.info({ textHash, provider: cached.provider }, "L2 Cache Hit: Returning persistent extraction");
        return cached.extractionResult;
      }
    } catch (e) {
      logger.warn({ textHash, error: (e as any).message }, "L2 Cache lookup failed, proceeding to AI");
    }

    if (tried.size >= 2) {
      logger.error({ tried: Array.from(tried) }, "All AI providers exhausted for this request, returning degraded state");
      return { error: "ALL_PROVIDERS_EXHAUSTED", state: "DEGRADED" };
    }

    // 2. PROVIDER SELECTION & HEALTH SYNC
    let provider = await this.getBestProvider(tried);
    tried.add(provider);
    
    let result;
    try {
      logger.info({ provider, stage: "ai_dispatch" }, "Dispatching AI extraction request");
      // Acquire concurrency slot ONLY for the duration of the direct external API call
      result = await this.limit(() => executeFn(ocrText, provider));
    } catch (err: any) {
      await this.updateHealth(provider, false, err.message);
      throw err;
    }

    // 3. FAILOVER HANDLING (Quota/Rate Limit/Timeout/General Error)
    if (result?.error && result?.error !== "NO_PROVIDER_AVAILABLE" && result?.error !== "SCHEMA_VALIDATION_FAILED") {
      await this.triggerCooldown(provider, result.error);
      logger.warn({ provider, error: result.error }, `Provider ${provider} failed with ${result.error}. Re-orchestrating with failover.`);
      return this.executeExtraction(ocrText, executeFn, tried); // Safe from deadlock!
    }

    // 4. PERSIST SUCCESSFUL EXTRACTION
    if (result && !result.error && !result.data?.error) {
      await this.saveToCache(textHash, result, provider);
      await this.updateHealth(provider, true);
    } else if (result?.error) {
      await this.updateHealth(provider, false, result.error);
    }

    return result;
  }

  private async getBestProvider(tried: Set<AIProvider>): Promise<AIProvider> {
    const preferred = (process.env.PREFERRED_PROVIDER as AIProvider) || "gemini";
    
    // Check health from DB singleton
    const health = await prisma.aIHealth.findMany();
    const findStatus = (p: string) => health.find((h: any) => h.id === p);

    const candidates: AIProvider[] = ["gemini", "nvidia"];
    candidates.sort((a, b) => (a === preferred ? -1 : b === preferred ? 1 : 0));

    for (const c of candidates) {
      if (tried.has(c)) continue;
      const h = findStatus(c);
      if (!h || this.isHealthy(h)) {
        logger.info({ provider: c }, "Selected healthy provider");
        return c;
      }
    }

    for (const c of candidates) {
      if (!tried.has(c)) {
        logger.info({ provider: c }, "All providers degraded/blocked, selecting untried fallback provider");
        return c;
      }
    }

    return preferred;
  }

  private isHealthy(h: any): boolean {
    if (!h) return true;
    if (h.status === "BLOCKED" && h.cooldownUntil && h.cooldownUntil > new Date()) return false;
    return true;
  }

  private async saveToCache(textHash: string, result: any, provider: string) {
    try {
      await prisma.aICache.upsert({
        where: { textHash },
        update: { extractionResult: result },
        create: {
          textHash,
          extractionResult: result,
          provider,
          model: "auto"
        }
      });
    } catch (e) {
      logger.error({ textHash, error: (e as any).message }, "Failed to persist AI Cache");
    }
  }

  private async triggerCooldown(p: AIProvider, error: string) {
    const cooldownMs = error === "QUOTA_EXHAUSTION" ? 3600000 : 30000;
    await prisma.aIHealth.upsert({
      where: { id: p },
      update: {
        status: "BLOCKED",
        lastError: error,
        cooldownUntil: new Date(Date.now() + cooldownMs)
      },
      create: {
        id: p,
        status: "BLOCKED",
        lastError: error,
        cooldownUntil: new Date(Date.now() + cooldownMs)
      }
    });
  }

  private async updateHealth(p: AIProvider, success: boolean, error?: string) {
    await prisma.aIHealth.upsert({
      where: { id: p },
      update: {
        status: success ? "HEALTHY" : "DEGRADED",
        lastError: success ? null : (error || "Unknown error"),
        updatedAt: new Date()
      },
      create: {
        id: p,
        status: success ? "HEALTHY" : "DEGRADED",
        lastError: success ? null : (error || "Unknown error")
      }
    });
  }

  public async getHealth(): Promise<Record<string, AIHealthState>> {
    const health = await prisma.aIHealth.findMany();
    return health.reduce((acc: any, h: any) => {
      acc[h.id] = h;
      return acc;
    }, {});
  }
}

export const orchestrator = AIOrchestrator.getInstance();
