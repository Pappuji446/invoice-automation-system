import { Worker, Job } from "bullmq";
import connection from "./redis";
import { prisma } from "./prisma";
import { getObjectBuffer } from "./services/storage";
import { performExtraction } from "./utils/extraction";
import { invoiceQueue } from "./queue";
import crypto from "crypto";
import "dotenv/config";
import { logger } from "./utils/logger";
import { withRetry } from "./utils/retry";
import { extractWithGemini } from "./utils/geminiExtraction";
import { buildConsensus } from "./utils/consensusEngine";

const pdfParse = require("pdf-parse");
const workerId = `worker-${process.env.HOSTNAME || crypto.randomUUID().slice(0, 8)}`;

import { DecisionResult, decide } from "./utils/validation";

// Shared connection imported above

// TEMPORARY DIAGNOSTIC — remove after verification
console.log("[DIAG] worker.ts loaded — connection.options.maxRetriesPerRequest:", (connection as any).options?.maxRetriesPerRequest);
console.log("[DIAG] typeof:", typeof (connection as any).options?.maxRetriesPerRequest);

interface PrismaInvoice {
  id: string;
  tenantId: string;
  fileHash: string | null;
  fileUrl: string;
  status: string;
  reason: string | null;
  decisionReason: string | null;
  needsReview: boolean | null;
  processedAt: Date | null;
}

interface InvoiceJobData {
  invoiceId: string;
  tenantId: string;
  objectName: string;
  cid?: string;
}
interface POSyncJobData {
  cid?: string;
}

