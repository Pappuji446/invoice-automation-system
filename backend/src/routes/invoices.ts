import { Router } from "express";
import multer from "multer";
import { prisma } from "../prisma";
import { invoiceQueue } from "../queue";
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { authMiddleware } from "../middleware/auth";
import { uploadToStorage, initStorage, getDownloadUrl, uploadBuffer } from "../services/storage";
import { logger } from "../utils/logger";

const pdfParse = require("pdf-parse");
import * as mammoth from "mammoth";
import { decide } from "../utils/validation";

const router = Router();

// Use memory storage to avoid local disk writes in serverless/cloud environments
const upload = multer({ 
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 } // 10MB limit
});

// Helper: Extract text from PDF or DOCX
async function extractText(buffer: Buffer, mimetype: string): Promise<string> {
  if (mimetype === "application/pdf") {
    const data = await pdfParse(buffer);
    return data.text;
  } else if (
    mimetype ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const result = await mammoth.extractRawText({ buffer: buffer });
    return result.value;
  }
  return "";
}

// Helper: Classify if the text belongs to an invoice
function isInvoice(text: string): boolean {
  return /invoice|bill to|total/i.test(text);
}

// Fail-safe unlink helper for Windows EBUSY issues
function safeUnlink(filePath?: string, cid?: string) {
  try {
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  } catch (e: any) {
    if (e.code !== 'EBUSY') logger.warn({ cid, stage: "cleanup", error: e.message }, "Cleanup error");
  }
}

// Upload Invoice with Pre-Classification and Cloud Storage
router.post("/upload", authMiddleware, upload.single("file"), async (req: any, res) => {
  const cid = crypto.randomUUID();

  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }
    
    const tenantId = req.tenantId;
    if (!tenantId) {
      safeUnlink(req.file.path, cid);
      return res.status(401).json({ error: "No tenantId associated with this session." });
    }

    // 1. Strict Security Gate: MIME, Extension, and Binary Signature
    const allowedMime = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ];
    const allowedExt = [".pdf", ".docx"];
    const ext = path.extname(req.file.originalname).toLowerCase();

    if (!allowedMime.includes(req.file.mimetype) || !allowedExt.includes(ext)) {
      safeUnlink(req.file.path, cid);
      logger.warn({ cid, stage: "security_gate", mimetype: req.file.mimetype, ext }, "Rejected invalid file type or extension");
      return res.status(400).json({ error: "INVALID_FILE_TYPE", message: "Only PDF and DOCX files are allowed." });
    }

    // Binary Signature Check (PDF Header)
    if (ext === ".pdf") {
      const buffer = req.file.buffer;
      const header = buffer.slice(0, 4).toString();
      if (header !== "%PDF") {
        safeUnlink(req.file.path, cid);
        logger.error({ cid, stage: "security_gate", header }, "Rejected fake PDF (invalid magic bytes)");
        return res.status(400).json({ error: "INVALID_BINARY_HEADER", message: "The file content does not match its PDF extension." });
      }
    }

    // 2. Pre-Classification (with Debug Bypass)
    let text = "MOCK INVOICE TOTAL";
    const bypass = req.headers["x-bypass-classification"] === "true";
    
    if (!bypass) {
        try {
          text = await extractText(req.file.buffer, req.file.mimetype);
          if (text && !isInvoice(text)) {
            safeUnlink(req.file.path, cid);
            logger.info({ cid, stage: "api_upload_classification", status: "REJECTED" }, "File classified as not an invoice");
            return res.status(400).json({ success: false, error: "The system did not recognize this file as an invoice. Please ensure it contains 'invoice' or 'total' headers." });
          }
        } catch (extError: any) {
          // If extraction fails, we proceed anyway so the AI layer can try to recover it
          logger.warn({ cid, stage: "api_upload_extraction", error: extError.message }, "Pre-classification text extraction error, proceeding to backend worker");
          text = "EXTRACTION_FAILED_PENDING_OCR";
        }
    }
    logger.info({ cid, stage: "api_upload_classification", status: "ACCEPTED" }, "Invoice detected");

    // 2. Calculate File Hash for Deduplication (In-Memory)
    const fileHash = await new Promise<string>((resolve) => {
      const hash = crypto.createHash("sha256");
      hash.update(req.file.buffer);
      resolve(hash.digest("hex"));
    });

    // 3. Check for Identity (Tenant + Hash) - Initial Check
    const existing = await prisma.invoice.findUnique({
      where: {
        tenantId_fileHash: { tenantId, fileHash },
      },
    });

    if (existing) {
      safeUnlink(req.file.path, cid);
      logger.info({ cid, stage: "api_upload_dedup", status: "DUPLICATE_FILE", hash: fileHash }, "Duplicate file detected");
      return res.status(409).json({
        error: "Duplicate file detected",
        invoiceId: existing.id,
        message: "You have already uploaded this exact file.",
      });
    }

    // 4. Upload to Cloud Storage
    const objectName = await uploadBuffer(req.file.buffer, `${tenantId}/${Date.now()}-${req.file.originalname}`, req.file.mimetype);

    // 5. Create DB Record (PENDING) with Atomic Guard
    let invoice;
    try {
      invoice = await prisma.invoice.create({
        data: {
          fileUrl: objectName,
          fileHash: fileHash,
          tenantId: tenantId,
          status: "PENDING",
        },
      });
    } catch (e: any) {
      if (e.code === 'P2002') {
         // Race condition: another request just created this record between our check and now
         const win = await prisma.invoice.findUnique({
           where: { tenantId_fileHash: { tenantId, fileHash } }
         });
         safeUnlink(req.file.path, cid);
         logger.info({ cid, stage: "api_upload_dedup_race", status: "RACE_DUPLICATE_FILE", hash: fileHash }, "Race duplicate file detected");
         return res.status(409).json({
            error: "Duplicate file detected (Race)",
            invoiceId: win?.id,
            message: "Another process just finalized this upload."
         });
      }
      throw e;
    }

    await prisma.auditLog.create({
      data: {
        action: "UPLOADED_TO_CLOUD",
        invoiceId: invoice.id,
        tenantId: tenantId,
        metadata: { filename: req.file.originalname, hash: fileHash, classified: true },
      },
    });

    // 6. Add to Job Queue
    logger.info({ cid, stage: "api_upload", action: "queue_job", invoiceId: invoice.id, tenantId }, "Invoice enqueued for processing");

    await invoiceQueue.add(
      "process-invoice",
      {
        invoiceId: invoice.id,
        tenantId: tenantId,
        objectName: objectName,
        cid: cid // Trace linkage
      },
      {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: true,
      }
    );

    // Clean up local temp file
    safeUnlink(req.file.path, cid);

    res.status(201).json({
      ...invoice,
      success: true,
      message: "Upload received and classified",
      previewUrl: `/api/invoices/${invoice.id}/render?type=invoice`,
      downloadUrl: `/api/invoices/${invoice.id}/download?type=invoice`
    });
  } catch (error: any) {
    if (req.file) safeUnlink(req.file.path, cid);
    logger.error({ cid, stage: "api_upload", error: error.message }, "Critical upload error");
    
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(413).json({ error: "FILE_TOO_LARGE", message: "File size exceeds 10MB limit." });
    }
    
    res.status(500).json({ error: error.message });
  }
});

