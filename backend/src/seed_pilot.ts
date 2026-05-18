import { prisma } from "./prisma";
import crypto from "crypto";

const VENDORS = [
  { name: "GLOBEX CORP", poPrefix: "PO-GX", industry: "Manufacturing" },
  { name: "ACME INDUSTRIAL", poPrefix: "IND-AC", industry: "Services" },
  { name: "TECHNO SYSTEMS", poPrefix: "TS-", industry: "Technology" },
  { name: "VALERON LOGISTICS", poPrefix: "LOG-VAL", industry: "Transport" },
  { name: "SKYLINE PROPERTY", poPrefix: "SP-", industry: "Real Estate" }
];

async function seedPilot() {
  console.log("🚀 Initializing Pilot Hardening Dataset...");

  // 1. Create Default Tenant
  const tenantId = "pilot-hardening-2026";
  await prisma.tenant.upsert({
    where: { id: tenantId },
    update: {},
    create: { id: tenantId, name: "Pilot Operations (Hardened)" }
  });

  // 2. Clear previous pilot data for a clean slate
  await prisma.invoice.deleteMany({ where: { tenantId } });
  await prisma.purchaseOrder.deleteMany({ where: { tenantId } });
  await prisma.vendorMap.deleteMany({ where: { tenantId } });

  console.log("✅ Registry Cleared. Generating realistic entities...");

  // 3. Create POs and Vendor Aliases
  for (const v of VENDORS) {
    // Create 5-10 POs per vendor
    for (let i = 1; i <= 8; i++) {
      const poNumber = `${v.poPrefix}${1000 + i}`;
      await prisma.purchaseOrder.create({
        data: {
          tenantId,
          poNumber,
          vendor: v.name,
          amount: Math.random() * 5000 + 500,
          createdAt: new Date(Date.now() - Math.random() * 30 * 24 * 60 * 60 * 1000)
        }
      });
    }

    // Seed some common aliases based on the 'Ambiguity' requirement
    if (v.name === "GLOBEX CORP") {
      await prisma.vendorMap.create({ data: { tenantId, rawName: "G-EX", normalized: v.name } });
      await prisma.vendorMap.create({ data: { tenantId, rawName: "GLOBE-X", normalized: v.name } });
    }
    if (v.name === "ACME INDUSTRIAL") {
      await prisma.vendorMap.create({ data: { tenantId, rawName: "ACME IND", normalized: v.name } });
    }
  }

  // 4. Create Invoices (The "Demo Narrative")
  // Scenario A: EXACT MATCH (Automation Success)
  for (let i = 0; i < 15; i++) {
    const v = VENDORS[Math.floor(Math.random() * VENDORS.length)];
    const poNumber = `${v.poPrefix}${1001 + Math.floor(Math.random() * 5)}`;
    const po = await prisma.purchaseOrder.findUnique({ where: { tenantId_poNumber: { tenantId, poNumber } } });
    
    await prisma.invoice.create({
      data: {
        tenantId,
        invoiceNumber: `INV-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        vendor: v.name,
        amount: po?.amount || 1000,
        poNumber: poNumber,
        status: "VALID", // Auto-approved
        extractionScore: 0.95,
        confidenceScores: { state: "VALID", validation: 1.0, fields: { vendor: 0.98, amount: 0.99, po: 0.97, date: 0.94 } } as any,
        fileUrl: "synthetic/clean-invoice.pdf",
        invoiceDate: "2026-05-10"
      }
    });
  }

  // Scenario B: AMBIGUITY (Review Required - Alias)
  await prisma.invoice.create({
    data: {
      tenantId,
      invoiceNumber: "INV-AMB-001",
      vendor: "G-EX", // Alias
      amount: 1250.50,
      poNumber: "PO-GX1001",
      status: "REVIEW",
      extractionScore: 0.88,
      confidenceScores: { state: "VALID", validation: 0.75, fields: { vendor: 0.72, amount: 0.95, po: 0.90, date: 0.88 } } as any,
      fileUrl: "synthetic/alias-variation.pdf",
      invoiceDate: "2026-05-12",
      debugTrace: [{ stage: "decision", reason: "VENDOR_MISMATCH", explanation: "Extracted G-EX vs PO GLOBEX CORP" }] as any
    }
  });

  // Scenario C: MESSY SCAN / OCR NOISE (Low Confidence)
  for (let i = 0; i < 10; i++) {
    await prisma.invoice.create({
      data: {
        tenantId,
        invoiceNumber: `MESSY-${i}`,
        vendor: "?? UNKNOWN ??",
        amount: Math.random() * 2000,
        status: "REVIEW",
        extractionScore: 0.35,
        confidenceScores: { state: "VALID", validation: 0.1, fields: { vendor: 0.2, amount: 0.4, po: 0.1, date: 0.3 } } as any,
        fileUrl: "synthetic/messy-photo.jpg",
        invoiceDate: "2026-05-14",
        debugTrace: [{ stage: "ocr", error: "Low confidence tokens detected in header" }] as any
      }
    });
  }

  // Scenario D: DEGRADED AI (Infrastructure Survival Demo)
  await prisma.invoice.create({
    data: {
      tenantId,
      invoiceNumber: "DEGRADED-FAIL-001",
      vendor: "ACME INDUSTRIAL",
      amount: 500.00,
      poNumber: "IND-AC1001",
      status: "REVIEW",
      extractionScore: 0.5,
      confidenceScores: { state: "DEGRADED", validation: 0.5, fields: { vendor: 0.5, amount: 0.5, po: 0.5, date: 0.5 } } as any,
      fileUrl: "synthetic/degraded-provider.pdf",
      invoiceDate: "2026-05-15",
      debugTrace: [{ stage: "orchestrator", error: "QUOTA_EXHAUSTION", provider: "gemini" }] as any
    }
  });

  console.log("🏁 Pilot Hardening Dataset finalized. Ready for Demo Narrative.");
}

seedPilot()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