console.log("[DIAG] About to create invoice-queue Worker");
const worker = new Worker(
  "invoice-queue",
  async (job: Job) => {
    try {
      const data = job.data as InvoiceJobData;
      const { invoiceId, cid: jobCid } = data;
      const cid = jobCid || crypto.randomUUID();
      logger.info({ cid, stage: "job_handler_invoked", invoiceId, jobId: job.id }, "Worker picked up job");

      // 1. Fetch initial invoice info
      const invoice = (await withRetry(() => prisma.invoice.findUnique({
        where: { id: invoiceId },
      }), 3, 1000, "Job Lookup")) as PrismaInvoice | null;

      if (!invoice) {
        logger.error({ cid, stage: "error", message: "Invoice not found", invoiceId, jobId: job.id }, "Invoice lookup failed");
        return;
      }

      // 2. Scoped Self-Healing (Reset stale PROCESSING jobs for this hash group)
      await withRetry(() => prisma.invoice.updateMany({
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
      }), 2, 500, "Stale Reset");

      const claimResult = (await withRetry(() => prisma.invoice.updateMany({
        where: {
          tenantId: invoice.tenantId,
          fileHash: invoice.fileHash,
          OR: [
            { status: "PENDING" },
            { status: "PROCESSING", processingOwner: null }
          ]
        },
        data: {
          status: "PROCESSING",
          processingOwner: workerId,
          processingStartedAt: new Date()
        }
      }), 2, 500, "Job Claim")) as { count: number };

      if (claimResult.count === 0) {
        logger.info({ cid, stage: "job_skipped", fileHash: invoice.fileHash, invoiceId: invoice.id }, "Group already claimed or processed, skipping.");
        return;
      }

      // 3.1 Safe Primary Selection
      const primary = (await prisma.invoice.findFirst({
        where: {
          tenantId: invoice.tenantId,
          fileHash: invoice.fileHash,
          processingOwner: workerId,
          status: "PROCESSING"
        }
      })) as PrismaInvoice | null;

      if (!primary) {
        logger.warn({ cid, stage: "job_aborted", message: "Lost ownership or primary not found after claim" }, "Ownership lost");
        return;
      }

      // 4. Download & Extract Text
      const buffer = await getObjectBuffer(primary.fileUrl);
      
      // 4.1 Metadata & Flags
      const fileName = primary.fileUrl.split("/").pop();
      const fileSize = buffer.length;
      const bufferSnippet = buffer.slice(0, 100).toString("utf8");
      const isPDF = bufferSnippet.includes("%PDF");
      const isDocx = primary.fileUrl.toLowerCase().endsWith(".docx") || buffer.slice(0, 4).toString("hex") === "504b0304";
      const isTxt = primary.fileUrl.toLowerCase().endsWith(".txt");
      
      logger.info({ cid, invoiceId: primary.id, fileName, fileSize, isPDF, isDocx }, "FILE_IDENTIFIED");

      // 4.2 Robust Extraction Pipeline
      let rawText = "";

      try {
        if (isDocx) {
          const mammoth = require("mammoth");
          const result = await mammoth.convertToHtml({ buffer });
          rawText = result.value.replace(/<\/p>/g, "\n").replace(/<[^>]+>/g, ""); 
        } else if (isPDF) {
          try {
            // Priority: pdfjs-dist (Standard for Node)
            const pdfjsLib = require("pdfjs-dist/legacy/build/pdf.js");
            // Use a more stable worker loading strategy
            const pdfjsWorker = require("pdfjs-dist/legacy/build/pdf.worker.js");
            pdfjsLib.GlobalWorkerOptions.workerPort = pdfjsWorker.workerPort;

            const loadingTask = pdfjsLib.getDocument({ 
              data: new Uint8Array(buffer), 
              useSystemFonts: true, 
              disableFontFace: true,
              stopAtErrors: false
            });
            
            const pdfDoc = await loadingTask.promise;
            let fullText = "";
            for (let i = 1; i <= pdfDoc.numPages; i++) {
              const page = await pdfDoc.getPage(i);
              const content = await page.getTextContent();
              
              // Group items by their Y-coordinate to preserve lines
              const lines: { [y: number]: any[] } = {};
              content.items.forEach((item: any) => {
                const y = Math.round(item.transform[5]);
                if (!lines[y]) lines[y] = [];
                lines[y].push(item);
              });

              // Sort lines from top to bottom (Y decreases downwards in PDF space)
              const sortedY = Object.keys(lines).map(Number).sort((a, b) => b - a);
              const pageText = sortedY.map(y => {
                // Sort items in the line from left to right
                return lines[y].sort((a, b) => a.transform[4] - b.transform[4])
                               .map(item => item.str)
                               .join(" ");
              }).join("\n");

              fullText += pageText + "\n";
            }
            rawText = fullText;

            // Combine results if both found something (Standard + Legacy)
            const pdfParseResult = await pdfParse(buffer).catch(() => ({ text: "" }));
            if (pdfParseResult.text && pdfParseResult.text.length > rawText.length) {
                rawText = pdfParseResult.text;
            }
          } catch (pdfErr: any) {
            logger.warn({ cid, error: pdfErr.message }, "Advanced PDF parsing failed, trying legacy pdf-parse");
            const pdf = await pdfParse(buffer).catch(() => ({ text: "" }));
            rawText = pdf.text || "";
          }
        } else {
          // Txt or Unknown
          rawText = buffer.toString("utf8", 0, 20000);
        }
      } catch (e: any) {
        logger.error({ cid, error: e.message }, "Extraction pipeline crash");
        rawText = "";
      }

      const normalizedText = rawText
        .replace(/\r\n/g, "\n")
        .replace(/[^\x20-\x7E\n]/g, " ") 
        .replace(/[ \t]+/g, " ")
        .replace(/\n\s*\n/g, "\n")
        .trim();

      const initialText = normalizedText;

      // 4.4 Mandatory Debug Logs
      logger.debug({ cid, initialTextLength: initialText.length, rawSnippet: rawText.slice(0, 200), normalizedSnippet: normalizedText.slice(0, 200) }, "Extraction debug");

      logger.info({ cid, textLength: initialText.length }, "Text extraction finalized");

      // 4.1 Classification check (Deferred from API)
      const isInvoice = (text: string) => /i\s*n\s*v\s*o\s*i\s*c\s*e|invoice|bill|total|amount|vendor|purchase|date/i.test(text);
      const isTestFile = fileName?.toLowerCase().includes("invoice");
      
      if (initialText && initialText.length > 50 && !isInvoice(initialText) && !isTestFile) {
        logger.info({ cid, stage: "worker_classification", status: "REJECTED" }, "File classified as not an invoice in worker");
        await prisma.invoice.update({
          where: { id: primary.id },
          data: {
            status: "REVIEW",
            reason: "NOT_AN_INVOICE",
            decisionReason: "The system did not recognize this file as an invoice.",
            needsReview: true,
            processedAt: new Date()
          }
        });
        return;
      }

      // 5. HYBRID EXTRACTION PIPELINE (Regex + Gemini in parallel)
      // Run both extraction engines in parallel (GEMINI DISABLED FOR DEBUGGING)
      const [regexResult, geminiResult] = await Promise.all([
        performExtraction(initialText, buffer, primary.fileUrl, cid).catch((err: any) => {
          logger.warn({ cid, error: err.message }, "Regex extraction failed");
          return { 
            data: { invoiceNumber: null, amount: null, vendor: null, poNumber: null, invoiceDate: null, extractionScore: 0.1, debugTrace: [{ stage: "crash", error: err.message }] } as any, 
            source: "mock", ms: 0, text: ""
          };
        }),
        extractWithGemini(initialText, cid).catch((err: any) => {
          logger.warn({ cid, error: err.message }, "Gemini extraction failed gracefully");
          return { data: null, latencyMs: 0, tokenUsage: null, error: err.message, source: "gemini" };
        })
      ]);

      const { data: regexExt, source: regexSource, ms: extractionMs, text: fullText } = regexResult;
      
      // Build consensus between AI and Regex
      const consensus = buildConsensus(regexExt, geminiResult.data, cid);

      // Synthesize final extraction from consensus with emergency fallback to regex
      const ext = {
        ...regexExt,
        invoiceNumber: consensus.invoiceNumber.value ?? regexExt.invoiceNumber,
        vendor: consensus.vendor.value ?? regexExt.vendor,
        amount: consensus.amount.value ?? regexExt.amount,
        poNumber: consensus.poNumber.value ?? regexExt.poNumber,
        invoiceDate: consensus.invoiceDate.value ?? regexExt.invoiceDate,
        extractionScore: consensus.overallConfidence,
        validationScore: consensus.validationScore,
        vendorConfidence: consensus.vendor.confidence,
        invoiceDateConfidence: consensus.invoiceDate.confidence,
        normalizedVendor: regexExt.normalizedVendor,
        needsReviewHint: regexExt.needsReviewHint || consensus.disagreements.length > 0 || !consensus.aiAvailable,
        debugTrace: [
          ...(regexExt.debugTrace || []),
          { stage: "consensus", source: consensus.overallSource, validationScore: consensus.validationScore, disagreements: consensus.disagreements },
          ...(geminiResult.data ? [{ stage: "gemini", latencyMs: geminiResult.latencyMs, tokens: geminiResult.tokenUsage, confidence: geminiResult.data.confidence }] : []),
          ...(geminiResult.error ? [{ stage: "gemini_error", error: geminiResult.error }] : [])
        ]
      };

      // Determine extraction source label
      const source = geminiResult.data 
        ? (consensus.disagreements.length === 0 ? "HYBRID_CONSENSUS" : "HYBRID_DISAGREE")
        : regexSource;

      // 6. Decision Engine
      const candidates = await prisma.purchaseOrder.findMany({ where: { tenantId: primary.tenantId } });
      
      let decision = decide({ extracted: ext, candidates });

      if (candidates.length === 0) {
        decision = { status: "REVIEW", explanation: "No PO match", reason: "NO_PO_MATCH" };
      }

      let { status, reason, explanation, matchType, percentDiff, confidenceScores } = decision;
      
      // SAFETY: Use Weighted Validation Scoring
      // If validationScore is very low, force REVIEW
      const lowConfidence = ext.validationScore < 0.4;
      const finalStatus = lowConfidence ? "REVIEW" : status;
      const finalReason = lowConfidence ? "LOW_VALIDATION_SCORE" : reason;
      const needsReview = finalStatus === "REVIEW";

      logger.info({ 
        cid, 
        stage: "hybrid_decision", 
        status: finalStatus, 
        extractionScore: ext.extractionScore,
        source,
        geminiAvailable: !!geminiResult.data,
        disagreements: consensus.disagreements.length,
        needsReview
      }, "Hybrid pipeline decision finalized");

      // 8. Transactional Finalize
      const operations: any[] = [
        prisma.invoice.update({
          where: { 
            id_tenantId: { id: primary.id, tenantId: primary.tenantId }
          },
          data: {
            invoiceNumber: ext.invoiceNumber || null,
            amount: Number.isFinite(ext.amount) ? ext.amount : null,
            poNumber: ext.poNumber || null,
            invoiceDate: ext.invoiceDate || null,
            vendor: ext.vendor || null,
            normalizedVendor: ext.normalizedVendor || null,
            extractionScore: ext.extractionScore,
            debugTrace: ext.debugTrace || null,
            rawText: fullText?.slice(0, 5000) || null,
            confidenceScores: { ...((confidenceScores as any) || {}), consensus: consensus.reasoning.slice(0, 10) },
            needsReview,
            status: finalStatus,
            reason: finalReason || null,
            decisionReason: explanation || null,
            matchType: matchType || null,
            percentDiff: Number.isFinite(percentDiff) ? percentDiff : null,
            extractionSource: source || null,
            extractionMs: Number.isFinite(extractionMs) ? Math.floor(extractionMs) : null,
            processedAt: new Date(),
            processingCompletedAt: new Date(),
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
              geminiLatency: geminiResult.latencyMs,
              geminiTokens: geminiResult.tokenUsage,
              consensus: { agreements: 5 - consensus.disagreements.length, disagreements: consensus.disagreements },
              finalStatus,
              reason: finalReason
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

      try {
        const jobData = job.data as InvoiceJobData;
        const targetInvoiceId = jobData?.invoiceId || "unknown";
        await prisma.invoice.update({
          where: { id: targetInvoiceId },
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
    } catch (err: any) {
      logger.error({ error: err.message, stack: err.stack }, "Worker job failed");

      try {
        const jobData = job.data as InvoiceJobData;
        const targetInvoiceId = jobData?.invoiceId || "unknown";
        await prisma.invoice.update({
          where: { id: targetInvoiceId },
          data: {
            status: "REVIEW",
            needsReview: true,
            errorMessage: "SAFE_FALLBACK"
          }
        });
      } catch (dbErr: any) {
        logger.error({ stage: "fallback_error", error: dbErr.message }, "Failed to update status after worker failure");
      }

      throw err;
    }
  },
  {
    connection,
    concurrency: 15,
    limiter: {
      max: 20,
      duration: 1000, // 20 ops/sec
    }
  }
);

// Dedicated BullMQ worker for PO sync queue
console.log("[DIAG] About to create po-sync Worker");
const poSyncWorker = new Worker(
  "po-sync-queue",
  async (job: Job) => {
    const data = (job.data || {}) as POSyncJobData;
    const cid = data.cid || crypto.randomUUID();
    const { syncAllPOSources } = require("./services/poSync");

    logger.info({ cid, stage: "po_sync_job_started", jobId: job.id, queue: "po-sync-queue" }, "PO sync job started");
    try {
      await syncAllPOSources();
      logger.info({ cid, stage: "po_sync_job_completed", jobId: job.id, queue: "po-sync-queue" }, "PO sync job completed");
    } catch (err: any) {
      logger.error({ cid, stage: "po_sync_job_failed", jobId: job.id, queue: "po-sync-queue", error: err?.message || String(err) }, "PO sync job failed");
      throw err;
    }
  },
  {
    connection,
    concurrency: 1,
    limiter: {
      max: 2,
      duration: 60_000,
    }
  }
);

worker.on("failed", (job: Job | undefined, err: any) => {
  logger.error({ stage: "job_failed", jobId: job?.id, error: err?.message || String(err) }, "Job failed");
});
poSyncWorker.on("failed", (job: Job | undefined, err: any) => {
  logger.error({ stage: "po_sync_job_failed_event", jobId: job?.id, error: err?.message || String(err), queue: "po-sync-queue" }, "PO sync job failed");
});

logger.info({ workerId, concurrency: 15, queue: "invoice-queue" }, "Worker initialized");
logger.info({ workerId, concurrency: 1, queue: "po-sync-queue" }, "PO sync worker initialized");

// --- Startup Health Check ---
async function checkHealth() {
  try {
    await withRetry(() => prisma.$connect(), 3, 1000, "Startup DB Check");
    logger.info("Prisma connected");
  } catch (err: any) {
    logger.error({ error: err.message }, "Prisma connection failed");
  }
}
checkHealth();

// --- Global Staleness Recovery (Hardening) ---

async function globalStaleRescue() {
  const STALE_TIMEOUT = parseInt(process.env.STALE_JOB_TIMEOUT_MS || String(15 * 60 * 1000));
  try {
    // Guard: Ensure Prisma is connected and schema is likely ready
    await withRetry(() => prisma.$connect(), 2, 500, "Rescue Connection Check");
    
    interface StaleInvoice {
      id: string;
      tenantId: string;
      fileUrl: string | null;
    }

    // 1. Find stale jobs
    const staleJobs = (await withRetry(() => prisma.invoice.findMany({
      where: {
        status: "PROCESSING",
        processingStartedAt: {
          lt: new Date(Date.now() - STALE_TIMEOUT)
        }
      },
      select: { id: true, tenantId: true, fileUrl: true }
    }), 2, 500, "Find Stale Jobs")) as StaleInvoice[];

    if (staleJobs.length === 0) return;

    const ids = staleJobs.map(j => j.id);

    // 2. Reset in DB
    await withRetry(() => prisma.invoice.updateMany({
      where: { id: { in: ids } },
      data: {
        status: "PENDING",
        processingOwner: null,
        processingStartedAt: null
      }
    }), 2, 500, "Reset Stale Jobs");

    // 3. Re-enqueue in BullMQ
    for (const job of staleJobs) {
      await invoiceQueue.add("process-invoice", {
        invoiceId: job.id,
        tenantId: job.tenantId,
        objectName: job.fileUrl || "",
        cid: `RESCUE-${crypto.randomUUID().slice(0,8)}`
      });
    }

    logger.info({ stage: "global_recovery", resetCount: ids.length, timeout: STALE_TIMEOUT }, "Rescued and re-enqueued stale PROCESSING jobs");
  } catch (err: any) {
    if (err.message.includes("Can't reach database server") || err.message.includes("Connection terminated unexpectedly") || err.message.includes("Server has closed the connection")) {
      logger.warn({ stage: "global_recovery_connection_issue", error: err.message }, "Stale rescue skipped: Database currently unreachable");
    } else {
      logger.error({ stage: "global_recovery_error", error: err.message }, "Failed to run global stale rescue");
    }
  }
}

// Run at startup
globalStaleRescue();

// Run every 5 minutes in prod, 30s in dev/test
const RESCUE_INTERVAL = process.env.NODE_ENV === "production" ? 5 * 60 * 1000 : 30 * 1000;
setInterval(globalStaleRescue, RESCUE_INTERVAL);

// --- Graceful Shutdown ---
async function shutdown(signal: string) {
  logger.info({ stage: "shutdown_initiated", signal }, `Worker received ${signal}. Cleaning up...`);
  
  try {
    // 1. Stop taking new jobs and wait for active ones to finish
    await worker.close();
    await poSyncWorker.close();
    logger.info("BullMQ worker closed.");

    // 2. Disconnect from DB
    await prisma.$disconnect();
    logger.info("Prisma disconnected.");

    process.exit(0);
  } catch (err: any) {
    logger.error({ error: err.message }, "Error during graceful shutdown");
    process.exit(1);
  }
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// --- Automated PO Sync Job ---
const { syncAllPOSources } = require("./services/poSync");
// Run every 15 minutes
const PO_SYNC_INTERVAL = 15 * 60 * 1000;
setInterval(syncAllPOSources, PO_SYNC_INTERVAL);

// Initial sync on startup
setTimeout(syncAllPOSources, 5000);