// QA bypass upload: accepts header `x-api-key` as tenantId and bypasses auth
router.post("/qa_upload_bypass", upload.single("file"), async (req: any, res) => {
  // Accept tenantId via header for QA harnesses
  const tenantHeader = req.headers["x-api-key"] || req.headers["x-tenant"];
  if (!tenantHeader || typeof tenantHeader !== 'string') {
    return res.status(400).json({ error: "Missing x-api-key header for tenant id" });
  }
  // Attach tenant to request so the same logic can be reused
  req.tenantId = tenantHeader;

  // Use the same upload flow but without requiring the auth middleware
  try {
    if (!req.file) {
      return res.status(400).json({ error: "No file uploaded" });
    }

    const tenantId = req.tenantId;

    // 1. Strict Security Gate: MIME, Extension, and Binary Signature
    const allowedMime = [
      "application/pdf",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ];
    const allowedExt = [".pdf", ".docx"];
    const ext = path.extname(req.file.originalname).toLowerCase();

    if (!allowedMime.includes(req.file.mimetype) || !allowedExt.includes(ext)) {
      safeUnlink(req.file.path);
      logger.warn({ stage: "qa_security_gate", mimetype: req.file.mimetype, ext }, "Rejected invalid file type or extension (QA)");
      return res.status(400).json({ error: "INVALID_FILE_TYPE", message: "Only PDF and DOCX files are allowed." });
    }

    if (ext === ".pdf") {
      const buffer = req.file.buffer;
      const header = buffer.slice(0, 4).toString();
      if (header !== "%PDF") {
        safeUnlink(req.file.path);
        logger.error({ stage: "qa_security_gate", header }, "Rejected fake PDF (invalid magic bytes) (QA)");
        return res.status(400).json({ error: "INVALID_BINARY_HEADER", message: "The file content does not match its PDF extension." });
      }
    }

    // Upload to Cloud Storage
    const objectName = await uploadBuffer(req.file.buffer, `${tenantId}/${Date.now()}-${req.file.originalname}`, req.file.mimetype);

    // Calculate File Hash
    const fileHash = await new Promise<string>((resolve) => {
      const hash = crypto.createHash("sha256");
      hash.update(req.file.buffer);
      resolve(hash.digest("hex"));
    });

    // Ensure tenant exists (QA helper): create if missing to avoid FK errors
    let tenantRow = await prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenantRow) {
      tenantRow = await prisma.tenant.create({ data: { id: tenantId, name: tenantId } });
    }

    // Dedupe and create record
    const existing = await prisma.invoice.findUnique({ where: { tenantId_fileHash: { tenantId, fileHash } } });
    if (existing) {
      safeUnlink(req.file.path);
      return res.status(409).json({ error: "Duplicate file detected", invoiceId: existing.id });
    }

    const invoice = await prisma.invoice.create({ data: { fileUrl: objectName, fileHash, tenantId, status: "PENDING" } });

    await prisma.auditLog.create({ data: { action: "UPLOADED_TO_CLOUD", invoiceId: invoice.id, tenantId, metadata: { filename: req.file.originalname, hash: fileHash, qa: true } } });

    await invoiceQueue.add("process-invoice", { invoiceId: invoice.id, tenantId, objectName, cid: crypto.randomUUID() }, { attempts: 3, backoff: { type: "exponential", delay: 2000 }, removeOnComplete: true });

    safeUnlink(req.file.path);

    res.status(201).json({ 
      ...invoice, 
      success: true, 
      message: "QA upload received",
      previewUrl: `/api/invoices/${invoice.id}/render?type=invoice`,
      downloadUrl: `/api/invoices/${invoice.id}/download?type=invoice`
    });
  } catch (error: any) {
    if (req.file) safeUnlink(req.file.path);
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
        status: "PENDING",
      },
    });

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
    const enhancedInvoices = invoices.map((inv) => ({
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

    // Generate download URL for the primary file
    const downloadUrl = await getDownloadUrl(invoice.fileUrl);
    
    // Smart Frontend fileUrl resolution:
    // MinIO blocks iframes natively via X-Frame-Options for ALL files.
    // To ensure <iframe src={fileUrl} /> works perfectly without connection refusals,
    // we route ALL files (PDFs and DOCX) through our secure backend rendering proxy.
    const resolvedFileUrl = `/api/invoices/${invoice.id}/render?type=invoice`;
    
    console.log(`[DEBUG] Generated previewUrl for invoice ${invoice.id}:`, resolvedFileUrl);

    let poPreviewUrl = null;
    let poDownloadUrl = null;
    let grPreviewUrl = null;
    let grDownloadUrl = null;
    let matchedPO = null;

    if (invoice.poNumber) {
      const po = await prisma.purchaseOrder.findUnique({
        where: { 
          tenantId_poNumber: { 
            poNumber: invoice.poNumber, 
            tenantId: req.tenantId 
          } 
        }
      });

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
router.get("/:id/render", authMiddleware, async (req: any, res) => {
  const { type } = req.query; // 'invoice' or 'po'
  const cid = crypto.randomUUID();
  try {
    const invoice = await prisma.invoice.findUnique({
      where: { id_tenantId: { id: req.params.id, tenantId: req.tenantId } }
    });

    if (!invoice) {
      logger.warn({ cid, id: req.params.id }, "Render requested for non-existent invoice");
      return res.status(404).send("Invoice not found in database");
    }

    let objectName = invoice.fileUrl;
    if (type === 'po' && invoice.poNumber) {
      const po = await prisma.purchaseOrder.findUnique({
        where: { tenantId_poNumber: { poNumber: invoice.poNumber, tenantId: req.tenantId } }
      });
      if (po?.fileUrl) objectName = po.fileUrl;
      else {
        logger.info({ cid, invoiceId: invoice.id, po: invoice.poNumber }, "PO document not found for rendering");
        return res.status(404).send("Purchase Order document file not found in storage");
      }
    }

    const { getObjectBuffer } = require("../services/storage");
    const buffer = await getObjectBuffer(objectName);
    const ext = path.extname(objectName).toLowerCase();
    
    // Determine true type using Magic Bytes
    let isPDF = ext === '.pdf';
    let isDOCX = ext === '.docx';
    
    if (buffer.length > 4) {
      const header = buffer.slice(0, 4).toString('ascii');
      if (header === '%PDF') isPDF = true;
      if (header === 'PK\x03\x04') isDOCX = true; // ZIP/DOCX magic bytes
    }

    logger.info({ cid, objectName, isPDF, isDOCX }, "Rendering document preview");
    
    if (isDOCX) {
      const result = await mammoth.convertToHtml({ buffer });
      
      const html = `
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8">
            <title>Document Preview</title>
            <style>
              body { 
                font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; 
                padding: 40px; 
                background: #e5e7eb; 
                color: #111827; 
                margin: 0; 
                display: flex;
                justify-content: center;
              }
              .page { 
                width: 100%;
                max-width: 800px; 
                background: white; 
                padding: 80px; 
                border-radius: 2px; 
                box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -2px rgba(0, 0, 0, 0.05);
                min-height: 1056px; /* A4 Ratio */
                position: relative;
              }
              .watermark {
                position: absolute;
                top: 20px;
                right: 20px;
                font-size: 10px;
                color: #9ca3af;
                text-transform: uppercase;
                letter-spacing: 0.1em;
              }
              table { width: 100%; border-collapse: collapse; margin: 20px 0; }
              th, td { border: 1px solid #e5e7eb; padding: 12px; text-align: left; }
              th { background: #f9fafb; font-weight: 600; color: #374151; }
              h1, h2, h3 { color: #111827; margin-top: 0; border-bottom: 2px solid #f3f4f6; padding-bottom: 10px; }
              p { line-height: 1.6; color: #374151; }
            </style>
          </head>
          <body>
            <div class="page">
              <div class="watermark">Original Document Proxy View</div>
              ${result.value}
            </div>
          </body>
        </html>
      `;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("X-Content-Type-Options", "nosniff");
      res.setHeader("X-Frame-Options", "SAMEORIGIN");
      res.setHeader("Cache-Control", "no-store, max-age=0");
      return res.send(html);
    } else if (isPDF) {
      res.setHeader("Content-Type", "application/pdf");
      res.setHeader("Content-Disposition", `inline; filename="${path.basename(objectName)}"`);
      res.setHeader("Content-Length", buffer.length);
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.removeHeader("X-Frame-Options"); // Let CSP handle it
      return res.send(buffer);
    }

    // Default fallback: Proxy the raw buffer
    const mimeType = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : 'application/octet-stream';
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${path.basename(objectName)}"`);
    res.setHeader("Content-Length", buffer.length);
    logger.info({ cid, objectName, mimeType, size: buffer.length }, "Proxying raw document buffer as fallback");
    return res.send(buffer);
  } catch (error: any) {
    logger.error({ cid, error: error.message }, "Rendering error");
    res.status(500).send(`Error generating preview: ${error.message}`);
  }
});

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
          confidence: 1.0, 
          processedAt: new Date()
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
          confidence: decision.status === "VALID" ? 1.0 : 0.5,
          needsReview: decision.status !== "VALID"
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

    // Intelligence v3: Vendor Learning
    const { canon } = require("../utils/validation");
    const rawKey = canon(before.vendor);
    if (rawKey && after.vendor && rawKey !== canon(after.vendor)) {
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

    // 2. Create Sample Invoices (using filenames that trigger SMART_MOCK)
    const sampleInvoices = [
      { name: "clean_1.pdf" },
      { name: "amount_mismatch_2.pdf" },
      { name: "missing_po_3.pdf" },
      { name: "po_variation_4.pdf" },
    ];

    // A simple PDF that says "DEMO INVOICE" so it doesn't look like a blank document
    const demoPdfBase64 = "JVBERi0xLjEKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUl0gL0NvdW50IDEgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvQ29udGVudHMgNCAwIFIgL01lZGlhQm94IFswIDAgNjEyIDc5Ml0gL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNSAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCA3MyA+PgpzdHJlYW0KQlQgL0YxIDI0IFRmIDEwMCA3MDAgVGQgKERFTU8gSU5WT0lDRSAtIFNFTkQgVE8gUEFZTUVOVCkgVmogMTAwIDY1MCBUZCAoT1BFTiBGT1IgUFJFVklFVykgVmogRVQKZW5kc3RyZWFtCmVuZG9iago1IDAgb2JqCjw8IC9UeXBlIC9Gb250IC9TdWJ0eXBlIC9UeXBlMSAvQmFzZUZvbnQgL0hlbHZldGljYSA+PgplbmRvYmoKdHJhaWxlcgo8PCAvUm9vdCAxIDAgUiAvU2l6ZSA2ID4+CnN0YXJ0eHJlZgoyODIKJSVFT0YK";
    const dummyPdf = Buffer.from(demoPdfBase64, 'base64');

    for (const inv of sampleInvoices) {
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

      await invoiceQueue.add("process-invoice", {
        invoiceId: invoice.id,
        tenantId,
        objectName,
        cid: crypto.randomUUID()
      });
    }

    res.json({ success: true, message: "Demo dataset loaded and enqueued" });
  } catch (error: any) {
    logger.error({ cid, error: error.message }, "Failed to load demo dataset");
    res.status(500).json({ error: error.message });
  }
});

// Test route to manually push a job into the queue
router.get("/test-queue", async (req, res) => {
  try {
    const invoiceId = (req.query.invoiceId as string) || "test-id-123";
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
