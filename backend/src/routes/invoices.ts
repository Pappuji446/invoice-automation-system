import { Router } from "express";
import multer from "multer";
import { prisma } from "../prisma";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { authMiddleware } from "../middleware/auth";
import { initStorage, getDownloadUrl, uploadBuffer, deleteFromStorage, getObjectBuffer } from "../services/storage";
import { logger } from "../utils/logger";

const pdfParse = require("pdf-parse");
import * as mammoth from "mammoth";
import { decide } from "../utils/validation";
import { renderSafeHtml } from "../utils/renderUtils";
import { renderSla } from "../utils/renderSla";

const router = Router();

// Selective Bulk Delete Invoices
router.delete("/", authMiddleware, async (req: any, res) => {
  const { ids } = req.body;
  const tenantId = req.tenantId;
  const cid = crypto.randomUUID();

  if (!ids || !Array.isArray(ids) || ids.length === 0) {
    return res.status(400).json({ error: "No invoice IDs provided." });
  }

  try {
    logger.info({ cid, tenantId, count: ids.length }, "Starting selective bulk delete");

    // 1. Find invoices to get storage paths before deletion
    const invoices = await prisma.invoice.findMany({
      where: {
        id: { in: ids },
        tenantId
      },
      select: { id: true, fileUrl: true }
    });

    if (invoices.length === 0) {
      return res.status(404).json({ error: "No matching invoices found for this tenant." });
    }

    const foundIds = invoices.map((inv: any) => inv.id);
    const fileUrls = invoices.map((inv: any) => inv.fileUrl);

    // 2. Transactional Delete
    const [auditDelete, invDelete] = await prisma.$transaction([
      prisma.auditLog.deleteMany({
        where: {
          invoiceId: { in: foundIds },
          tenantId
        }
      }),
      prisma.invoice.deleteMany({
        where: {
          id: { in: foundIds },
          tenantId
        }
      })
    ]);

    logger.info({ cid, tenantId, deletedCount: invDelete.count }, "Invoices and audit logs deleted from DB");

    // 3. Storage Cleanup (Async/Background)
    Promise.all(fileUrls.map((url: string) => deleteFromStorage(url).catch((e: any) => logger.error({ url, error: e.message }, "Selective storage cleanup failed"))))
      .then(() => logger.info({ cid, count: fileUrls.length }, "Selective storage cleanup background process finished"));

    res.json({ success: true, deletedCount: invDelete.count });
  } catch (error: any) {
    logger.error({ cid, error: error.message }, "Selective bulk delete failed");
    res.status(500).json({ error: "Failed to delete invoices" });
  }
});

// Delete ALL Invoices (Tenant Isolated)
router.delete("/bulk", authMiddleware, async (req: any, res) => {
  const cid = crypto.randomUUID();
  try {
    const tenantId = req.tenantId;
    logger.info({ cid, tenantId }, "Starting bulk delete of invoices");
    
    // 1. Get all invoices to find their fileUrls
    const invoices = await prisma.invoice.findMany({
      where: { tenantId },
      select: { id: true, fileUrl: true }
    });

    if (invoices.length === 0) {
      return res.json({ success: true, message: "No invoices to delete." });
    }

    const fileUrls = invoices.map((inv: any) => inv.fileUrl);
    const invoiceIds = invoices.map((inv: any) => inv.id);

    // 2. Delete Audit Logs related to these invoices
    // Use a cleaner filter: delete logs where the invoice belongs to this tenant
    const logDeleteResult = await prisma.auditLog.deleteMany({
      where: { 
        invoiceId: { in: invoiceIds },
        tenantId // redundant but safe
      }
    });

    logger.info({ cid, tenantId, logCount: logDeleteResult.count }, "Deleted audit logs");

    // 3. Delete Invoices
    const invDeleteResult = await prisma.invoice.deleteMany({
      where: { tenantId }
    });

    logger.info({ cid, tenantId, invCount: invDeleteResult.count }, "Deleted invoices");

    // 4. Delete files from storage asynchronously
    Promise.all(fileUrls.map((url: string) => deleteFromStorage(url).catch((e: any) => logger.error({ url, error: e.message }, "Storage cleanup failed"))))
      .then(() => logger.info({ cid, count: fileUrls.length }, "Storage cleanup background process finished"));

    res.json({ success: true, message: `Deleted ${invDeleteResult.count} invoices and ${logDeleteResult.count} logs.` });
  } catch (error: any) {
    logger.error({ cid, error: error.message, stack: error.stack }, "Bulk delete failed critically");
    res.status(500).json({ error: `Delete failed: ${error.message}` });
  }
});

