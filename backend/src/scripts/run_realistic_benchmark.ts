import { prisma } from "../lib/prisma";
import { logger } from "../utils/logger";
import * as fs from 'fs';
import * as path from 'path';
import crypto from 'crypto';
import { extractWithGemini } from "../utils/geminiExtraction";
import { decide } from "../utils/validation";
import { orchestrator } from "../utils/aiOrchestrator";

/**
 * REAL-WORLD AP CHAOS GENERATOR
 * Simulates real-world OCR noise, missing labels, and messy layouts
 */
const VENDORS = [
  { name: "STARK INDUSTRIES", variations: ["Stark Ind", "STARK", "SI Logistics"], layout: 'logo-top-left' },
  { name: "HOOLI", variations: ["Hooli Corp", "H-Group", "HOOLI"], layout: 'header-centered' },
  { name: "SOYLENT CORP", variations: ["Soylent", "Green Food Co", "SC-99"], layout: 'address-block-only' },
  { name: "GLOBEX", variations: ["Globex Corp", "G-EX"], layout: 'messy-bottom' }
];

const generateChaoticOCR = (vendor: any, po: string, amount: number, date: string) => {
  const vendorLine = Math.random() > 0.5 ? `${vendor.name}\n123 Innovation Way\nSan Francisco, CA` : `${vendor.variations[Math.floor(Math.random() * vendor.variations.length)]}`;
  
  const layouts = [
    // Layout 1: Logo Heavy (No labels)
    `${vendorLine}\n\nINV-MESSY-${Date.now()}\n${date}\n\nRef: ${po}\n\nItems:\nServer Cluster ... $${amount}\n\nTOTAL: $${amount}`,
    
    // Layout 2: Multi-Column Mess
    `PO: ${po} | Date: ${date} | Total: ${amount}\n\n${vendorLine}\n\nInvoice Number: INV-MESSY-${Date.now()}`,
    
    // Layout 3: Faded Scan / Noise
    `[OCR_ERROR] VENDOR: ???\n${vendorLine}\nInv#: INV-MESSY-${Date.now()}\nDt: ${date.replace(/-/g, '/')}\nAmt: $${amount}\nP.O.: ${po}`
  ];

  return layouts[Math.floor(Math.random() * layouts.length)];
};

