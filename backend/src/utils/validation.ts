import { prisma } from "../prisma";
import { normalizeVendor } from "./extraction";

export type DecisionResult = {
  status: "VALID" | "REVIEW";
  reason?: string | null;
  explanation: string;
  matchType?: string;
  percentDiff?: number;
};

/**
 * Strict amount matching: allows diff of at most $1.00 or 1% of PO amount, whichever is larger.
 */
export function isAmountMatch(a: number, b: number): boolean {
  const diff = Math.abs(a - b);
  return diff <= Math.max(1.0, b * 0.01);
}

// Simplified decision logic — STRICT MODE
export function decide(ctx: any): DecisionResult {
  const extracted = ctx?.extracted || {};

  const extractedPO = extracted.poNumber;
  const extractedAmount = typeof extracted.amount === 'number' 
    ? extracted.amount 
    : Number(String(extracted.amount || '0').replace(/[^0-9.]/g, ''));
  const extractedVendor = extracted.vendor || null;
  const extractedDate = extracted.invoiceDate || null;

  // Confidence scores
  const confidenceScores = {
    poNumber: extracted.poNumberConfidence ?? (extractedPO ? 0.9 : 0),
    amount: extracted.amountConfidence ?? (Number.isFinite(extractedAmount) ? 0.9 : 0),
    vendor: extracted.vendorConfidence ?? (extractedVendor ? 0.8 : 0),
    invoiceDate: extracted.invoiceDateConfidence ?? (extractedDate ? 0.7 : 0),
  };

  // === MANDATORY LOGGING: DECISION INPUT ===
  console.log("DECISION INPUT:", {
    po: extractedPO,
    vendor: extractedVendor,
    date: extractedDate,
    amount: extracted.amount
  });

  // === HARD FAIL SAFE: reject if any critical field is null ===
  if (extractedDate == null) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "MISSING_DATE",
      explanation: "Missing invoice date"
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  if (extractedVendor == null) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "MISSING_VENDOR",
      explanation: "Missing vendor information"
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  if (!Number.isFinite(extractedAmount) || extracted.amount == null) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "INVALID_AMOUNT",
      explanation: "Extracted amount is missing or not a valid number"
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  if (!extractedPO) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "NO_PO_EXTRACTED",
      explanation: "No PO number could be extracted from the invoice"
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  // === CONFIDENCE GATE ===
  const lowConfidenceFields = Object.entries(confidenceScores)
    .filter(([_, v]) => v < 0.7)
    .map(([k]) => k);

  if (lowConfidenceFields.length > 0) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "LOW_CONFIDENCE",
      explanation: `Low confidence extraction for: ${lowConfidenceFields.join(", ")}`
    };
    console.log("DECISION TRACE:", { confidenceScores, lowConfidenceFields });
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  // === PO MATCHING ===
  const candidates = ctx?.candidates || [];

  if (candidates.length === 0) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "NO_PO_CANDIDATES",
      explanation: "No Purchase Orders found in database for this tenant"
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  function canonPO(s: string | null) {
    return (s || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .replace(/^PO/, "");
  }

  function isNearMatch(a: string, b: string) {
    if (!a || !b) return false;
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;

    let mismatches = 0;
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) mismatches++;
    }
    mismatches += Math.abs(a.length - b.length);
    return mismatches <= 1;
  }

  let best = null;
  let poMatchScore = "NONE";
  const extractedCanon = canonPO(extractedPO);

  for (const po of candidates) {
    const poCanon = canonPO(po.poNumber);

    if (poCanon === extractedCanon) {
      best = po;
      poMatchScore = "EXACT";
      break;
    }

    if (!best && isNearMatch(poCanon, extractedCanon)) {
      best = po;
      poMatchScore = "NEAR";
    }
  }

  if (!best) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "NO_PO_MATCH",
      explanation: "No matching PO found in the system"
    };
    console.log("DECISION TRACE:", { poMatchScore, extractedCanon });
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  // === VENDOR MISMATCH CHECK ===
  const normalizedExtractedVendor = normalizeVendor(extractedVendor) || "";
  const normalizedPoVendor = normalizeVendor(best.vendor) || "";
  const vendorMatch = normalizedExtractedVendor === normalizedPoVendor;

  if (!vendorMatch) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "VENDOR_MISMATCH",
      explanation: `Vendor mismatch: extracted "${normalizedExtractedVendor}" vs PO "${normalizedPoVendor}"`
    };
    console.log("DECISION TRACE:", { poMatchScore, vendorMatch, normalizedExtractedVendor, normalizedPoVendor, confidenceScores });
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  // === AMOUNT MATCH CHECK ===
  const poAmount = typeof best.amount === 'number'
    ? best.amount
    : Number(String(best.amount || '0').replace(/[^0-9.]/g, ''));

  if (!Number.isFinite(poAmount)) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "INVALID_PO_AMOUNT",
      explanation: `Matched PO ${best.poNumber} has an invalid amount in the database`
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  const amountDiff = Math.abs(extractedAmount - poAmount);
  const diffPercent = poAmount > 0 ? (amountDiff / poAmount) : 0;
  const amountMatches = isAmountMatch(extractedAmount, poAmount);
  const matchType = poMatchScore === "EXACT" ? "Exact" : "Near";

  if (!amountMatches) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "AMOUNT_MISMATCH",
      explanation: `Amount mismatch: extracted $${extractedAmount.toFixed(2)} vs PO $${poAmount.toFixed(2)} (${(diffPercent * 100).toFixed(1)}% diff)`,
      matchType,
      percentDiff: Number((diffPercent * 100).toFixed(1))
    };
    console.log("DECISION TRACE:", { poMatchScore, amountDiff: amountDiff.toFixed(2), vendorMatch, confidenceScores });
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  // === ALL CHECKS PASSED → VALID ===
  const result: DecisionResult = { 
    status: "VALID",
    explanation: `${matchType} PO match, amount within tolerance (${(diffPercent * 100).toFixed(1)}% diff), vendor verified`,
    matchType,
    percentDiff: Number((diffPercent * 100).toFixed(1))
  };

  console.log("DECISION TRACE:", { poMatchScore, amountDiff: amountDiff.toFixed(2), vendorMatch, confidenceScores });
  console.log("DECISION RESULT:", result.status, "ALL_CHECKS_PASSED");
  return result;
}

