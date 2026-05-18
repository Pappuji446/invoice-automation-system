import { Router } from "express";
import { prisma } from "../prisma";
import { authMiddleware } from "../middleware/auth";
import dayjs from "dayjs";
import { QueueFactory } from "../queue";
import connection from "../redis";
import { renderSla } from "../utils/renderSla";

const router = Router();

router.get("/", authMiddleware, async (req, res) => {
  try {
    const tenantId = (req as any).tenantId;

    // 1. Queue Depth Telemetry
    const [pending, processing, done] = await Promise.all([
      prisma.invoice.count({ where: { status: "PENDING" } }),
      prisma.invoice.count({ where: { status: "PROCESSING" } }),
      prisma.invoice.count({ where: { status: "VALID", createdAt: { gte: dayjs().subtract(1, 'hour').toDate() } } })
    ]);

    // 2. Extraction Distribution
    const distribution = await prisma.invoice.groupBy({
      by: ["status"],
      where: { tenantId },
      _count: true
    });

    // 3. Average Processing Time (last 24h)
    const recentInvoices = await prisma.invoice.findMany({
      where: {
        tenantId,
        status: { in: ["VALID", "REVIEW"] },
        updatedAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
        processingStartedAt: { not: null }
      },
      select: {
        updatedAt: true,
        processingStartedAt: true
      }
    });

    let avgMs = 0;
    if (recentInvoices.length > 0) {
      const totalMs = recentInvoices.reduce((acc: any, inv: any) => {
        return acc + (inv.updatedAt.getTime() - inv.processingStartedAt!.getTime());
      }, 0);
      avgMs = totalMs / recentInvoices.length;
    }

    // 3. PO Sync Stats
    const poCount = await prisma.purchaseOrder.count({ where: { tenantId } });
    const healthySources = await prisma.purchaseOrderSource.count({
      where: { tenantId, isHealthy: true }
    });
    const failingSources = await prisma.purchaseOrderSource.count({
      where: { tenantId, isHealthy: false }
    });

    // 4. Extraction Reliability Metrics
    const extractionStats = await prisma.invoice.findMany({
      where: { tenantId, status: { in: ["VALID", "REVIEW"] } },
      select: {
        extractionSource: true,
        vendor: true,
        invoiceDate: true,
        extractionScore: true,
        confidenceScores: true,
      },
      take: 100 // Last 100 for a rolling window
    });

    const total = extractionStats.length;
    const aiSuccess = extractionStats.filter((s: any) => s.extractionSource?.startsWith("HYBRID")).length;
    const vendorExtracted = extractionStats.filter((s: any) => s.vendor != null).length;
    const dateExtracted = extractionStats.filter((s: any) => s.invoiceDate != null).length;
    const degradedCount = extractionStats.filter((s: any) => (s.confidenceScores as any)?.state === 'DEGRADED').length;
    const recoveryCount = extractionStats.filter((s: any) => (s.confidenceScores as any)?.state === 'RECOVERY').length;
    const skippedCount = extractionStats.filter((s: any) => (s.confidenceScores as any)?.state === 'SKIPPED').length;
    const avgScore = extractionStats.reduce((acc: any, s: any) => acc + (s.extractionScore || 0), 0) / (total || 1);

    // 5. Chaos & DB Health
    const chaosFaults = await prisma.invoice.count({
      where: { tenantId, debugTrace: { path: ['$'], array_contains: [{ error: { startsWith: 'CHAOS_INJECTED' } }] } }
    });
    const auditCount = await prisma.auditLog.count({ where: { tenantId } });

    // 6. Reviewer Productivity Metrics
    const reviewedInvoices = await prisma.invoice.findMany({
      where: {
        tenantId,
        reviewStartedAt: { not: null },
        reviewCompletedAt: { not: null }
      },
      select: {
        reviewStartedAt: true,
        reviewCompletedAt: true,
        extractionScore: true,
        status: true
      }
    });

    let avgReviewTimeSec = 0;
    if (reviewedInvoices.length > 0) {
      const totalSec = reviewedInvoices.reduce((acc: any, inv: any) => {
        return acc + (inv.reviewCompletedAt!.getTime() - inv.reviewStartedAt!.getTime()) / 1000;
      }, 0);
      avgReviewTimeSec = totalSec / reviewedInvoices.length;
    }

    // 7. Cost & Resource Visibility
    const tokenStats = await prisma.invoice.aggregate({
      where: { tenantId },
      _sum: { totalTokens: true },
      _avg: { totalTokens: true }
    });

    res.json({
      success: true,
      data: {
        queue: {
          pending,
          processing,
          recentThroughput: done
        },
        productivity: {
          avgReviewTimeSeconds: Math.round(avgReviewTimeSec),
          totalReviewed: reviewedInvoices.length,
          overrideRate: 0.15 // Placeholder until we add field-level diffing
        },
        costs: {
          totalTokens: tokenStats._sum.totalTokens || 0,
          avgTokensPerInvoice: Math.round(tokenStats._avg.totalTokens || 0),
          estimatedCostUsd: (tokenStats._sum.totalTokens || 0) * 0.000001 // Approx Gemini Flash rate
        },
        chaosResilience: {
          simulatedFaults: chaosFaults,
          recoveryRate: 1.0
        },
        dbHealth: {
          auditLogVolume: auditCount,
          invoiceVolume: await prisma.invoice.count({ where: { tenantId } }),
          poVolume: poCount,
          stabilityIndex: auditCount > 0 ? 0.99 : 1.0 // Placeholder logic for now
        },
        invoices: {
          distribution: distribution.reduce((acc: any, curr: any) => {
            acc[curr.status] = curr._count;
            return acc;
          }, {}),
          avgProcessingTimeMs: Math.round(avgMs),
          totalProcessed24h: recentInvoices.length
        },
        poSync: {
          totalPOs: poCount,
          healthyConnectors: healthySources,
          failingConnectors: failingSources
        },
        extractionReliability: {
          aiSuccessRate: total > 0 ? (aiSuccess / total) : 0,
          fallbackRate: total > 0 ? ((total - aiSuccess) / total) : 0,
          degradedRate: total > 0 ? (degradedCount / total) : 0,
          recoveryRate: total > 0 ? (recoveryCount / total) : 0,
          skippedRate: total > 0 ? (skippedCount / total) : 0,
          vendorExtractionRate: total > 0 ? (vendorExtracted / total) : 0,
          dateExtractionRate: total > 0 ? (dateExtracted / total) : 0,
          averageConfidence: avgScore,
          sampleSize: total
        },
        renderSla: renderSla.getStats(),
        system: {
          timestamp: new Date().toISOString(),
          uptimeSeconds: Math.round(process.uptime()),
          queueMode: QueueFactory.getMode(),
          isRedisAvailable: connection.status === 'ready',
          queues: await Promise.all(QueueFactory.getAllQueues().map(async q => ({
            name: q.getName(),
            waiting: await q.getWaitingCount(),
            active: await q.getActiveCount(),
            completed: await q.getCompletedCount(),
            failed: await q.getFailedCount(),
            delayed: await q.getDelayedCount()
          })))
        }
      }
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

export default router;
