import { Worker } from "bullmq";
import { prisma } from "./prisma";
import { getObjectBuffer } from "./services/storage";
import { performExtraction } from "./utils/extraction";
import { invoiceQueue } from "./queue";
import crypto from "crypto";
import "dotenv/config";
import { logger } from "./utils/logger";

const pdfParse = require("pdf-parse");
const workerId = `worker-${process.env.HOSTNAME || crypto.randomUUID().slice(0, 8)}`;

import { DecisionResult, decide } from "./utils/validation";

const connection = {
  host: process.env.REDIS_HOST || "redis",
  port: parseInt(process.env.REDIS_PORT || "6379"),
};

const worker = new Worker(
  "invoice-queue",
  async (job) => {
    try {
      const { invoiceId, cid: jobCid } = (job.data as any);
      const cid = jobCid || crypto.randomUUID();
      logger.info({ cid, stage: "job_handler_invoked", invoiceId, jobId: job.id }, "Worker picked up job");

      // 1. Fetch initial invoice info
      const invoice = await prisma.invoice.findUnique({
        where: { id: invoiceId },
      });

      if (!invoice) {
        logger.error({ cid, stage: "error", message: "Invoice not found", invoiceId, jobId: job.id }, "Invoice lookup failed");
        return;
      }

      // 2. Scoped Self-Healing (Reset stale PROCESSING jobs for this hash group)
      await prisma.invoice.updateMany({
        where: {
          tenantId: invoice.tenantId,
          fileHash: invoice.fileHash,
          status: "PROCESSING",
          processingStartedAt: { lt: new Date(Date.now() - 5 * 60 * 1000) }
        },
        data: {
          status: "PENDING",
          processingOwner: null,
          processingStartedAt: null
        }
      });

      // 3. Two-Phase Atomic Claim (Claim the group)
      const claimResult = await prisma.invoice.updateMany({
        where: {
          tenantId: invoice.tenantId,
          fileHash: invoice.fileHash,
          status: "PENDING"
        },
        data: {
          status: "PROCESSING",
          processingOwner: workerId,
          processingStartedAt: new Date()
        }
      });

      if (claimResult.count === 0) {
        logger.info({ cid, stage: "job_skipped", fileHash: invoice.fileHash, invoiceId: invoice.id }, "Group already claimed or processed, skipping.");
        return;
      }

      // 3.1 Safe Primary Selection
      const primary = await prisma.invoice.findFirst({
        where: {
          tenantId: invoice.tenantId,
          fileHash: invoice.fileHash,
          processingOwner: workerId,
          status: "PROCESSING"
        }
      });

      if (!primary) {
        logger.warn({ cid, stage: "job_aborted", message: "Lost ownership or primary not found after claim" }, "Ownership lost");
        return;
      }

      // 4. Download & Extract Text
      const buffer = await getObjectBuffer(primary.fileUrl);
      let initialText = "";
      const isDocx = primary.fileUrl.toLowerCase().endsWith(".docx");

      try {
        if (isDocx) {
          const mammoth = require("mammoth");
          const result = await mammoth.convertToHtml({ buffer });
          initialText = result.value
            .replace(/<\/p>/g, "\n")
            .replace(/<[^>]+>/g, ""); // Strip remaining tags
        } else {
          const pdf = await pdfParse(buffer);
          initialText = pdf.text;
        }
      } catch (e: any) {
        logger.warn({ cid, stage: "parse_warn", invoiceId: primary.id, error: e.message, isDocx }, "Text extraction failed, proceeding to fallback");
      }

      // 5. Extractions
      const { data: extracted, source, ms: extractionMs } = await performExtraction(initialText, buffer, primary.fileUrl);

      // 6. Simplified PO Lookup (Candidates)
      const candidates = await prisma.purchaseOrder.findMany({
        where: { tenantId: primary.tenantId }
      });

      // 7. Simple Decision Engine
      let { status, reason, explanation, matchType, percentDiff } = decision;
      
      // Override for OCR timeouts to ensure safety
      if (source === "ocr_timeout") {
        status = "REVIEW";
        reason = "OCR_TIMEOUT";
      }
      
      const needsReview = status === "REVIEW";

      logger.info({ 
        cid, 
        stage: "decision_made", 
        status, 
        reason,
        explanation
      }, "Simplified decision engine processed audit");

      // 8. Transactional Finalize
      const operations: any[] = [
        prisma.invoice.update({
          where: { 
            id_tenantId: { id: primary.id, tenantId: primary.tenantId }
          },
          data: {
            invoiceNumber: extracted.invoiceNumber || null,
            amount: Number.isFinite(extracted.amount) ? extracted.amount : null,
            poNumber: extracted.poNumber || null,
            invoiceDate: extracted.invoiceDate || null,
            vendor: extracted.vendor || null,
            normalizedVendor: extracted.vendor || null,
            confidence: 1.0,
            needsReview,
            status,
            reason: reason || null,
            decisionReason: explanation || null,
            matchType: matchType || null,
            percentDiff: Number.isFinite(percentDiff) ? percentDiff : null,
            extractionSource: source || null,
            extractionMs: Number.isFinite(extractionMs) ? Math.floor(extractionMs) : null,
            processedAt: new Date(),
          },
        }),
        prisma.invoice.updateMany({
          where: {
            tenantId: primary.tenantId,
            fileHash: primary.fileHash,
            id: { not: primary.id },
            status: "PROCESSING"
          },
          data: {
            status: "REVIEW",
            reason: "DUPLICATE: Original is " + primary.id,
            needsReview: true
          }
        }),
        prisma.auditLog.create({
          data: {
            action: "EXTRACTION_COMPLETE",
            tenantId: primary.tenantId,
            invoiceId: primary.id,
            metadata: {
              cid,
              extractionSource: source,
              extracted: extracted as any,
              finalStatus: status,
              reason: reason
            }
          }
        })
      ];

      const finalizeResult = await prisma.$transaction(operations);

      if (!finalizeResult[0]) {
        logger.warn({ cid, stage: "job_aborted_finalize", message: "Lost ownership during finalization phase" }, "Ownership lost");
        return;
      }

      logger.info({
        cid,
        stage: "extraction_complete",
        invoiceId: primary.id,
        status,
        source,
        processingMs: extractionMs,
        needsReview,
        reason
      }, "Pipeline complete");

    } catch (e: any) {
      console.error("WORKER FAILURE:", JSON.stringify(e, Object.getOwnPropertyNames(e), 2));

      try {
        await prisma.invoice.update({
          where: { id: job.data.invoiceId },
          data: {
            status: "REVIEW",
            needsReview: true,
            errorMessage: "SAFE_FALLBACK"
          }
        });
      } catch (dbErr: any) {
        logger.error({ stage: "fallback_error", error: dbErr.message }, "Failed to update status after worker failure");
      }

      return;
    }
  },
  {
    connection: connection as any,
    concurrency: 5,
    limiter: {
      max: 10,
      duration: 1000, // 10 ops/sec
    }
  }
);

