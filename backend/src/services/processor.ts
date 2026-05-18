import { prisma } from "../prisma";
import { getObjectBuffer } from "./storage";
import { performExtraction } from "../utils/extraction";
import crypto from "crypto";
import { logger } from "../utils/logger";
import { withRetry } from "../utils/retry";
import path from "path";
const pdfParse = require("pdf-parse");
import { DecisionResult, decide } from "../utils/validation";
import { extractWithGemini } from "../utils/geminiExtraction";
import { buildConsensus } from "../utils/consensusEngine";
import { safeConfidence } from "../utils/safeNum";
import { renderSafeHtml } from "../utils/renderUtils";
import { uploadBuffer } from "./storage";

export async function processInvoice(invoiceId: string, tenantId: string, objectName: string, cid: string) {
  try {
    logger.info({ cid, stage: "processing_started", invoiceId }, "Starting unified processor");

    // 1. Fetch initial invoice info with Durable Verification
    const dbStartTime = Date.now();
    const invoice = await withRetry(async () => {
      const inv = await prisma.invoice.findUnique({
        where: { id_tenantId: { id: invoiceId, tenantId } },
      });
      if (!inv) {
        // Explicitly check if it's a replication delay or a missing record
        throw new Error("GHOST_RECORD_DETECTED: Invoice record not yet persistent in DB");
      }
      return inv;
    }, 5, 2000, "Durable Job Lookup"); // Increased retries and delay for Neon cold starts

    const dbLatency = Date.now() - dbStartTime;
    logger.info({ cid, dbLatency, invoiceId }, "Persistence verified");

    if (!invoice) {
      logger.error({ cid, stage: "error", message: "Invoice not found after retries", invoiceId }, "Critical persistence failure");
      return;
    }

    // 2. Download & Extract Text
    const buffer = await getObjectBuffer(objectName);
    const fileName = objectName.split("/").pop();
    const isPDF = buffer.slice(0, 4).toString("ascii") === "%PDF";
    const isDocx = objectName.toLowerCase().endsWith(".docx") || buffer.slice(0, 4).toString("hex") === "504b0304";
    const isImage = objectName.toLowerCase().match(/\.(jpg|jpeg|png)$/i);

    let rawText = "";

    if (isDocx) {
      const mammoth = require("mammoth");
      const result = await mammoth.convertToHtml({ buffer });
      rawText = result.value.replace(/<\/p>/g, "\n").replace(/<[^>]+>/g, "");
    } else if (isPDF) {
      const pdf = await pdfParse(buffer).catch(() => ({ text: "" }));
      rawText = pdf.text || "";
    } else if (isImage) {
      // For images, we rely heavily on Gemini Vision or Tesseract in the extraction util
      rawText = "[IMAGE_CONTENT]"; 
    } else {
      rawText = buffer.toString("utf8", 0, 20000);
    }

    const normalizedText = rawText.trim();
    logger.info({ cid, textLength: normalizedText.length }, "Text extraction finalized");

    // 3. Extraction Pipeline
    const [regexResult, geminiResult] = await Promise.all([
      performExtraction(normalizedText, buffer, objectName, cid),
      extractWithGemini(normalizedText, cid)
    ]);

    const { data: regexExt, source: regexSource, ms: extractionMs, text: fullText } = regexResult;
    const consensus = buildConsensus(regexExt, geminiResult.data, cid, geminiResult.error);

    const ext = {
      ...regexExt,
      invoiceNumber: consensus.invoiceNumber.value ?? regexExt.invoiceNumber,
      vendor: consensus.vendor.value ?? regexExt.vendor,
      amount: consensus.amount.value ?? regexExt.amount,
      poNumber: consensus.poNumber.value ?? regexExt.poNumber,
      invoiceDate: consensus.invoiceDate.value ?? regexExt.invoiceDate,
      extractionScore: safeConfidence(consensus.overallConfidence),
      validationScore: safeConfidence(consensus.validationScore),
      debugTrace: [
        ...(regexExt.debugTrace || []),
        { stage: "consensus", source: consensus.overallSource, disagreements: consensus.disagreements },
        ...(geminiResult.data ? [{ stage: "gemini", latencyMs: geminiResult.latencyMs }] : []),
        ...(geminiResult.error ? [{ stage: "gemini_error", error: geminiResult.error }] : [])
      ]
    };

    const source = geminiResult.data ? "HYBRID" : regexSource;

    // 4. Decision Engine
    const [candidates, rawAliases] = await Promise.all([
      prisma.purchaseOrder.findMany({ where: { tenantId } }),
      prisma.vendorMap.findMany({ where: { tenantId } })
    ]);

    const vendorAliases = new Map<string, string>();
    const { normalizeVendor } = require("../utils/validation");
    rawAliases.forEach((a: any) => {
      vendorAliases.set(normalizeVendor(a.rawName), normalizeVendor(a.normalized));
    });

    let decision = decide({ 
      extracted: ext, 
      candidates,
      vendorAliases
    });
    // 5. Final Status & Degraded Mode Classification
    const { status, reason, explanation, matchType, percentDiff } = decision;
    
    // Determine if we can proceed automatically despite AI failures
    const isRecovery = consensus.extractionState === "RECOVERY";
    const isDegraded = consensus.extractionState === "DEGRADED";
    
    // Recovery path allows slightly lower validation scores if the deterministic match is perfect
    const validationThreshold = isRecovery ? 0.35 : 0.4;
    const lowConfidence = ext.validationScore < validationThreshold;
    
    let finalStatus = status;
    let finalReason = reason;
    let finalExplanation = explanation;

    if (lowConfidence) {
      finalStatus = "REVIEW";
      finalReason = isDegraded ? "DEGRADED_LOW_CONFIDENCE" : "LOW_VALIDATION_SCORE";
      if (isDegraded) finalExplanation = "System routed to review: AI extraction was unavailable and the regex fallback confidence was too low for safe automation.";
    } else if (isDegraded && status === "VALID") {
      // If pure DEGRADED (no recovery) but valid, still route to review for pilot safety
      finalStatus = "REVIEW";
      finalReason = "AI_UNAVAILABLE_REVIEW";
      finalExplanation = "System routed to review: Although the data matches, AI extraction was unavailable. Manual confirmation is required in degraded mode.";
    } else if (isRecovery && status === "VALID") {
      // RECOVERY + VALID = Automatic approval allowed (Deterministic match was very strong)
      finalStatus = "VALID";
      finalReason = "RECOVERY_AUTO_MATCH";
      finalExplanation = `Automated Recovery: AI was unavailable, but regex provided a high-confidence exact match. ${explanation}`;
    }


    // 5. Finalize with Retry
    await withRetry(async () => {
      await prisma.$transaction([
        prisma.invoice.update({
          where: { id_tenantId: { id: invoiceId, tenantId } },
          data: {
            invoiceNumber: ext.invoiceNumber,
            amount: ext.amount,
            poNumber: ext.poNumber,
            invoiceDate: ext.invoiceDate,
            vendor: ext.vendor,
            extractionScore: ext.extractionScore,
            debugTrace: ext.debugTrace,
            status: finalStatus,
            reason: finalReason,
            decisionReason: finalExplanation,
            matchType: matchType,
            percentDiff: percentDiff,
            extractionSource: source,
            processedAt: new Date(),
            totalTokens: (geminiResult.tokenUsage?.prompt || 0) + (geminiResult.tokenUsage?.completion || 0),
            confidenceScores: {
              consensus: ext.extractionScore,
              validation: ext.validationScore,
              state: consensus.extractionState,
              fields: {
                vendor: ext.vendorConfidence,
                amount: ext.amountConfidence,
                po: ext.poNumberConfidence,
                date: ext.invoiceDateConfidence
              }
            }
          }
        }),
        prisma.auditLog.create({
          data: {
            action: "EXTRACTION_COMPLETE",
            tenantId,
            invoiceId,
            metadata: { cid, source, finalStatus, reason: finalReason }
          }
        })
      ]);
    }, 3, 1000, "Final Transaction");

    // 6. PRE-RENDER WARMUP (Harden Preview Infrastructure)
    try {
      const warmupStart = Date.now();
      
      // ENSURE CLEAN NAME FOR ARTIFACT PERSISTENCE
      // If we use a full URL, upload will fail or mangle.
      const { extractObjectName } = require("./storage");
      const cleanBaseName = extractObjectName(objectName);
      const artifactPath = `${cleanBaseName}.preview.html`;

      const previewHtml = renderSafeHtml(
        isPDF ? "PDF Transcription" : (isDocx ? "DOCX Transcription" : "Document Preview"),
        normalizedText
      );
      
      await uploadBuffer(Buffer.from(previewHtml), artifactPath, "text/html");
      
      logger.info({ 
        cid, 
        invoiceId, 
        artifactPath, 
        ms: Date.now() - warmupStart 
      }, "Pre-render artifact persisted successfully");
    } catch (warmupErr: any) {
      logger.warn({ cid, invoiceId, error: warmupErr.message }, "Pre-render warmup failed (Non-critical)");
    }

    logger.info({ cid, invoiceId, finalStatus }, "Processing complete");
  } catch (err: any) {
    logger.error({ cid, error: err.message }, "Processor failed");
    await prisma.invoice.update({
      where: { id_tenantId: { id: invoiceId, tenantId } },
      data: { status: "REVIEW", reason: "PROCESSOR_ERROR", errorMessage: err.message }
    });
  }
}