async function runRealisticBenchmark(n = 20) {
  console.log(`\n🚀 STARTING REAL-WORLD AP CHAOS BENCHMARK [n=${n}]`);
  const tenantId = "demo@brex";
  
  // 1. Seed matching POs first
  console.log("📦 Seeding registry for correlation...");
  const groundTruth: Record<string, any> = {};
  
  const withRetry = async <T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> => {
    let retries = 0;
    while (true) {
      try {
        return await fn();
      } catch (err: any) {
        if (retries >= maxRetries) throw err;
        retries++;
        await new Promise(r => setTimeout(r, Math.pow(2, retries) * 1000));
      }
    }
  };

  for (let i = 0; i < n; i++) {
    const vendor = VENDORS[i % VENDORS.length];
    const poNumber = `POBENCH${i}`;
    const amount = parseFloat((Math.random() * 2500 + 500).toFixed(2));
    const date = "2026-05-12";
    
    await withRetry(() => prisma.purchaseOrder.upsert({
      where: { tenantId_poNumber: { tenantId, poNumber } },
      update: { amount, vendor: vendor.name, date: new Date(date) },
      create: { tenantId, poNumber, amount, vendor: vendor.name, date: new Date(date) }
    }));

    const ocrText = generateChaoticOCR(vendor, poNumber, amount, date);
    const invoiceNumber = `INV-MESSY-${Date.now()}-${i}`;
    const cid = crypto.randomUUID();
    
    groundTruth[invoiceNumber] = { vendor: vendor.name, amount, po: poNumber };

    // 2. Create DB record
    const invoice = (await withRetry(() => prisma.invoice.create({
      data: {
        tenantId,
        invoiceNumber,
        status: "PROCESSING",
        fileUrl: `mock/${invoiceNumber}.txt`
      }
    }))) as any;

    // 3. Run Intelligence Pipeline Directly
    console.log(`[${i+1}/${n}] Processing Chaotic Document: ${invoiceNumber}`);
    
    let result: any = null;
    let retries = 0;
    let extractionError: string | null = null;
    let isQuotaBlocked = false;

    // Check Orchestrator Health (in-memory, multi-provider)
    const health = await orchestrator.getHealth();
    if (health?.gemini?.status === "BLOCKED" && health?.nvidia?.status === "BLOCKED") {
       console.log(`❌ ALL AI Providers are BLOCKED. Skipping extraction for ${invoiceNumber}.`);
       isQuotaBlocked = true;
       extractionError = "ALL_PROVIDERS_EXHAUSTED";
    }

    while (retries < 3 && !isQuotaBlocked) {
      const extraction = await extractWithGemini(ocrText, cid);
      
      if (extraction.error === 'RATE_LIMITED') {
        const backoffMs = Math.pow(2, retries) * 15000 + Math.random() * 5000; // Exponential Backoff + Jitter
        console.log(`⚠️ Rate limited. Backing off for ${Math.round(backoffMs/1000)}s (Retry ${retries+1}/3)...`);
        await new Promise(r => setTimeout(r, backoffMs));
        retries++;
        continue;
      }
      
      if (extraction.error === 'QUOTA_EXHAUSTION') {
        console.log(`🛑 FATAL: Quota Exhausted. Tripping circuit breaker for remaining jobs.`);
        isQuotaBlocked = true;
        extractionError = "QUOTA_EXHAUSTION";
        break;
      }

      if (extraction.error) {
         extractionError = extraction.error;
      }

      result = { ...extraction.data, state: extraction.state || 'VALID' };
      break;
    }

    if (result) {
      // Find candidate POs for decisioning
      const poCandidates = await withRetry(() => prisma.purchaseOrder.findMany({
        where: { tenantId }
      }));

      // Map Gemini fields to Decision Engine expected fields
      const context = {
        extracted: {
          vendor: result.vendor_name,
          amount: result.total_amount,
          poNumber: result.po_number,
          invoiceDate: result.invoice_date,
          // Simulated confidence mapping to match processor format
          vendorConfidence: result.confidence,
          amountConfidence: result.confidence,
          poNumberConfidence: result.confidence,
          invoiceDateConfidence: result.confidence,
          extractionState: result.state || 'VALID'
        },
        candidates: poCandidates
      };

      const decision = decide(context);

      await withRetry(() => prisma.invoice.update({
        where: { id: invoice.id },
        data: {
          vendor: result.vendor_name,
          amount: result.total_amount,
          invoiceDate: result.invoice_date,
          poNumber: result.po_number,
          status: decision.status,
          reason: decision.reason,
          decisionReason: decision.explanation,
          extractionScore: result.confidence,
          confidenceScores: decision.confidenceScores
        }
      }));
    } else {
      // 8. Graceful AI Degradation Mode
      // If Gemini unavailable, continue pipeline but mark AI explicitly unavailable
      const fallbackReason = isQuotaBlocked ? "AI_PROVIDER_QUOTA_EXHAUSTED" : `EXTRACTION_FAILED_${extractionError || 'UNKNOWN'}`;
      
      await withRetry(() => prisma.invoice.update({
        where: { id: invoice.id },
        data: { 
          status: "REVIEW", 
          reason: fallbackReason,
          decisionReason: "Degraded AI Mode: Invoice ingested but extraction skipped due to provider constraints."
        }
      }));
    }

    // PACE: Adaptive pacing
    if (!isQuotaBlocked) {
      console.log("⏳ Pacing provider (15s)...");
      await new Promise(r => setTimeout(r, 15000));
    }
  }

  console.log("\n✅ Chaos Injection complete. Waiting for Intelligence Engine (60s)...");
  await new Promise(r => setTimeout(r, 60000));

  // 4. Report Results
  const results = await prisma.invoice.findMany({
    where: { tenantId, invoiceNumber: { startsWith: "INV-MESSY-" } },
    take: n,
    orderBy: { createdAt: 'desc' }
  });

  let vendorCorrect = 0;
  let amountCorrect = 0;
  let poCorrect = 0;
  let perfectMatches = 0;

  results.forEach((res: any) => {
    const truth = groundTruth[res.invoiceNumber || ""];
    if (!truth) return;

    const vMatch = res.vendor?.toUpperCase() === truth.vendor.toUpperCase();
    const aMatch = Math.abs((res.amount || 0) - truth.amount) < 0.01;
    const pMatch = res.poNumber === truth.po;

    if (vMatch) vendorCorrect++;
    if (aMatch) amountCorrect++;
    if (pMatch) poCorrect++;
    if (vMatch && aMatch && pMatch && res.status === 'VALID') perfectMatches++;
  });

  console.log("\n📊 REAL-WORLD INTELLIGENCE REPORT");
  console.log("-------------------------------------------------");
  console.log(`Vendor Inference Accuracy: ${((vendorCorrect / n) * 100).toFixed(1)}%`);
  console.log(`Amount Extraction Accuracy: ${((amountCorrect / n) * 100).toFixed(1)}%`);
  console.log(`PO Correlation Accuracy:     ${((poCorrect / n) * 100).toFixed(1)}%`);
  console.log("-------------------------------------------------");
  console.log(`✨ Operational Trust Score: ${((perfectMatches / n) * 100).toFixed(1)}%`);
  console.log("-------------------------------------------------");
}

runRealisticBenchmark().catch(console.error);
