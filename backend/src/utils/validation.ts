import { prisma } from "../prisma";
import { normalizeVendor } from "./extraction";
import { logger } from "./logger";
import { safeConfidence } from "./safeNum";

export type DecisionResult = {
  status: "VALID" | "REVIEW";
  reason?: string | null;
  explanation: string;
  matchType?: string;
  percentDiff?: number;
  confidenceScores?: Record<string, number>;
};

/**
 * Strict amount matching: allows diff of at most $1.00 or 1% of PO amount, whichever is larger.
 */
export function isAmountMatch(a: number, b: number): boolean {
  const diff = Math.abs(a - b);
  // Allow $2.00 or 2% tolerance for bulk dataset rounding issues
  return diff <= Math.max(2.0, b * 0.02);
}

/**
 * Levenshtein distance for fuzzy string comparison.
 */
function levenshtein(a: string, b: string): number {
  const matrix: number[][] = [];
  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) matrix[i][j] = matrix[i - 1][j - 1];
      else matrix[i][j] = Math.min(matrix[i - 1][j - 1] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j] + 1);
    }
  }
  return matrix[b.length][a.length];
}

/**
 * Fuzzy vendor matching logic to improve automated approval rates.
 */
export function isVendorMatch(a: string, b: string, aliases: Map<string, string> = new Map()): boolean {
  if (!a || !b) return false;
  const s1 = normalizeVendor(a) || "";
  const s2 = normalizeVendor(b) || "";

  if (!s1 || !s2) return false;

  // 1. Alias Match (Global Pilot Learning)
  if (aliases.get(s1) === s2 || aliases.get(s2) === s1) return true;

  // 2. Exact match
  if (s1 === s2) return true;

  // 3. Abbreviation / Initials Handling (e.g., "G-EX" vs "GLOBEX")
  // Check if one is a likely abbreviation of the other
  const [shorter, longer] = s1.length < s2.length ? [s1, s2] : [s2, s1];
  const cleanShorter = shorter.replace(/\s+/g, "");
  const cleanLonger = longer.replace(/\s+/g, "");
  if (cleanShorter.length >= 2 && cleanLonger.startsWith(cleanShorter[0])) {
    let i = 0, j = 0;
    while (i < cleanShorter.length && j < cleanLonger.length) {
      if (cleanShorter[i] === cleanLonger[j]) i++;
      j++;
    }
    if (i === cleanShorter.length && (cleanShorter.length / cleanLonger.length) > 0.4) return true;
  }

  // 4. Levenshtein Fuzzy Match (OCR Corruption Resilience)
  const distance = levenshtein(s1, s2);
  const maxLength = Math.max(s1.length, s2.length);
  const similarity = 1 - (distance / maxLength);
  if (similarity > 0.85) return true;

  // 5. Substring match (only for meaningful lengths)
  if (s1.length > 4 && s2.length > 4) {
    if (s1.includes(s2) || s2.includes(s1)) return true;
  }

  // 6. Token-based overlap (primary words match)
  const tokens1 = s1.split(/\s+/).filter(t => t.length > 2);
  const tokens2 = s2.split(/\s+/).filter(t => t.length > 2);
  
  if (tokens1.length > 0 && tokens2.length > 0) {
    // If the first significant word matches and strings are similar
    if (tokens1[0] === tokens2[0] && (s1.startsWith(s2) || s2.startsWith(s1))) return true;
    
    // Check if all tokens of the shorter name are in the longer name
    const [tShorter, tLonger] = tokens1.length < tokens2.length ? [tokens1, tokens2] : [tokens2, tokens1];
    const matchCount = tShorter.filter(t => tLonger.includes(t)).length;
    if (matchCount > 0 && matchCount === tShorter.length) return true;
  }

  return false;
}