worker.on("failed", (job, err) => {
  logger.error({ stage: "job_failed", jobId: job?.id, error: err.message }, "Job failed");
});

logger.info({ workerId, concurrency: 5 }, "Worker initialized");

// --- Global Staleness Recovery (Hardening) ---

async function globalStaleRescue() {
  const STALE_TIMEOUT = parseInt(process.env.STALE_JOB_TIMEOUT_MS || String(15 * 60 * 1000));
  try {
    // 1. Find stale jobs
    const staleJobs = await prisma.invoice.findMany({
      where: {
        status: "PROCESSING",
        processingStartedAt: {
          lt: new Date(Date.now() - STALE_TIMEOUT)
        }
      },
      select: { id: true, tenantId: true, fileUrl: true }
    });

    if (staleJobs.length === 0) return;

    const ids = staleJobs.map(j => j.id);

    // 2. Reset in DB
    await prisma.invoice.updateMany({
      where: { id: { in: ids } },
      data: {
        status: "PENDING",
        processingOwner: null,
        processingStartedAt: null
      }
    });

    // 3. Re-enqueue in BullMQ
    for (const job of staleJobs) {
      await invoiceQueue.add("process-invoice", {
        invoiceId: job.id,
        tenantId: job.tenantId,
        objectName: job.fileUrl,
        cid: `RESCUE-${crypto.randomUUID().slice(0,8)}`
      });
    }

    logger.info({ stage: "global_recovery", resetCount: ids.length, timeout: STALE_TIMEOUT }, "Rescued and re-enqueued stale PROCESSING jobs");
  } catch (err: any) {
    logger.error({ stage: "global_recovery_error", error: err.message }, "Failed to run global stale rescue");
  }
}

// Run at startup
globalStaleRescue();

// Run every 5 minutes in prod, 30s in dev/test
const RESCUE_INTERVAL = process.env.NODE_ENV === "production" ? 5 * 60 * 1000 : 30 * 1000;
setInterval(globalStaleRescue, RESCUE_INTERVAL);