// Delete Single Invoice
router.delete("/:id", authMiddleware, async (req: any, res) => {
  try {
    const { id } = req.params;
    const tenantId = req.tenantId;

    const invoice = await prisma.invoice.findUnique({
      where: { id_tenantId: { id, tenantId } }
    });

    if (!invoice) return res.status(404).json({ error: "Invoice not found" });

    // Delete Audit Logs
    await prisma.auditLog.deleteMany({
      where: { invoiceId: id, tenantId }
    });

    // Delete Invoice
    await prisma.invoice.delete({
      where: { id }
    });

    // Delete from Storage
    await deleteFromStorage(invoice.fileUrl).catch(e => console.error(e));

    logger.info({ tenantId, invoiceId: id }, "Deleted single invoice");

    res.json({ success: true, message: "Invoice deleted" });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Use memory storage to avoid local disk writes in serverless/cloud environments
const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// Fail-safe unlink helper for Windows EBUSY issues
function safeUnlink(filePath?: string, cid?: string) {
  try {
    if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (e: any) {
    if (e.code !== 'EBUSY') logger.warn({ cid, stage: "cleanup", error: e.message }, "Cleanup error");
  }
}

// Upload Invoice (Non-blocking)
router.post("/upload", authMiddleware, upload.single("file"), async (req: any, res) => {
  const cid = crypto.randomUUID();

  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }
    
    const tenantId = req.tenantId;
    if (!tenantId) {
      return res.status(401).json({ error: "No tenantId associated with this session." });
    }

    // 1. Security Gate
    const allowedMime = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "text/plain",
      "image/jpeg",
      "image/png"
    ];
    const allowedExt = [".pdf", ".docx", ".txt", ".jpg", ".jpeg", ".png"];
    const ext = path.extname(req.file.originalname).toLowerCase();

    if (!allowedMime.includes(req.file.mimetype) || !allowedExt.includes(ext)) {
      logger.warn({ cid, stage: "security_gate", mimetype: req.file.mimetype, ext }, "Rejected invalid file type or extension");
      return res.status(400).json({ 
        error: "INVALID_FILE_TYPE", 
        message: `Allowed: PDF, DOCX, TXT, JPG, PNG. Received: ${req.file.mimetype} / ${ext}` 
      });
    }

    // 2. Hash Calculation (Fast)
    const fileHash = crypto.createHash("sha256").update(req.file.buffer).digest("hex");

    // 3. Initial Dedup Check
    const existing = await prisma.invoice.findUnique({
      where: { tenantId_fileHash: { tenantId, fileHash } },
    });

    if (existing) {
      return res.status(409).json({
        error: "Duplicate file detected",
        invoiceId: existing.id,
        message: "You have already uploaded this exact file.",
      });
    }

    // 4. Store file (Supabase) - Required in upload flow
    const objectName = await uploadBuffer(req.file.buffer, `${tenantId}/${Date.now()}-${req.file.originalname}`, req.file.mimetype);

    // 4b. PROACTIVE PERSISTENCE VERIFICATION (Harden Render Pipeline)
    try {
      await new Promise(r => setTimeout(r, 500)); // Brief propagation delay
      const verifyBuffer = await getObjectBuffer(objectName, cid);
      if (!verifyBuffer || verifyBuffer.length === 0) throw new Error("Verification buffer empty");
      logger.info({ cid, objectName }, "Proactive persistence verification successful");
    } catch (vErr: any) {
      logger.error({ cid, objectName, error: vErr.message }, "Proactive persistence verification failed");
      return res.status(500).json({ 
        error: "STORAGE_PERSISTENCE_FAILURE", 
        message: "File was accepted but could not be verified in the primary storage cluster. Please retry." 
      });
    }

    // 5. Create DB Record (PROCESSING)
    let invoice;
    try {
      invoice = await prisma.invoice.create({
        data: {
          fileUrl: objectName,
          fileHash: fileHash,
          tenantId: tenantId,
          status: "PROCESSING",
          processingStartedAt: new Date(),
        },
      });
    } catch (e: any) {
      if (e.code === 'P2002') {
         const win = await prisma.invoice.findUnique({ where: { tenantId_fileHash: { tenantId, fileHash } } });
         return res.status(409).json({ error: "Duplicate file detected (Race)", invoiceId: win?.id });
      }
      throw e;
    }

    // 6. Add to Job Queue and RETURN immediately
    const isSync = req.query.sync === "true";

    if (isSync) {
      const { processInvoice } = require("../services/processor");
      processInvoice(invoice.id, tenantId, objectName, cid).catch((err: any) => {
        logger.error({ cid, error: err.message }, "Sync bypass failed");
      });
    } else {
      const { invoiceQueue } = require("../queue");
      await invoiceQueue.add(
        "process-invoice",
        { invoiceId: invoice.id, tenantId, objectName, cid },
        { attempts: 3, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: true }
      );
    }

    // Fire and forget audit log to keep response fast
    prisma.auditLog.create({
      data: {
        action: "UPLOADED",
        invoiceId: invoice.id,
        tenantId: tenantId,
        metadata: { filename: req.file.originalname, hash: fileHash },
      },
    }).catch((e: any) => logger.warn({ cid, error: e.message }, "Audit log failed in background"));

    return res.status(201).json({
      success: true,
      invoiceId: invoice.id,
      status: "PROCESSING",
      message: "Invoice upload accepted and enqueued for processing."
    });
  } catch (error: any) {
    logger.error({ cid, stage: "api_upload", error: error.message }, "Critical upload error");
    res.status(500).json({ error: error.message });
  }
});

// QA bypass upload (Non-blocking - Disabled in production)
router.post("/qa_upload_bypass", authMiddleware, upload.single("file"), async (req: any, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({ error: "FORBIDDEN", message: "Development endpoint disabled in production." });
  }
  const tenantHeader = req.headers["x-api-key"] || req.headers["x-tenant"];
  if (!tenantHeader || typeof tenantHeader !== 'string') {
    return res.status(400).json({ error: "Missing x-api-key header for tenant id" });
  }
  req.tenantId = tenantHeader;

  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const tenantId = req.tenantId;
    const fileHash = crypto.createHash("sha256").update(req.file.buffer).digest("hex");

    // Ensure tenant exists
    await prisma.tenant.upsert({ where: { id: tenantId }, update: {}, create: { id: tenantId, name: tenantId } });

    // Dedup check
    const existing = await prisma.invoice.findUnique({ where: { tenantId_fileHash: { tenantId, fileHash } } });
    if (existing) {
      return res.status(409).json({ error: "Duplicate file detected", invoiceId: existing.id });
    }

    // Store file (Supabase)
    const objectName = await uploadBuffer(req.file.buffer, `${tenantId}/${Date.now()}-${req.file.originalname}`, req.file.mimetype);

    // Create record
    const invoice = await prisma.invoice.create({ data: { fileUrl: objectName, fileHash, tenantId, status: "PROCESSING", processingStartedAt: new Date() } });

    // Add to queue
    const { invoiceQueue } = require("../queue");
    await invoiceQueue.add("process-invoice", { invoiceId: invoice.id, tenantId, objectName, cid: crypto.randomUUID() }, { attempts: 3, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: true });

    res.status(201).json({ 
      success: true, 
      invoiceId: invoice.id,
      status: "PROCESSING",
      message: "QA upload received and enqueued."
    });
  } catch (error: any) {
    logger.error({ stage: "qa_upload", error: error.message }, "QA upload error");
    res.status(500).json({ error: error.message });
  }
});