/**
 * Find the best matching PO for a given tenant, poNumber, and vendor.
 * Used by invoices.ts for manual approval/correction flows.
 */
export async function findPO(tenantId: string, poNumber?: string | null, vendor?: string | null): Promise<{ po: any; score: number }> {
  if (!poNumber) return { po: null, score: 0 };

  const candidates = await prisma.purchaseOrder.findMany({
    where: { tenantId }
  });

  function canonPOLocal(s: string | null) {
    return (s || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "")
      .replace(/^PO/, "");
  }

  const extractedCanon = canonPOLocal(poNumber);

  // Exact match first
  for (const po of candidates) {
    if (canonPOLocal(po.poNumber) === extractedCanon) {
      return { po, score: 1.0 };
    }
  }

  // Near match
  for (const po of candidates) {
    const poCanon = canonPOLocal(po.poNumber);
    if (Math.abs(poCanon.length - extractedCanon.length) <= 1) {
      let mismatches = 0;
      for (let i = 0; i < Math.min(poCanon.length, extractedCanon.length); i++) {
        if (poCanon[i] !== extractedCanon[i]) mismatches++;
      }
      mismatches += Math.abs(poCanon.length - extractedCanon.length);
      if (mismatches <= 1) {
        return { po, score: 0.8 };
      }
    }
  }

  return { po: null, score: 0 };
}

// Re-exports
export { canon, canonPO, canonPO as normalizePO } from "./canon";
export { normalizeVendor } from "./extraction";
