import { logger } from "./logger";
import { canon } from "./canon";
import { GeminiExtraction } from "./geminiExtraction";
import { safeConfidence } from "./safeNum";

export interface RegexExtraction {
  invoiceNumber: string | null;
  vendor: string | null;
  amount: number | null;
  poNumber: string | null;
  invoiceDate: string | null;
  vendorConfidence: number;
  invoiceDateConfidence: number;
  extractionScore: number;
  [key: string]: any;
}

export interface FieldConsensus {
  value: any;
  confidence: number;
  source: "consensus" | "ai" | "regex" | "ai_preferred" | "regex_preferred" | "regex";
  aiValue: any;
  regexValue: any;
  agreed: boolean;
  explanation?: string;
}

export interface ConsensusResult {
  vendor: FieldConsensus;
  invoiceNumber: FieldConsensus;
  invoiceDate: FieldConsensus;
  poNumber: FieldConsensus;
  amount: FieldConsensus;
  overallConfidence: number;
  validationScore: number; // Weights high-priority fields
  overallSource: "hybrid" | "regex_only" | "ai_only";
  disagreements: { field: string; ai: any; regex: any; chosen: string }[];
  reasoning: string[];
  aiAvailable: boolean;
  aiError: string | null;
  extractionState: string;
}

/**
 * Normalize a string for fuzzy comparison
 */
function fuzzyNorm(v: any): string {
  if (!v) return "";
  return String(v).toUpperCase().replace(/[^A-Z0-9]/g, "").trim();
}

/**
 * Check if two values are approximately equal
 */
function fuzzyMatch(a: any, b: any, type: "string" | "number" | "date" = "string"): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;

  if (type === "number") {
    const na = typeof a === "number" ? a : parseFloat(String(a));
    const nb = typeof b === "number" ? b : parseFloat(String(b));
    if (!Number.isFinite(na) || !Number.isFinite(nb)) return false;
    return Math.abs(na - nb) < 0.02; // Within 2 cents
  }

  if (type === "date") {
    const da = String(a).slice(0, 10);
    const db = String(b).slice(0, 10);
    return da === db;
  }

  return fuzzyNorm(a) === fuzzyNorm(b);
}

/**
 * Resolve a single field using consensus logic
 */
/**
 * Resolve a single field using consensus logic
 */
function resolveField(
  fieldName: string,
  aiValue: any,
  regexValue: any,
  aiConfidenceRaw: any,
  regexConfidenceRaw: any,
  type: "string" | "number" | "date" = "string"
): FieldConsensus {
  const aiConfidence = safeConfidence(aiConfidenceRaw, 0);
  const regexConfidence = safeConfidence(regexConfidenceRaw, 0);
  const agreed = fuzzyMatch(aiValue, regexValue, type);

  if (agreed && aiValue != null) {
    return {
      value: regexValue ?? aiValue,
      confidence: Math.min(1.0, Math.max(aiConfidence, regexConfidence) + 0.1),
      source: "consensus",
      aiValue, regexValue, agreed,
      explanation: `AI and Regex agreed on ${fieldName}.`
    };
  }

  if (aiValue == null && regexValue != null) {
    return {
      value: regexValue,
      confidence: regexConfidence,
      source: "regex_preferred",
      aiValue, regexValue, agreed: false,
      explanation: `AI failed to identify ${fieldName}, using deterministic regex value.`
    };
  }

  if (regexValue == null && aiValue != null) {
    return {
      value: aiValue,
      confidence: aiConfidence,
      source: "ai_preferred",
      aiValue, regexValue, agreed: false,
      explanation: `Regex failed to identify ${fieldName}, using AI semantic model.`
    };
  }

  if (aiValue != null && regexValue != null && !agreed) {
    const isSemanticField = fieldName === "amount" || fieldName === "invoiceNumber";
    const preferAI = isSemanticField 
      ? aiConfidence >= regexConfidence - 0.1 
      : aiConfidence > regexConfidence + 0.1;
    return {
      value: preferAI ? aiValue : regexValue,
      confidence: Math.max(aiConfidence, regexConfidence) * 0.8,
      source: preferAI ? "ai_preferred" : "regex_preferred",
      aiValue, regexValue, agreed: false,
      explanation: `CONFLICT: AI sees "${aiValue}", Regex sees "${regexValue}". Chosen ${preferAI ? 'AI' : 'Regex'} due to semantic weight.`
    };
  }

  return { value: null, confidence: 0, source: "regex", aiValue: null, regexValue: null, agreed: false, explanation: `Failed to extract ${fieldName}.` };
}

/**
 * Build consensus between parallel extraction paths
 */