// Create Invoice from direct storage reference (QA/Script Bypass)
router.post("/create-from-storage", authMiddleware, async (req: any, res) => {
  const { fileUrl, fileName } = req.body;
  const tenantId = req.tenantId;
  const cid = crypto.randomUUID();

  try {
    // Generate a simple hash for dedup
    const fileHash = crypto.createHash("sha256").update(fileUrl + Date.now()).digest("hex");

    const invoice = await prisma.invoice.create({
      data: {
        fileUrl: fileUrl,
        fileHash: fileHash,
        tenantId: tenantId,
        status: "PROCESSING",
        processingStartedAt: new Date(),
      },
    });

    const { invoiceQueue } = require("../queue");
    await invoiceQueue.add("process-invoice", {
      invoiceId: invoice.id,
      tenantId: tenantId,
      objectName: fileUrl,
      cid: cid
    });

    res.status(201).json({
      ...invoice,
      previewUrl: `/api/invoices/${invoice.id}/render?type=invoice`,
      downloadUrl: `/api/invoices/${invoice.id}/download?type=invoice`
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// List Invoices (Tenant Isolated via Auth Middleware)
router.get("/", authMiddleware, async (req: any, res) => {
  try {
    const invoices = await prisma.invoice.findMany({
      where: { tenantId: req.tenantId },
      orderBy: { createdAt: "desc" },
    });

    // Convert fileUrl to proxy URL for frontend consumption
    const enhancedInvoices = invoices.map((inv: any) => ({
      ...inv,
      fileUrl: `/api/invoices/${inv.id}/render?type=invoice`
    }));

    res.json(enhancedInvoices);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Get Invoice Detail (with Audit Logs)
router.get("/:id", authMiddleware, async (req: any, res) => {
  try {
    const invoice = await prisma.invoice.findUnique({
      where: { 
        id_tenantId: { id: req.params.id, tenantId: req.tenantId } 
      },
      include: { auditLogs: true },
    });

    if (!invoice) {
      return res.status(404).json({ error: "Invoice not found" });
    }

    // Capture review start time for productivity metrics if not already set
    if (!invoice.reviewStartedAt) {
      await prisma.invoice.update({
        where: { id: invoice.id },
        data: { reviewStartedAt: new Date() }
      });
    }

    // Generate download URL for the primary file
    const downloadUrl = await getDownloadUrl(invoice.fileUrl);
    
    // Smart Frontend fileUrl resolution:
    // MinIO blocks iframes natively via X-Frame-Options for ALL files.
    // To ensure <iframe src={fileUrl} /> works perfectly without connection refusals,
    // we route ALL files (PDFs and DOCX) through our secure backend rendering proxy.
    const resolvedFileUrl = `/api/invoices/${invoice.id}/render?type=invoice`;
    logger.debug({ invoiceId: invoice.id, previewUrl: resolvedFileUrl }, "Generated previewUrl");

    let poPreviewUrl = null;
    let poDownloadUrl = null;
    let grPreviewUrl = null;
    let grDownloadUrl = null;
    let matchedPO = null;

    if (invoice.poNumber) {
      // Use smarter matching to find the PO, similar to the decision engine
      const allPos = await prisma.purchaseOrder.findMany({
        where: { tenantId: req.tenantId }
      });
      
      const normalize = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const target = normalize(invoice.poNumber);
      
      const po = allPos.find((p: any) => normalize(p.poNumber) === target);

      if (po) {
          matchedPO = po;
          if (po.fileUrl) {
            poPreviewUrl = `/api/invoices/${invoice.id}/render?type=po`;
            poDownloadUrl = await getDownloadUrl(po.fileUrl);
            
            const gr = await prisma.goodsReceipt.findFirst({
              where: { poNumber: invoice.poNumber, tenantId: req.tenantId }
            });
            
            if (gr?.fileUrl) {
              grPreviewUrl = `/api/invoices/${invoice.id}/render?type=gr`;
              grDownloadUrl = await getDownloadUrl(gr.fileUrl);
            }
          }
      }
    }

    res.json({
      ...invoice,
      matchedPO,
      fileUrl: resolvedFileUrl,
      previewUrl: resolvedFileUrl, // Proxy URL for safe iframe embedding
      downloadUrl: `/api/invoices/${invoice.id}/download?type=invoice`,
      poPreviewUrl,
      poDownloadUrl: poPreviewUrl ? `/api/invoices/${invoice.id}/download?type=po` : null,
      grPreviewUrl,
      grDownloadUrl: grPreviewUrl ? `/api/invoices/${invoice.id}/download?type=gr` : null
    });
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Render Document as HTML (for DOCX) or Redirect to Presigned (for PDF)
/**
 * Safe HTML Wrapper for Iframe Preview
 * Prevents browser downloads for text/logs/errors
 */
// 1. PREVIEW ENDPOINT (Safe Iframe Rendering)
router.get("/:id/render", authMiddleware, async (req: any, res) => {
  const { type } = req.query; // 'invoice' or 'po'
  const cid = crypto.randomUUID();
  const requestStartTime = Date.now();
  
  try {
    // Stage 1: DB Lookup
    const dbStartTime = Date.now();
    const invoice = await prisma.invoice.findUnique({
      where: { id_tenantId: { id: req.params.id, tenantId: req.tenantId } }
    });
    const dbLatency = Date.now() - dbStartTime;

    if (!invoice) {
      return res.status(404).send(renderSafeHtml("Error", "Invoice Record Not Found", "The requested invoice ID does not exist in the database.", true));
    }

    let objectName = invoice.fileUrl;
    if (type === 'po' && invoice.poNumber) {
      const po = await prisma.purchaseOrder.findUnique({
        where: { tenantId_poNumber: { poNumber: invoice.poNumber, tenantId: invoice.tenantId } }
      });
      if (po?.fileUrl) objectName = po.fileUrl;
      else return res.status(404).send(renderSafeHtml("PO Missing", "Registry Reference Document Not Found", `PO ${invoice.poNumber} exists, but no document is associated with it.`, true));
    }

    // Stage 2: Guard against mock/synthetic data with no real file
    if (!objectName || objectName.startsWith("mock/") || objectName.startsWith("synthetic/")) {
      const totalLatency = Date.now() - requestStartTime;
      renderSla.record(totalLatency, 'REMOTE', false);
      return res.send(renderSafeHtml(
        "Document Preview",
        `This invoice was created via automated ingestion and does not have a source document attached.\n\nFile Reference: ${objectName || 'none'}\nInvoice ID: ${invoice.id}\n\nTo preview documents, upload a real file (PDF, DOCX, PNG, JPG) through the dashboard.`,
      ));
    }

    // Stage 3: Durable Artifact Check (Cached Preview Architecture)
    const storageStartTime = Date.now();
    const { withRetry } = require("../utils/retry");
    
    let buffer: Buffer;
    let isCachedArtifact = false;
    let artifactPath = `${objectName}.preview.html`;

    try {
      // 3.1: Try to fetch pre-rendered artifact first (L1/L2 Warp Speed)
      buffer = await withRetry(
        () => getObjectBuffer(artifactPath, cid),
        2, // 2 retries
        500,
        "ArtifactFetch"
      );
      isCachedArtifact = true;
      res.setHeader("X-Cache", "HIT-ARTIFACT");
      logger.info({ cid, invoiceId: invoice.id, artifactPath }, "Durable Preview: Serving cached artifact");
    } catch (e) {
      // 3.2: Fallback to original document with robust retries
      try {
        buffer = await withRetry(
          () => getObjectBuffer(objectName, cid),
          3, // 3 retries for original source
          1000,
          "OriginalFetch"
        );
        isCachedArtifact = false;
        res.setHeader("X-Cache", "MISS");
        logger.info({ cid, invoiceId: invoice.id, objectName }, "Durable Preview: Fallback to original source successful");
      } catch (finalErr: any) {
        // 3.3: Storage Verification Failure
        const totalLatency = Date.now() - requestStartTime;
        renderSla.record(totalLatency, 'REMOTE', true);
        return res.status(502).send(renderSafeHtml(
          "Storage Verification Failed",
          "Durable Persistence Error",
          `The document exists in the registry but the storage node is unresponsive after multiple attempts (Latency: ${totalLatency}ms). This may be a transient infrastructure sync issue.`,
          true
        ));
      }
    }
    
    const storageLatency = Date.now() - storageStartTime;
    const ext = path.extname(objectName).toLowerCase();
    const totalLatency = Date.now() - requestStartTime;

    // SLA Telemetry Headers
    res.setHeader("X-DB-Latency", `${dbLatency}ms`);
    res.setHeader("X-Storage-Latency", `${storageLatency}ms`);
    res.setHeader("X-Total-Latency", `${totalLatency}ms`);
    res.setHeader("X-Render-Artifact", isCachedArtifact ? "PRE_WARMED" : "DYNAMIC");

    // If we served a cached artifact, it's already HTML
    if (isCachedArtifact) {
      renderSla.record(totalLatency, 'L2');
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.removeHeader("Content-Disposition");
      return res.send(buffer);
    }

    renderSla.record(totalLatency, 'REMOTE');

    logger.info({ 
      cid, 
      invoiceId: invoice.id, 
      objectName, 
      dbLatency, 
      storageLatency, 
      totalLatency, 
      type: ext.toUpperCase() 
    }, "Document render lifecycle complete");

// BRANCH: PDF
if (ext === '.pdf') {
  res.removeHeader("Content-Disposition");

  res.setHeader("Content-Disposition", "inline");
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");

  return res.end(buffer);
}

    // BRANCH: Images
    const imageMime = ext === '.png' ? 'image/png' : (ext === '.jpg' || ext === '.jpeg') ? 'image/jpeg' : null;
    if (imageMime) {
      res.setHeader("Content-Type", imageMime);
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.removeHeader("Content-Disposition");
      return res.send(buffer);
    }

    // BRANCH: Text/Fallback
    const textContent = buffer.toString('utf-8');
    const html = renderSafeHtml(
      ext === '.txt' ? "Document Transcription" : "Raw Data Source",
      textContent
    );
    
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.removeHeader("Content-Disposition");
    res.setHeader("X-Content-Type-Options", "nosniff");
    return res.send(html);

  } catch (error: any) {
    const totalLatency = Date.now() - requestStartTime;
    renderSla.record(totalLatency, 'REMOTE', true);
    logger.error({ cid, error: error.message, totalLatency }, "Rendering pipeline exception");
    
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.status(500).send(renderSafeHtml(
      "Infrastructure Warning", 
      "Transient Connectivity Failure", 
      `The preview infrastructure is currently under heavy load or experiencing a transient connection reset (Latency: ${totalLatency}ms). Please use the 'Retry Preview' button above.`, 
      true
    ));
  }
});

// REMOVE THE OLD DUPLICATE DEFINITION IF IT EXISTS OR ENSURE THIS IS THE ONLY ONE
// (I will check for duplicates later)

// Proxy Download endpoint
router.get("/:id/download", authMiddleware, async (req: any, res) => {
  const { type } = req.query;
  const cid = crypto.randomUUID();
  try {
    const invoice = await prisma.invoice.findUnique({
      where: { id_tenantId: { id: req.params.id, tenantId: req.tenantId } }
    });

    if (!invoice) return res.status(404).send("Invoice not found");

    let objectName = invoice.fileUrl;
    if (type === 'po' && invoice.poNumber) {
      const po = await prisma.purchaseOrder.findUnique({
        where: { tenantId_poNumber: { poNumber: invoice.poNumber, tenantId: req.tenantId } }
      });
      if (po?.fileUrl) objectName = po.fileUrl;
    } else if (type === 'gr' && invoice.poNumber) {
      const gr = await prisma.goodsReceipt.findFirst({
        where: { poNumber: invoice.poNumber, tenantId: req.tenantId }
      });
      if (gr?.fileUrl) objectName = gr.fileUrl;
    }

    const { getObjectBuffer } = require("../services/storage");
    const buffer = await getObjectBuffer(objectName);
    const filename = path.basename(objectName).split('-').slice(1).join('-') || 'document';
    
    res.setHeader("Content-Type", "application/octet-stream");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(buffer);
  } catch (error: any) {
    logger.error({ cid, error: error.message }, "Download error");
    res.status(500).send("Error downloading file");
  }
});

// Update Status (Approve/Reject)
router.patch("/:id/status", authMiddleware, async (req: any, res) => {
  const { status, reason } = req.body;
  try {
    const invoice = await prisma.invoice.update({
      where: { 
        id_tenantId: { id: req.params.id, tenantId: req.tenantId } 
      },
      data: { status, reason },
    });

    await prisma.auditLog.create({
      data: {
        action: status,
        invoiceId: invoice.id,
        tenantId: req.tenantId,
        metadata: { reason },
      },
    });

    res.json(invoice);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Approve Invoice (Manual Finalization)
router.patch("/:id/approve", authMiddleware, async (req: any, res) => {
  const { overrides } = req.body;
  const cid = crypto.randomUUID();

  try {
    const existing = await prisma.invoice.findUnique({
      where: { id_tenantId: { id: req.params.id, tenantId: req.tenantId } }
    });

    if (!existing) return res.status(404).json({ error: "Invoice not found" });

    const before = {
      invoiceNumber: existing.invoiceNumber,
      vendor: existing.vendor,
      amount: existing.amount,
      poNumber: existing.poNumber,
      invoiceDate: existing.invoiceDate
    };

    const after = {
      invoiceNumber: overrides?.invoiceNumber !== undefined ? overrides.invoiceNumber : existing.invoiceNumber,
      vendor: overrides?.vendor !== undefined ? overrides.vendor : existing.vendor,
      amount: overrides?.amount !== undefined ? overrides.amount : existing.amount,
      poNumber: overrides?.poNumber !== undefined ? overrides.poNumber : existing.poNumber,
      invoiceDate: overrides?.invoiceDate !== undefined ? overrides.invoiceDate : existing.invoiceDate
    };

    // Re-run validation logic with the full candidates list
    const candidates = await prisma.purchaseOrder.findMany({ where: { tenantId: req.tenantId } });

    const decision = decide({
      extracted: after,
      candidates
    });
    
    // For "Approve" endpoint, if it's VALID or REVIEW (human-checked), we force it to VALID
    const finalStatus = (decision.status === "VALID" || decision.status === "REVIEW") ? "VALID" : "REVIEW";
    const finalReason = finalStatus === "VALID" ? null : decision.reason;

    const [updated] = await prisma.$transaction([
      prisma.invoice.update({
        where: { id: req.params.id },
        data: {
          ...after,
          status: finalStatus,
          reason: finalReason,
          needsReview: finalStatus !== "VALID",
          extractionScore: 1.0, 
          processedAt: new Date(),
          reviewCompletedAt: new Date()
        }
      }),
      prisma.auditLog.create({
        data: {
          action: "USER_APPROVED",
          invoiceId: req.params.id,
          tenantId: req.tenantId,
          metadata: { before, after, decision, cid }
        }
      })
    ]);

    // Intelligence v3: Vendor Learning (Point 5B)
    const { canon } = require("../utils/validation");
    const rawKey = canon(before.vendor); // Learn from what we originally had
    if (rawKey && after.vendor && rawKey !== canon(after.vendor)) {
      const mapCount = await prisma.vendorMap.count({ where: { tenantId: req.tenantId } });
      if (mapCount < 1000) {
        await prisma.vendorMap.upsert({
          where: { tenantId_rawName: { tenantId: req.tenantId, rawName: rawKey } },
          update: { normalized: after.vendor },
          create: { tenantId: req.tenantId, rawName: rawKey, normalized: after.vendor }
        });
        logger.info({ cid, raw: before.vendor, normalized: after.vendor }, "Learned new vendor mapping during approval");
      } else {
        logger.warn({ cid, tenantId: req.tenantId }, "VendorMap capacity reached (1000), skipping manual learning");
      }
    }

    logger.info({ cid, invoiceId: req.params.id, status: finalStatus }, "Invoice manually approved");
    res.json(updated);
  } catch (error: any) {
    logger.error({ cid, stage: "api_invoice_approve", error: error.message }, "Error approving invoice");
    res.status(500).json({ error: error.message });
  }
});

// Update Invoice Data (Manual Correction - without final approval)
router.patch("/:id", authMiddleware, async (req: any, res) => {
  const { invoiceNumber, vendor, amount, poNumber, invoiceDate } = req.body;
  try {
    const existing = await prisma.invoice.findUnique({
      where: { 
        id_tenantId: { id: req.params.id, tenantId: req.tenantId } 
      },
    });

    if (!existing) return res.status(404).json({ error: "Invoice not found" });

    const before = {
      invoiceNumber: existing.invoiceNumber,
      vendor: existing.vendor,
      amount: existing.amount,
      poNumber: existing.poNumber,
      invoiceDate: existing.invoiceDate
    };

    const after = {
      invoiceNumber: invoiceNumber !== undefined ? invoiceNumber : existing.invoiceNumber,
      vendor: vendor !== undefined ? vendor : existing.vendor,
      amount: amount !== undefined ? amount : existing.amount,
      poNumber: poNumber !== undefined ? poNumber : existing.poNumber,
      invoiceDate: invoiceDate !== undefined ? invoiceDate : existing.invoiceDate
    };

    const candidates = await prisma.purchaseOrder.findMany({ where: { tenantId: req.tenantId } });

    const decision = decide({
      extracted: after,
      candidates
    });

    const updated = await prisma.$transaction([
      prisma.invoice.update({
        where: { id: req.params.id },
        data: {
          ...after,
          status: decision.status,
          reason: decision.reason,
          extractionScore: decision.status === "VALID" ? 1.0 : 0.5,
          needsReview: decision.status !== "VALID",
          reviewCompletedAt: decision.status === "VALID" ? new Date() : undefined
        }
      }),
      prisma.auditLog.create({
        data: {
          action: "USER_CORRECTED",
          invoiceId: req.params.id,
          tenantId: req.tenantId,
          metadata: { before, after, decision }
        }
      })
    ]);

    // Intelligence v3: Vendor Learning (Alias Awareness)
    const { normalizeVendor } = require("../utils/validation");
    const rawKey = normalizeVendor(before.vendor);
    if (rawKey && after.vendor && rawKey !== normalizeVendor(after.vendor)) {
      const mapCount = await prisma.vendorMap.count({ where: { tenantId: req.tenantId } });
      if (mapCount < 1000) {
        await prisma.vendorMap.upsert({
          where: { tenantId_rawName: { tenantId: req.tenantId, rawName: rawKey } },
          update: { normalized: after.vendor },
          create: { tenantId: req.tenantId, rawName: rawKey, normalized: after.vendor }
        });
      }
    }

    res.json(updated[0]);
  } catch (error: any) {
    res.status(500).json({ error: error.message });
  }
});

// Load Demo Dataset for presentation
router.post("/load-demo", authMiddleware, async (req: any, res) => {
  const tenantId = req.tenantId;
  const cid = crypto.randomUUID();
  try {
    logger.info({ cid, tenantId, stage: "demo_load" }, "Loading demo dataset for tenant");

    // 1. Seed Sample POs
    const samplePOs = [
      { poNumber: "QACLEAN1", amount: 1001, vendor: "TECHNO CORP" },
      { poNumber: "QACLEAN2", amount: 1002, vendor: "GLOBAL LOGISTICS" },
      { poNumber: "QACLEAN3", amount: 1003, vendor: "OFFICE DEPOT" },
      { poNumber: "QACLEAN4", amount: 1004, vendor: "CLOUD SERVICES" },
    ];

    for (const po of samplePOs) {
      await prisma.purchaseOrder.upsert({
        where: { tenantId_poNumber: { tenantId, poNumber: po.poNumber } },
        update: po,
        create: { ...po, tenantId }
      });
    }

    // 2. Create Sample Invoices
    const sampleInvoices = [
      { name: "ACME_LOGISTICS_INV_992.pdf" },
      { name: "TECHNO_CORP_SUBSCRIPTION.pdf" },
      { name: "GLOBAL_LOG_SHIPPING_REF_44.pdf" },
      { name: "OFFICE_DEPOT_STATIONARY.pdf" },
    ];

    const { PDFDocument, StandardFonts } = require("pdf-lib");

    for (const inv of sampleInvoices) {
      const vendorName = inv.name
        .replace(/_INV_.*|\.pdf|_SUBSCRIPTION|_SHIPPING_REF_.*|_STATIONARY/g, "")
        .replace(/_/g, " ");

      const pdfDoc = await PDFDocument.create();
      const page = pdfDoc.addPage([600, 800]);
      const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
      page.drawText(vendorName, { x: 50, y: 750, size: 20, font });
      page.drawText(`Invoice #: ${Math.floor(Math.random() * 1000)}`, { x: 50, y: 700, size: 12, font });
      page.drawText(`Total Due: $${1000 + Math.floor(Math.random() * 500)}.00`, { x: 50, y: 650, size: 12, font });
      page.drawText(`Date: ${new Date().toISOString().split('T')[0]}`, { x: 50, y: 600, size: 12, font });
      const pdfBytes = await pdfDoc.save();
      const dummyPdf = Buffer.from(pdfBytes);

      const objectName = `demo-seed-${cid}/${inv.name}`;
      
      // CRITICAL: Actually place the object in storage so preview works
      await uploadBuffer(dummyPdf, objectName, "application/pdf");

      const invoice = await prisma.invoice.create({
        data: {
          fileUrl: objectName,
          fileHash: crypto.randomBytes(16).toString("hex"),
          tenantId,
          status: "PENDING"
        }
      });

      // Add to queue or process immediately
      const isMock = process.env.USE_MOCK_REDIS === "true";

      if (isMock) {
        // AWAIT extraction for Demo Fidelity
        const { processInvoice } = require("../services/processor");
        await processInvoice(invoice.id, tenantId, objectName, crypto.randomUUID());
      } else {
        const { invoiceQueue } = require("../queue");
        await invoiceQueue.add("process-invoice", {
          invoiceId: invoice.id,
          tenantId,
          objectName,
          cid: crypto.randomUUID()
        });
      }
    }

    res.json({ success: true, message: "Demo dataset loaded and enqueued" });
  } catch (error: any) {
    logger.error({ cid, error: error.message }, "Failed to load demo dataset");
    res.status(500).json({ error: error.message });
  }
});

// Test route to manually push a job into the queue (Disabled in production)
router.get("/test-queue", async (req, res) => {
  if (process.env.NODE_ENV === "production") {
    return res.status(403).json({ error: "FORBIDDEN", message: "Development endpoint disabled in production." });
  }
  try {
    const invoiceId = (req.query.invoiceId as string) || "test-id-123";
    const { invoiceQueue } = require("../queue");
    const job = await invoiceQueue.add("test-invoice", {
      invoiceId: invoiceId,
      msg: "Manual test trigger"
    });
    res.json({ success: true, jobId: job.id, message: `Test job for ${invoiceId} added to queue` });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