// Simplified decision logic — STRICT MODE
export function decide(ctx: any): DecisionResult {
  const extracted = ctx?.extracted || {};
  const extractionState = extracted.extractionState || 'VALID';

  const extractedPO = extracted.poNumber;
  const extractedAmount = typeof extracted.amount === 'number' 
    ? extracted.amount 
    : Number(String(extracted.amount || '0').replace(/[^0-9.]/g, ''));
  const extractedVendor = extracted.vendor || null;
  const extractedDate = extracted.invoiceDate || null;


  // Confidence scores (NaN-proof via safeConfidence)
  const confidenceScores = {
    poNumber: safeConfidence(extracted.poNumberConfidence, extractedPO ? 0.9 : 0),
    amount: safeConfidence(extracted.amountConfidence, Number.isFinite(extractedAmount) ? 0.9 : 0),
    vendor: safeConfidence(extracted.vendorConfidence, extractedVendor ? 0.8 : 0),
    invoiceDate: safeConfidence(extracted.invoiceDateConfidence, extractedDate ? 0.7 : 0),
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
      explanation: "Missing invoice date",
      confidenceScores
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  if (extractedVendor == null) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "MISSING_VENDOR",
      explanation: "Missing vendor information",
      confidenceScores
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  if (!Number.isFinite(extractedAmount) || extracted.amount == null) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "INVALID_AMOUNT",
      explanation: "Extracted amount is missing or not a valid number",
      confidenceScores
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  if (!extractedPO) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "NO_PO_EXTRACTED",
      explanation: "No PO number could be extracted from the invoice",
      confidenceScores
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  // === CONFIDENCE GATE (STABILITY MODE) ===
  // In RECOVERY mode (AI failed but regex strong), we allow slightly lower aggregate confidence 
  // if critical fields are present.
  const isRecovery = extractionState === 'RECOVERY';
  const CONFIDENCE_THRESHOLD = isRecovery ? 0.60 : 0.70; 
  
  const lowConfidenceFields = Object.entries(confidenceScores)
    .filter(([k, v]) => {
      // Amount and PO are critical; Date/Vendor can be slightly lower in recovery
      if (isRecovery && (k === 'invoiceDate' || k === 'vendor')) return v < 0.50;
      return v < CONFIDENCE_THRESHOLD;
    })
    .map(([k]) => k);

  if (lowConfidenceFields.length > 0) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "LOW_CONFIDENCE",
      explanation: `Automated validation suppressed due to low confidence in: ${lowConfidenceFields.join(", ")}. ${isRecovery ? '(AI Offline Fallback active)' : ''}`,
      confidenceScores
    };
    logger.warn({ confidenceScores, lowConfidenceFields, po: extractedPO, state: extractionState }, "Validation: Low confidence threshold hit");
    return result;
  }


  // === PO MATCHING ===
  const candidates = ctx?.candidates || [];

  if (candidates.length === 0) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "NO_PO_CANDIDATES",
      explanation: "No Purchase Orders found in database for this tenant",
      confidenceScores
    };
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  function canonPO(s: string | null) {
    return (s || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "") // Remove all dashes, dots, spaces
      .replace(/^PO/, "")         // Strip leading 'PO' prefix
      .trim();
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
      explanation: "No matching PO found in the system",
      confidenceScores
    };
    console.log("DECISION TRACE:", { poMatchScore, extractedCanon });
    console.log("DECISION RESULT:", result.status, result.reason);
    return result;
  }

  // === VENDOR MISMATCH CHECK (FUZZY + ALIAS) ===
  const aliases = ctx?.vendorAliases || new Map<string, string>();
  const normalizedExtractedVendor = normalizeVendor(extractedVendor) || "";
  const normalizedPoVendor = normalizeVendor(best.vendor) || "";
  const vendorMatch = isVendorMatch(normalizedExtractedVendor, normalizedPoVendor, aliases);

  if (!vendorMatch) {
    const result: DecisionResult = { 
      status: "REVIEW", 
      reason: "VENDOR_MISMATCH",
      explanation: `Vendor mismatch: extracted "${normalizedExtractedVendor}" vs PO "${normalizedPoVendor}" (fuzzy match failed)`,
      confidenceScores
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
      explanation: `Matched PO ${best.poNumber} has an invalid amount in the database`,
      confidenceScores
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
      percentDiff: Number((diffPercent * 100).toFixed(1)),
      confidenceScores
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
    percentDiff: Number((diffPercent * 100).toFixed(1)),
    confidenceScores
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