export function buildConsensus(
  regexResult: RegexExtraction, 
  geminiData: GeminiExtraction | null,
  cid: string,
  aiError: string | null = null
): ConsensusResult {
  const reasoning: string[] = [];
  const aiResult = geminiData;

  // RECOVERY LOGIC: If AI fails but regex is strong, mark as RECOVERY instead of pure DEGRADED
  if (!aiResult) {
    const regexScore = safeConfidence(regexResult.extractionScore);
    const isRecovery = regexScore > 0.8 && regexResult.poNumber && regexResult.amount != null;
    
    reasoning.push(`AI extraction unavailable (${aiError || 'unknown'}), using regex-only pipeline`);
    if (isRecovery) reasoning.push("High-confidence regex match detected; marking for RECOVERY path.");

    return {
      vendor: { value: regexResult.vendor, confidence: safeConfidence(regexResult.vendorConfidence), source: "regex_preferred", aiValue: null, regexValue: regexResult.vendor, agreed: false },
      invoiceNumber: { value: regexResult.invoiceNumber, confidence: 0.7, source: "regex_preferred", aiValue: null, regexValue: regexResult.invoiceNumber, agreed: false },
      invoiceDate: { value: regexResult.invoiceDate, confidence: safeConfidence(regexResult.invoiceDateConfidence), source: "regex_preferred", aiValue: null, regexValue: regexResult.invoiceDate, agreed: false },
      poNumber: { value: regexResult.poNumber, confidence: regexResult.poNumber ? 0.9 : 0, source: "regex_preferred", aiValue: null, regexValue: regexResult.poNumber, agreed: false },
      amount: { value: regexResult.amount, confidence: regexResult.amount != null ? 0.9 : 0, source: "regex_preferred", aiValue: null, regexValue: regexResult.amount, agreed: false },
      overallConfidence: regexScore,
      validationScore: regexScore,
      overallSource: "regex_only",
      disagreements: [],
      reasoning,
      aiAvailable: false,
      aiError,
      extractionState: isRecovery ? "RECOVERY" : "DEGRADED"
    };
  }

  const vendor = resolveField("vendor", aiResult.vendor_name, regexResult.vendor, aiResult.confidence, regexResult.vendorConfidence, "string");
  const invoiceNumber = resolveField("invoiceNumber", aiResult.invoice_number, regexResult.invoiceNumber, aiResult.confidence, 0.7, "string");
  const invoiceDate = resolveField("invoiceDate", aiResult.invoice_date, regexResult.invoiceDate, aiResult.confidence, regexResult.invoiceDateConfidence, "date");
  const poNumber = resolveField("poNumber", aiResult.po_number, regexResult.poNumber, aiResult.confidence, regexResult.poNumber ? 0.9 : 0, "string");
  const amount = resolveField("amount", aiResult.total_amount, regexResult.amount, aiResult.confidence, regexResult.amount != null ? 0.9 : 0, "number");

  const fields = [
    { name: "vendor", ai: aiResult.vendor_name, regex: regexResult.vendor, result: vendor },
    { name: "invoiceNumber", ai: aiResult.invoice_number, regex: regexResult.invoiceNumber, result: invoiceNumber },
    { name: "invoiceDate", ai: aiResult.invoice_date, regex: regexResult.invoiceDate, result: invoiceDate },
    { name: "poNumber", ai: aiResult.po_number, regex: regexResult.poNumber, result: poNumber },
    { name: "amount", ai: aiResult.total_amount, regex: regexResult.amount, result: amount },
  ];

  const disagreements: any[] = [];
  for (const f of fields) {
    if (f.ai && f.regex && !f.result.agreed) {
      disagreements.push({ field: f.name, ai: f.ai, regex: f.regex, chosen: f.result.source });
    }
  }

  const overallConfidence = safeConfidence(
    (safeConfidence(vendor.confidence) + safeConfidence(invoiceNumber.confidence) + safeConfidence(invoiceDate.confidence) + safeConfidence(poNumber.confidence) + safeConfidence(amount.confidence)) / 5
  );

  // Weighted Validation Scoring (Ultra-robust)
  const criticalScore = (
    (amount.value != null ? safeConfidence(amount.confidence) : 0) * 0.4 +
    (poNumber.value != null ? safeConfidence(poNumber.confidence) : 0) * 0.3 +
    (invoiceNumber.value != null ? safeConfidence(invoiceNumber.confidence) : 0) * 0.3
  );
  
  const auxiliaryScore = (
    (vendor.value != null ? safeConfidence(vendor.confidence) : 0) * 0.6 +
    (invoiceDate.value != null ? safeConfidence(invoiceDate.confidence) : 0) * 0.4
  );

  const validationScore = safeConfidence((criticalScore * 0.7) + (auxiliaryScore * 0.3));

  // Operational Transparency: Log indicators
  const consensusCount = fields.filter(f => f.result.agreed && f.result.value != null).length;
  const trustIndicator = consensusCount >= 3 ? "HIGH" : (consensusCount >= 1 ? "MEDIUM" : "LOW");

  console.log(`\n[MERGE_DEBUG][${cid}] === FINAL MERGED EXTRACTION [TRUST: ${trustIndicator}] ===`);
  for (const f of fields) {
    const icon = f.result.agreed ? "✅" : "⚠️";
    console.log(`[MERGE_DEBUG][${cid}] ${icon} ${f.name.padEnd(14)} → ${f.result.value ?? 'NULL'} (${f.result.source}, conf: ${safeConfidence(f.result.confidence).toFixed(2)})`);
  }
  console.log(`[MERGE_DEBUG][${cid}] overallConfidence: ${overallConfidence.toFixed(2)}`);
  console.log(`[MERGE_DEBUG][${cid}] validationScore: ${validationScore.toFixed(2)}`);
  console.log(`[MERGE_DEBUG][${cid}] consensusCount: ${consensusCount}`);
  console.log(`[MERGE_DEBUG][${cid}] ================================\n`);

  return {
    vendor,
    invoiceNumber,
    invoiceDate,
    poNumber,
    amount,
    overallConfidence,
    validationScore,
    overallSource: "hybrid",
    disagreements,
    reasoning: fields.filter(f => f.result.explanation).map(f => f.result.explanation!),
    aiAvailable: true,
    aiError: null,
    extractionState: aiResult.state || "VALID"
  };
}

