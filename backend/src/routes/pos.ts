import { Router } from "express";
import crypto from "crypto";
import { prisma } from "../prisma";
import { authMiddleware } from "../middleware/auth";
import { logger } from "../utils/logger";
import fs from "fs";
import path from "path";

const router = Router();

// --- PO Source Management ---

router.get("/sources", authMiddleware, async (req: any, res) => {
  const tenantId = req.tenantId;
  try {
    const sources = await prisma.purchaseOrderSource.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" }
    });
    res.json(sources);
  } catch (error: any) {
    res.status(500).json({ error: "Failed to fetch PO sources" });
  }
});

router.post("/sources", authMiddleware, async (req: any, res) => {
  const { sourceType, sourceUrl } = req.body;
  const tenantId = req.tenantId;
  
  if (!sourceType || !sourceUrl) return res.status(400).json({ error: "Type and URL required" });

  try {
    const source = await prisma.purchaseOrderSource.upsert({
      where: { tenantId_sourceUrl: { tenantId, sourceUrl } },
      update: { sourceType },
      create: { tenantId, sourceType, sourceUrl }
    });
    res.status(201).json(source);
  } catch (error: any) {
    res.status(500).json({ error: "Failed to save PO source" });
  }
});

router.delete("/sources/:id", authMiddleware, async (req: any, res) => {
  const { id } = req.params;
  const tenantId = req.tenantId;
  try {
    await prisma.purchaseOrderSource.delete({ where: { id, tenantId } });
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: "Failed to delete source" });
  }
});

// Manual Sync Trigger
router.post("/sync", authMiddleware, async (req: any, res) => {
  const tenantId = req.tenantId;
  const { syncSource } = require("../services/poSync");

  try {
    const sources = await prisma.purchaseOrderSource.findMany({ where: { tenantId } });
    if (sources.length === 0) return res.status(400).json({ error: "No PO sources configured" });

    let totalSynced = 0;
    for (const source of sources) {
      const count = await syncSource(source.id);
      totalSynced += count;
    }

    res.json({ success: true, syncedCount: totalSynced });
  } catch (error: any) {
    res.status(500).json({ error: "Sync failed: " + error.message });
  }
});

// --- Legacy / Core PO Routes ---

// List all Purchase Orders (Tenant Isolated)
router.get("/", authMiddleware, async (req: any, res) => {
  const tenantId = req.tenantId;
  try {
    const pos = await prisma.purchaseOrder.findMany({
      where: { tenantId },
      orderBy: { createdAt: "desc" }
    });
    res.json(pos);
  } catch (error: any) {
    logger.error({ tenantId, error: error.message }, "Error fetching POs");
    res.status(500).json({ error: "Internal server error" });
  }
});

// DISABLED: Manual PO Upload (Per requirements)
router.post("/upload", authMiddleware, async (req, res) => {
  res.status(405).json({ error: "Manual upload disabled. Use connectors for automated ingestion." });
});

// Get PO by poNumber (Tenant Isolated)
router.get("/:poNumber", authMiddleware, async (req: any, res) => {
  const { poNumber } = req.params;
  const tenantId = req.tenantId;

  try {
    const po = await prisma.purchaseOrder.findUnique({
      where: {
        tenantId_poNumber: {
          tenantId,
          poNumber
        }
      }
    });

    if (!po) {
      return res.status(404).json({ error: "Purchase Order not found" });
    }

    res.json(po);
  } catch (error: any) {
    res.status(500).json({ error: "Internal server error" });
  }
});

// Render PO Document (Limited to those with fileUrl)
router.get("/:poNumber/render", authMiddleware, async (req: any, res) => {
  const { poNumber } = req.params;
  const tenantId = req.tenantId;

  try {
    const po = await prisma.purchaseOrder.findUnique({
      where: { tenantId_poNumber: { tenantId, poNumber } }
    });

    if (!po || !po.fileUrl) {
      return res.status(404).send("PO document not found");
    }

    const { getObjectBuffer } = require("../services/storage");
    const buffer = await getObjectBuffer(po.fileUrl);
    res.setHeader("Content-Type", "application/pdf");
    return res.send(buffer);
  } catch (error: any) {
    res.status(500).send("Error rendering PO");
  }
});

// Delete Purchase Order (Safe)
router.delete("/:poNumber", authMiddleware, async (req: any, res) => {
  const { poNumber } = req.params;
  const tenantId = req.tenantId;

  try {
    const linkedInvoices = await prisma.invoice.count({
      where: { tenantId, poNumber }
    });

    if (linkedInvoices > 0) {
      return res.status(400).json({ error: "Cannot delete PO with linked invoices" });
    }

    await prisma.purchaseOrder.delete({
      where: { tenantId_poNumber: { tenantId, poNumber } }
    });

    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: "Failed to delete PO" });
  }
});

// Mock PO Sync Endpoint for stability & high-scale testing
// Mock PDF Route for Stress Testing
router.get("/mock-document", (req, res) => {
  // Create a minimal valid PDF-like buffer if file doesn't exist
  res.setHeader("Content-Type", "application/pdf");
  res.send(Buffer.from("%PDF-1.4\n1 0 obj\n<<\n/Title (Valeron Mock PO)\n>>\nendobj\ntrailer\n<<\n/Root 1 0 R\n>>\n%%EOF"));
});

router.get("/sync/mock", (req, res) => {
  const count = parseInt(req.query.count as string) || 5000;
  const mockPOs = [];
  for (let i = 0; i < count; i++) {
    mockPOs.push({
      poNumber: `PO-STRESS-${i}`,
      vendor: "VALERON_STRESS_CORP",
      amount: Math.floor(Math.random() * 10000),
      documentUrl: "http://localhost:3001/api/po/mock-document"
    });
  }
  res.setHeader('Content-Type', 'text/plain');
  const csv = "poNumber,vendor,amount,documentUrl\n" + 
    mockPOs.map(p => `${p.poNumber},${p.vendor},${p.amount},${p.documentUrl}`).join("\n");
  res.send(csv);
});

export default router;
