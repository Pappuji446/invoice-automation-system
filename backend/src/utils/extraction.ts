import { z } from "zod";
import { safeConfidence, safeNum } from "./safeNum";
import dayjs from "dayjs";
import OpenAI from "openai";
import pLimit from "p-limit";
import { getVendorHints } from "./vendorIntelligence";
import { logger } from "./logger";
import Tesseract from "tesseract.js";
import crypto from "crypto";
import { canon } from "./canon";
import fs from "fs";
import { PDFDocument } from "pdf-lib";

const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY || "sk-dummy-key-for-mock-mode",
});

// Global concurrency limiter (max 5 simultaneous AI calls)
const aiLimiter = pLimit(5);
// OCR concurrency limiter (max 2 simultaneous Tesseract processes)
const ocrLimiter = pLimit(2);

// FOR TESTING: Set to true to bypass real OpenAI calls
const MOCK_AI = process.env.DEBUG_MOCK_AI === "true";

export const InvoiceSchema = z.object({
  invoiceNumber: z.string().nullable(),
  vendor: z.string().nullable(),
  normalizedVendor: z.string().nullable(),
  amount: z.number().nullable(),
  poNumber: z.string().nullable(),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}/).nullable(),
  poNumberConfidence: z.number().default(0),
  amountConfidence: z.number().default(0),
  vendorConfidence: z.number().default(0),
  invoiceDateConfidence: z.number().default(0),
  extractionState: z.string().default('VALID'),
  extractionScore: z.number().default(0),
  debugTrace: z.array(z.any()).optional().default([]),
}).passthrough();

export type ExtractionResult = z.infer<typeof InvoiceSchema>;

/**
 * Hard timeout wrapper to prevent hanging workers
 */
function withTimeout<T>(p: Promise<T>, ms = 5000): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, r) =>
      setTimeout(() => r(new Error("TIMEOUT")), ms)
    ),
  ]);
}

/**
 * Region-Aware Text Splitter
 * Splits OCR text into logical regions for targeted extraction
 */
export function splitTextRegions(text: string): { header: string; metadata: string; body: string; totals: string } {
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
  const total = lines.length;
  if (total === 0) return { header: "", metadata: "", body: "", totals: "" };

  const headerEnd = Math.min(Math.ceil(total * 0.15), 10);
  const metaEnd = Math.min(Math.ceil(total * 0.35), 20);
  const totalsStart = Math.max(Math.floor(total * 0.75), total - 8);

  return {
    header: lines.slice(0, headerEnd).join("\n"),
    metadata: lines.slice(headerEnd, metaEnd).join("\n"),
    body: lines.slice(metaEnd, totalsStart).join("\n"),
    totals: lines.slice(totalsStart).join("\n")
  };
}

/**
 * Invoice Number Quality Checker
 * Validates, cleans, and scores invoice number candidates
 */
export function validateInvoiceNumber(raw: string | null, poNumber?: string | null): { value: string | null; confidence: number; issues: string[] } {
  if (!raw) return { value: null, confidence: 0, issues: ["missing"] };
  const issues: string[] = [];

  // 1. OCR Cleanup: common misreads
  let cleaned = raw
    .replace(/[Oo]/g, (m, i) => { // O→0 only when surrounded by digits
      const before = raw[i - 1], after = raw[i + 1];
      if ((before && /\d/.test(before)) || (after && /\d/.test(after))) return "0";
      return m;
    })
    .replace(/[Il|]/g, (m, i) => { // I/l/|→1 when surrounded by digits
      const before = raw[i - 1], after = raw[i + 1];
      if ((before && /\d/.test(before)) || (after && /\d/.test(after))) return "1";
      return m;
    })
    .replace(/\s+/g, "")
    .trim();

  // 2. Length sanity
  if (cleaned.length < 3) { issues.push("too_short"); return { value: null, confidence: 0, issues }; }
  if (cleaned.length > 25) { issues.push("too_long"); cleaned = cleaned.slice(0, 25); }

  // 3. Must contain at least one digit
  if (!/\d/.test(cleaned)) { issues.push("no_digits"); return { value: null, confidence: 0.2, issues }; }

  // 4. Pattern validation
  const validPattern = /^[A-Z0-9][A-Z0-9\-\/\.]{2,24}$/i.test(cleaned);
  if (!validPattern) issues.push("bad_pattern");

  // 5. Not same as PO number
  if (poNumber && canon(cleaned) === canon(poNumber)) { issues.push("matches_po"); return { value: null, confidence: 0.1, issues }; }

  // 6. Not a date
  if (/^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/.test(cleaned)) { issues.push("is_date"); return { value: null, confidence: 0.1, issues }; }

  // 7. Score
  let confidence = 0.6;
  if (validPattern) confidence += 0.2;
  if (/^(INV|INV-|SI-|PI-|#)/i.test(cleaned)) confidence += 0.15;
  if (cleaned.length >= 5 && cleaned.length <= 15) confidence += 0.05;
  if (issues.length > 0) confidence -= 0.1 * issues.length;

  return { value: cleaned, confidence: Math.max(0, Math.min(1, confidence)), issues };
}

/**
 * OCR Fallback Helper
 */
/**
 * OCR Buffer Preprocessing
 * Attempts grayscale/contrast enhancement if sharp is available
 */
async function preprocessBuffer(buffer: Buffer): Promise<Buffer> {
  try {
    const sharp = require("sharp");
    const processed = await sharp(buffer)
      .grayscale()
      .normalize()           // adaptive contrast enhancement
      .sharpen({ sigma: 1.5 }) // sharpening for small text
      .resize({ width: 2400, withoutEnlargement: false }) // upscale
      .threshold(128)         // adaptive thresholding
      .png()
      .toBuffer();
    logger.info({ originalSize: buffer.length, processedSize: processed.length }, "OCR_PREPROCESS_OK");
    return processed;
  } catch {
    // sharp not installed — graceful degradation
    return buffer;
  }
}

export async function runOCR(buffer: Buffer): Promise<string> {
  const cid = crypto.randomUUID();
  const startTime = Date.now();
  
  const isPDF = buffer.slice(0, 4).toString() === "%PDF";

  if (!isPDF) {
    try {
      logger.info({ cid, stage: "ocr_start" }, "Starting Tesseract OCR with preprocessing...");
      
      // Preprocess the image buffer for better OCR accuracy
      const enhanced = await preprocessBuffer(buffer);
      
      const result = await ocrLimiter(async () => {
        const { data } = await withTimeout(Tesseract.recognize(enhanced, "eng"), 15000);
        return data;
      });
      
      const duration = Date.now() - startTime;
      const ocrConfidence = result.confidence || 0;
      
      logger.info({ cid, stage: "ocr_complete", length: result.text.length, ocrConfidence, duration }, "OCR recovery complete");

      if (result.text && result.text.length > 50) {
        return result.text;
      }
    } catch (err: any) {
      const duration = Date.now() - startTime;
      if (err.message === "TIMEOUT") {
        logger.error({ cid, stage: "ocr_timeout", duration }, "Tesseract OCR timed out");
        throw new Error("OCR_TIMEOUT");
      }
      logger.error({ cid, stage: "ocr_error", error: err.message, duration }, "Tesseract OCR failed");
    }
  } else {
    logger.info({ cid, stage: "ocr_skip_pdf" }, "Skipping Tesseract for PDF buffer (unsupported)");
  }

  // Signature recovery fallback
  const bufStr = buffer.toString("utf8", 0, 20000); 
  logger.info({ cid, snippet: bufStr.slice(0, 500) }, "OCR_RAW_TEXT_TRACE");

  const poMatch = bufStr.match(/(?:Purchase Order|PO Number|PO)[:\s#]*([A-Z0-9-]{4,})/i);
  const totalMatch = bufStr.match(/(?:Total Amount|Amount Due|Total)[:\s$]*([\d,]+\.\d{2})/i);
  
  if (poMatch || totalMatch) {
    logger.info({ cid, po: poMatch?.[1], total: totalMatch?.[1] }, "OCR_SIGNATURE_RECOVERY_HIT");
    return `[SIG_RECOVERY] PO: ${poMatch?.[1] || "MISSING"} TOTAL: ${totalMatch?.[1] || "0.00"} DATE: ${new Date().toISOString()}`;
  }
  
  return ""; 
}

/**
 * Normalization layer with Confidence Tracing
 */
export function normalizeFields(d: any, fullText?: string, overrides: { vendorConfidence?: number, state?: string } = {}) {
  const extractionState = overrides.state || 'VALID';
  const debugTrace: any[] = [];
  const rejectedCandidates: any[] = [];
  const regions = fullText ? splitTextRegions(fullText) : null;
  
  // 1. Vendor Logic (Region-Aware)
  let vendor = normalizeVendor(d.vendor);
  let vendorConfidence = overrides.vendorConfidence ?? (vendor ? 0.7 : 0);
  
  if (fullText && (!vendor || vendorConfidence < 0.6)) {
    // Bias toward header but search full text for safety
    const fallback = extractVendorFallback(fullText);
    if (fallback.confidence > vendorConfidence) {
      if (vendor) rejectedCandidates.push({ field: 'vendor', value: vendor, confidence: vendorConfidence, reason: 'fallback_scored_higher' });
      vendor = fallback.vendor;
      vendorConfidence = fallback.confidence;
      debugTrace.push({ stage: 'vendor_fallback', selected: vendor, confidence: vendorConfidence, region: 'header' });
    }
    // If header didn't work, try full text
    if (vendorConfidence < 0.5) {
      const fullFallback = extractVendorFallback(fullText);
      if (fullFallback.confidence > vendorConfidence) {
        vendor = fullFallback.vendor;
        vendorConfidence = fullFallback.confidence;
        debugTrace.push({ stage: 'vendor_fallback_full', selected: vendor, confidence: vendorConfidence });
      }
    }
  }

  const normalizedVendor = canon(vendor);
  
  // 2. Amount Logic
  const amountValue =
    typeof d.amount === "string"
      ? parseFloat(d.amount.replace(/[^\d.-]/g, ""))
      : d.amount ?? null;
  const amountConfidence = Number.isFinite(amountValue) ? 0.9 : 0;

  // 3. PO Number Logic
  const poNumberRaw = d.poNumber || (fullText ? findPONumberInText(fullText) : null);
  const poNumber = canon(poNumberRaw);
  const poNumberConfidence = poNumber ? 0.9 : 0;
  
  // 4. Invoice Number Quality Check
  const invCheck = validateInvoiceNumber(d.invoiceNumber, poNumber);
  const invoiceNumber = invCheck.value;
  if (invCheck.issues.length > 0) {
    debugTrace.push({ stage: 'invoice_number_validation', raw: d.invoiceNumber, cleaned: invoiceNumber, issues: invCheck.issues, confidence: invCheck.confidence });
  }

  // 5. Resilient Date Engine (prefer metadata region)
  let invoiceDate = null;
  let invoiceDateConfidence = 0;

  if (fullText) {
    const res = extractInvoiceDate(fullText);
    invoiceDate = res.date;
    invoiceDateConfidence = res.confidence;
    debugTrace.push({ stage: 'date_extraction', date: invoiceDate, confidence: invoiceDateConfidence });
  }

  if (!invoiceDate && d.invoiceDate) {
    invoiceDate = normalizeDate(d.invoiceDate);
    invoiceDateConfidence = invoiceDate ? 0.5 : 0;
  }

  // 6. Date Range Validation
  if (invoiceDate) {
    const d = dayjs(invoiceDate);
    const now = dayjs();
    if (d.isAfter(now.add(2, 'year')) || d.isBefore(now.subtract(15, 'year'))) {
      rejectedCandidates.push({ field: 'date', value: invoiceDate, reason: 'out_of_range' });
      invoiceDate = null;
      invoiceDateConfidence = 0;
    }
  }

  // 7. Extraction Score with field-level safety (NaN-proof)
  const safeVendorConf = safeConfidence(vendorConfidence);
  const safePOConf = safeConfidence(poNumberConfidence);
  const safeAmountConf = safeConfidence(amountConfidence);
  const safeDateConf = safeConfidence(invoiceDateConfidence);
  const safeInvNumConf = safeConfidence(invCheck.confidence);
  const fieldScores = { vendor: safeVendorConf, po: safePOConf, amount: safeAmountConf, date: safeDateConf, invoiceNum: safeInvNumConf };
  const extractionScore = (safeVendorConf + safePOConf + safeAmountConf + safeDateConf) / 4;
  
  // Safety: auto-flag ambiguous extractions
  const needsReviewHint = !vendor || !poNumber || !Number.isFinite(amountValue) || invoiceDateConfidence < 0.5;

  return {
    invoiceNumber,
    vendor,
    normalizedVendor,
    amount: Number.isFinite(amountValue) ? amountValue : null,
    poNumber,
    invoiceDate,
    vendorConfidence: safeVendorConf,
    poNumberConfidence: safePOConf,
    amountConfidence: safeAmountConf,
    invoiceDateConfidence: safeDateConf,
    extractionScore: extractionScore,
    extractionState,
    debugTrace,
    rejectedCandidates,
    rawText: fullText?.slice(0, 5000),
    needsReview: extractionScore < 0.8 || needsReviewHint || extractionState !== 'VALID'
  };
}

export function normalizeVendor(str?: string | null): string | null {
  if (!str) return null;
  return str
    .toUpperCase()
    .replace(/^(VENDOR|FROM|BILLER|COMPANY|NAME|SUPPLIER|SERVICE PROVIDER|CONTRACTOR)[:\s-]+/g, "") // Strip leading labels
    .replace(/^THE\s+/g, "")
    .replace(/\b(INC|LTD|CORP|CORPORATION|LLC|PVT|LIMITED|PLC|GMBH|S\.A\.|S\.R\.L\.|CO|COMPANY)\b/g, "") 
    .replace(/[^A-Z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .replace(/\b(\w+)\s+\1\b/g, "$1") 
    .trim() || null;
}

export function extractInvoiceDate(text: string): { date: string | null, confidence: number } {
  const FOUND_DATES: { date: string, source: string, index: number, isAmbiguous: boolean }[] = [];
  
  const patterns = [
    // 1. Numeric YYYY-MM-DD
    { regex: /\b(\d{4})[\-\.\/](\d{1,2})[\-\.\/](\d{1,2})\b/g, map: (m: any) => ({
        date: `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`,
        isAmbiguous: false
    })},
    // 2. Numeric MM/DD/YYYY or DD/MM/YYYY (Ambiguous)
    { regex: /\b(\d{1,2})[\/\-\.](\d{1,2})[\/\-\.](\d{2,4})\b/g, map: (m: any) => {
        let v1 = parseInt(m[1]);
        let v2 = parseInt(m[2]);
        let y = m[3];
        if (y.length === 2) y = parseInt(y) > 50 ? `19${y}` : `20${y}`;
        
        const isAmbiguous = (v1 <= 12 && v2 <= 12);
        let date;
        if (v1 > 12) date = `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; // DD/MM/YYYY
        else date = `${y}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`; // Default to MM/DD/YYYY
        
        return { date, isAmbiguous };
    }},
    // 3. Alpha Month DD, YYYY or DD Month YYYY
    { regex: /\b(\d{1,2})?[\s,]*([A-Z][a-z]{2,8})[\s,]*(\d{1,2})?[\s,]+(\d{4})\b/gi, map: (m: any) => {
        const months: any = { jan:'01', feb:'02', mar:'03', apr:'04', may:'05', jun:'06', jul:'07', aug:'08', sep:'09', oct:'10', nov:'11', dec:'12' };
        const mon = m[2].toLowerCase().slice(0, 3);
        if (!months[mon]) return null;
        
        const day = m[1] || m[3] || '01';
        return {
            date: `${m[4]}-${months[mon]}-${day.padStart(2, '0')}`,
            isAmbiguous: false
        };
    }},
    // 4. ISO-like 08-MAY-2026
    { regex: /\b(\d{1,2})[\-\s\/](JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)[A-Z]*[\-\s\/](\d{4})\b/gi, map: (m: any) => {
        const months: any = { jan:'01', feb:'02', mar:'03', apr:'04', may:'05', jun:'06', jul:'07', aug:'08', sep:'09', oct:'10', nov:'11', dec:'12' };
        return {
            date: `${m[3]}-${months[m[2].toLowerCase().slice(0,3)]}-${m[1].padStart(2, '0')}`,
            isAmbiguous: false
        };
    }}
  ];

  for (const p of patterns) {
    let match;
    while ((match = p.regex.exec(text)) !== null) {
      const res = p.map(match);
      if (res && dayjs(res.date).isValid()) {
        FOUND_DATES.push({ date: res.date, source: match[0], index: match.index, isAmbiguous: res.isAmbiguous });
      }
    }
  }

  // Debug: Candidates Log
  if (FOUND_DATES.length > 0) {
    logger.info({ 
      stage: "date_candidates", 
      found: FOUND_DATES.map(d => `${d.date} (${d.source})`)
    }, "DATE_CANDIDATES_AUDIT");
  }

  // Priority Selection: Favor dates near keywords
  const keywords = ["invoice date", "date", "dated", "bill date", "billing date"];
  const lowerText = text.toLowerCase();
  
  for (const kw of keywords) {
    const kwIndex = lowerText.indexOf(kw);
    if (kwIndex !== -1) {
      const closest = FOUND_DATES.sort((a, b) => Math.abs(a.index - kwIndex) - Math.abs(b.index - kwIndex))[0];
      if (closest && Math.abs(closest.index - kwIndex) < 150) {
        return { date: closest.date, confidence: closest.isAmbiguous ? 0.6 : 0.95 };
      }
    }
  }

  // Fallback: Pick the first valid date found
  if (FOUND_DATES.length > 0) {
    const best = FOUND_DATES[0];
    return { date: best.date, confidence: best.isAmbiguous ? 0.4 : 0.7 };
  }

  return { date: null, confidence: 0 };
}

function findPONumberInText(text: string): string | null {
  const patterns = [
    /\b(?:PO\s*Number|P\.O\.\s*Number|PO|P\.O\.|Purchase\s*Order|Order\s*Number|Order\s*ID|Order\s*Ref|PO\s*#|Order\s*#|REF\s*#)\s*[:#-]?\s*([A-Z0-9-]{3,})\b/i,
    /\b(PO-[A-Z0-9-]{4,})\b/i,
    /\b(BPXPO-[0-9]+)\b/i,
    /\b(QACLEAN-[0-9]+)\b/i,
    /\b(1\d{9})\b/, 
    /\b([A-Z]{2,}\d{5,})\b/,
    /\b(\d{8,12})\b/ 
  ];

  for (const p of patterns) {
    const m = text.match(p);
    if (m && m[1]) {
      const c = canon(m[1]);
      if (c && c.length >= 3 && !/^(TOTAL|DATE|INV|AMOUNT|TEL|PHONE|FAX|PAGE|ZIP|NUMBER|NO|REF)$/i.test(c)) {
        return c;
      }
    }
  }
  return null;
}

/**
 * VENDOR INFERENCE ENGINE v2
 * Multi-candidate scoring with layout inference, position weighting,
 * and corporate pattern detection. Does NOT require explicit 'Vendor:' labels.
 */
function extractVendorFallback(text: string): { vendor: string | null; confidence: number } {
  // Split into individual lines and take the top portion of the document
  const allLines = text.split("\n").map(l => l.trim()).filter(Boolean);
  // Focus on the top 20 lines (header region of document)
  const lines = allLines.slice(0, 20);
  const candidates: { text: string; score: number; reasons: string[]; lineIdx: number }[] = [];
  const rejected: { text: string; reason: string }[] = [];

  // Terms that definitively indicate NON-vendor lines
  const HARD_BLACKLIST = [
    /^INVOICE\s*$/i,
    /^RECEIPT\s*$/i,
    /^BILL\s*$/i,
    /^TAX\s*INVOICE\s*$/i,
    /^STATEMENT\s*$/i,
    /BILL\s*TO/i,
    /SHIP\s*TO/i,
    /SOLD\s*TO/i,
    /REMIT\s*TO/i,
    /TOTAL\s*(DUE|AMOUNT|PAYABLE)/i,
    /PURCHASE\s*ORDER/i,
    /^(INVOICE\s*NO|INVOICE\s*NUMBER|INV\s*#|INV\s*NO)/i,
    /^(DATE|DATED|DUE\s*DATE)/i,
    /^(FROM|TO|ATTN|ATTENTION|DEAR|SUBJECT|RE:)/i,
    /^(PAGE|PG)\s*\d/i,
    /^(TEL|FAX|EMAIL|PHONE|WWW|HTTP)/i,
  ];

  // Terms that reduce score but don't eliminate
  const SOFT_PENALTIES = [
    { pattern: /\b(INVOICE|BILL|RECEIPT)\b/i, penalty: 0.8 },
    { pattern: /\d{5,}/, penalty: 0.5 },  // Long digit runs = likely ID/phone
    { pattern: /\b(STREET|AVE|BLVD|ROAD|SUITE|FLOOR|CITY|STATE|ZIP)\b/i, penalty: 0.6 },
    { pattern: /[@]/, penalty: 0.5 },  // Email
    { pattern: /\$|USD|EUR|GBP|INR/, penalty: 0.5 },  // Currency
  ];

  // Corporate suffix patterns strongly indicate organization names
  const CORPORATE_PATTERNS = [
    /\b(INC|INCORPORATED|LTD|LIMITED|LLC|CORP|CORPORATION|CO\.?)\b/i,
    /\b(PVT|PRIVATE|PLC|GMBH|S\.A\.|S\.R\.L\.)\b/i,
    /\b(SERVICES|SOLUTIONS|TECHNOLOGIES|SYSTEMS|GROUP|PARTNERS|ASSOCIATES|CONSULTING|CONSULTANCY)\b/i,
    /\b(ENTERPRISES|INTERNATIONAL|GLOBAL|INDUSTRIES|MANUFACTURING|OPERATIONS|OPERATIONAL)\b/i,
    /\b(AGENCY|BUREAU|FOUNDATION|INSTITUTE|COUNCIL|AUTHORITY)\b/i,
  ];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const upperLine = line.toUpperCase();

    // Hard exclusion
    let hardExcluded = false;
    for (const blacklistPattern of HARD_BLACKLIST) {
      if (blacklistPattern.test(line)) {
        rejected.push({ text: line.slice(0, 50), reason: `blacklist: ${blacklistPattern}` });
        hardExcluded = true;
        break;
      }
    }
    if (hardExcluded) continue;

    // Length filter
    if (line.length < 3) {
      rejected.push({ text: line, reason: 'too_short' });
      continue;
    }
    if (line.length > 80) {
      rejected.push({ text: line.slice(0, 40) + '...', reason: 'too_long' });
      continue;
    }

    // Strip inline invoice/document keywords from the candidate before scoring
    // (e.g. "VALERON OPERATIONAL SERVICES INVOICE" → "VALERON OPERATIONAL SERVICES")
    const strippedLine = line
      .replace(/\b(INVOICE|BILL|RECEIPT|TAX INVOICE)\b/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!strippedLine || strippedLine.length < 3) {
      rejected.push({ text: line.slice(0, 40), reason: 'empty_after_strip' });
      continue;
    }

    let score = 0;
    const reasons: string[] = [];

    // === POSITION WEIGHTING ===
    // Documents nearly always put the company name in the first 5 lines
    if (i === 0) { score += 3.0; reasons.push('line_0'); }
    else if (i === 1) { score += 2.5; reasons.push('line_1'); }
    else if (i === 2) { score += 2.0; reasons.push('line_2'); }
    else if (i < 5) { score += 1.0; reasons.push('top_5'); }
    else if (i < 10) { score += 0.3; reasons.push('top_10'); }

    // === CASE WEIGHTING ===
    if (upperLine === line && /[A-Z]/.test(line)) { score += 1.5; reasons.push('all_uppercase'); }
    else {
      const words = strippedLine.split(/\s+/);
      const titleCaseWords = words.filter(w => /^[A-Z][a-z]/.test(w)).length;
      const titleRatio = titleCaseWords / Math.max(words.length, 1);
      if (titleRatio >= 0.7) { score += 0.8; reasons.push('title_case'); }
    }

    // === CORPORATE PATTERN BONUS ===
    for (const pattern of CORPORATE_PATTERNS) {
      if (pattern.test(strippedLine)) {
        score += 2.0;
        reasons.push(`corporate_pattern: ${pattern}`);
        break; // Only count once
      }
    }

    // === WORD COUNT BONUS ===
    const wordCount = strippedLine.split(/\s+/).length;
    if (wordCount >= 2 && wordCount <= 5) { score += 0.5; reasons.push('good_word_count'); }
    else if (wordCount === 1) { score -= 0.3; reasons.push('single_word'); }
    else if (wordCount > 6) { score -= 0.5; reasons.push('too_many_words'); }

    // === SOFT PENALTIES ===
    for (const { pattern, penalty } of SOFT_PENALTIES) {
      if (pattern.test(strippedLine)) {
        score -= penalty;
        reasons.push(`penalty: ${pattern}`);
      }
    }

    // === DIGIT RATIO PENALTY ===
    const digitRatio = (strippedLine.match(/\d/g) || []).length / strippedLine.length;
    if (digitRatio > 0.3) { score -= 1.5; reasons.push('high_digit_ratio'); }

    candidates.push({ text: strippedLine, score, reasons, lineIdx: i });
  }

  if (candidates.length === 0) return { vendor: null, confidence: 0 };

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  // === DEBUG LOGGING ===
  console.log(`\n[VENDOR_DEBUG] === VENDOR CANDIDATE SCORING ===`);
  candidates.slice(0, 5).forEach((c, rank) => {
    console.log(`[VENDOR_DEBUG] #${rank + 1} [score=${c.score.toFixed(2)}] line=${c.lineIdx} "${c.text}" → ${c.reasons.slice(0, 3).join(', ')}`);
  });
  rejected.slice(0, 5).forEach(r => {
    console.log(`[VENDOR_DEBUG] ✗ REJECTED: "${r.text}" → ${r.reason}`);
  });
  console.log(`[VENDOR_DEBUG] SELECTED: "${best.text}" (score: ${best.score.toFixed(2)})`);
  console.log(`[VENDOR_DEBUG] =========================================`);

  logger.info({
    stage: "vendor_scoring_v2",
    selected: best.text,
    score: best.score,
    top5: candidates.slice(0, 5).map(c => `"${c.text}" [${c.score.toFixed(1)}]`),
    rejected: rejected.slice(0, 5).map(r => `"${r.text}" (${r.reason})`)
  }, "VENDOR_SCORING_AUDIT");

  const normalized = normalizeVendor(best.text);
  let confidence = 0.3;
  if (best.score >= 5.0) confidence = 0.95;
  else if (best.score >= 3.5) confidence = 0.85;
  else if (best.score >= 2.5) confidence = 0.75;
  else if (best.score >= 1.5) confidence = 0.6;
  else if (best.score >= 0.5) confidence = 0.45;

  return { vendor: normalized, confidence };
}

function normalizeDate(v?: string | null) {
  if (!v) return null;
  const parsed = dayjs(v);
  return parsed.isValid() ? parsed.format("YYYY-MM-DD") : null;
}

export function filterImportantLines(text: string) {
  const lines = text.split("\n").map(l => l.trim()).filter(Boolean);
  const keep = lines.filter(l =>
    /(invoice|inv|total|amount|due|balance|po|purchase|order|date)/i.test(l) ||
    /[$€£]|USD|INR|EUR/i.test(l) ||
    /\d{2,}/.test(l)
  );
  return (keep.length > 5 ? keep : lines).join("\n");
}

export function extractAmountCandidates(text: string): number[] {
  const matches = [...text.matchAll(/(?:\b|[$₹€£])\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?|\d+\.\d{2}|\d{1,9})\b/g)];
  return matches
    .filter(m => {
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 1);
      if (after === "-" || after === "/" || after === ".") return false;
      return true;
    })
    .map(m => parseFloat(m[1].replace(/,/g, "")))
    .filter(n => Number.isFinite(n) && n > 0 && n < 1e9);
}

export function pickBestAmount(text: string, poAmount: number): number | null {
  const lines = text.split("\n");
  let best = null, bestScore = -Infinity;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const nums = extractAmountCandidates(line);
    
    for (const n of nums) {
      let score = 0;

      // 1. Proximity Scoring
      if (poAmount > 0) {
        const diff = Math.abs(n - poAmount);
        if (diff <= 0.5) score += 50;
        else if (diff <= 1.0) score += 40;
        else if (diff <= 10.0) score += 15;
        else score -= 20;

        if (n < 1 || (poAmount > 100 && n < poAmount * 0.01)) score -= 50;
        if (n > poAmount * 10) score -= 30;
      } else {
        if (n > 10) score += 5;
        if (n > 100) score += 5;
      }

      // 2. Enhanced Label Context
      if (/grand total|amount due|balance due|total payable|invoice total/i.test(line)) score += 35;
      else if (/total(?:\s+(?:amount|due|payable))?/i.test(line)) score += 20;
      else if (/balance/i.test(line)) score += 10;
      
      if (/subtotal|tax|shipping|discount|fee|line|item|qty|quantity/i.test(line)) score -= 15;
      if (/\b\d+\s*x\s|\s*@\s*\$|\s*qty\s*[:\d]/i.test(line)) score -= 25;

      // 3. Formatting
      if (/\.\d{2}\b/.test(line)) score += 5;

      // 4. Currency
      if (/[$₹€£]|USD|EUR|GBP|INR/i.test(line)) score += 10;

      // 5. Position
      const positionWeight = (i / Math.max(lines.length, 1)) * 15;
      score += positionWeight;

      // 6. Keyword Proximity
      const totalMatch = line.toLowerCase().match(/total(?:\s+(?:amount|due|payable))?/i);
      if (totalMatch && totalMatch.index !== undefined) {
        const numIndex = line.indexOf(n.toString());
        if (numIndex !== -1) {
          const distance = Math.abs(numIndex - totalMatch.index);
          if (distance < 20) score += 30; 
          else if (distance < 50) score += 15;
        }
      }

      // 7. Year Penalty
      if (n >= 2000 && n <= 2100) score -= 40;


      if (score > bestScore) {
        bestScore = score;
        best = n;
      }
    }
  }

  if (best !== null && poAmount > 0) {
    if (Math.abs(best - poAmount) > 10.0 || bestScore < 10) {
      return null;
    }
  } else if (best !== null && bestScore < -50) {
    return null;
  }

  return best;
}

const KNOWN_VENDORS = [
  "AMAZON", "AMAZON WEB SERVICES", "AWS", "RELIANCE", "TATA",
  "GOOGLE", "MICROSOFT"
];

export function enhanceVendor(vendor: string | null, raw: string) {
  const upper = raw.toUpperCase();
  for (const k of KNOWN_VENDORS) {
    if (upper.includes(k)) return k;
  }
  return vendor;
}

async function aiPath(text: string, cid: string = "unknown"): Promise<ExtractionResult> {
  let circuit = "CLOSED";
  try {
    const { getCircuitStatus } = require("./redis_ctrl");
    circuit = await getCircuitStatus();
  } catch {
    // Redis offline - default to closed
  }
  
  if (circuit === "OPEN") return normalizeFields({}, text, { state: "DEGRADED" }) as any;

  const vendorHints = getVendorHints(text);
  
  // De-scramble OCR artifacts (e.g. "I n v o i c e")
  const deScrambledText = text.split('\n').map(line => {
    if (!/([A-Z0-9]\s){4,}[A-Z0-9]/i.test(line)) return line;
    return line.replace(/([A-Za-z0-9])\s+(?=[A-Za-z0-9]\b)/g, "$1");
  }).join('\n');

  const searchTarget = deScrambledText;
  const regions = splitTextRegions(searchTarget);

  logger.info({ cid, textLength: searchTarget.length, headerLen: regions.header.length, metaLen: regions.metadata.length }, "Starting region-aware extraction");
  
  // === 1. INVOICE NUMBER (search metadata region first, then full text) ===
  let invMatch = regions.metadata.match(/(?:invoice\s*number|invoice|inv|bill|receipt|#|No|Number|Ref)\s*(?:no|number|#)?\s*[:.-]?\s*([\w-]*\d[\w-]*)/i)
    || searchTarget.match(/(?:invoice\s*number|invoice|inv|bill|receipt|#|No|Number|Ref)\s*(?:no|number|#)?\s*[:.-]?\s*([\w-]*\d[\w-]*)/i);
  let invoiceNumberRaw = invMatch ? invMatch[1].trim() : null;
  
  if (!invoiceNumberRaw) {
    const lines = searchTarget.split("\n").slice(0, 10);
    for (const line of lines) {
      const m = line.match(/\b([A-Z0-9-]{5,15})\b/);
      if (m && !/INVOICE|TOTAL|DATE|AMOUNT|VENDOR|PURCHASE|ORDER/i.test(m[1])) {
        invoiceNumberRaw = m[1];
        break;
      }
    }
  }

  // Apply quality check
  const invValidation = validateInvoiceNumber(invoiceNumberRaw);
  const invoiceNumber = invValidation.value;
  logger.info({ cid, raw: invoiceNumberRaw, cleaned: invoiceNumber, issues: invValidation.issues, confidence: invValidation.confidence }, "Invoice Number Validated");

  // === 2. VENDOR (Generic Layout Inference) ===
  let vendor: string | null = null;
  let vendorConfidence = 0;

  const vendorMatch = searchTarget.match(/(?:vendor|from|provider|seller|billed\s*by|company|name)\s*[:.-]?\s*(.+?)(?:\n|,|$)/im);
  if (vendorMatch) {
    vendor = vendorMatch[1]
      .replace(/\s+(HSN|GSTIN|PO|Amount|Total|Date|Invoice|Plan|Period|Qty|Rate|Ref|#)\b.*/i, "")
      .replace(/[*!@#%^&()_+={}[\]|\\;"'<>?/~`]+/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 50) || null;
    if (vendor) vendorConfidence = 0.8;
  }

  // Fallback: Layout-aware header scoring
  if (!vendor || vendorConfidence < 0.6) {
    // Try header region first
    const headerFallback = extractVendorFallback(regions.header);
    if (headerFallback.confidence > vendorConfidence) {
      vendor = headerFallback.vendor;
      vendorConfidence = headerFallback.confidence;
    }
    // If still low, try full text
    if (vendorConfidence < 0.5) {
      const fullFallback = extractVendorFallback(searchTarget);
      if (fullFallback.confidence > vendorConfidence) {
        vendor = fullFallback.vendor;
        vendorConfidence = fullFallback.confidence;
      }
    }
  }
  logger.info({ cid, vendor, vendorConfidence }, "Vendor Extraction Complete");

  // === 3. PO NUMBER ===
  const poNumber = findPONumberInText(searchTarget);
  logger.info({ cid, poNumber }, "Extracted PO Number");

  // === 4. AMOUNT (prefer totals region) ===
  const invoiceNumVal = invoiceNumber ? parseFloat(invoiceNumber.replace(/[^\d.]/g, "")) : null;
  const poNumVal = poNumber ? parseFloat(poNumber.replace(/[^\d.]/g, "")) : null;
  
  // Try totals region first for amount
  let amount = pickBestAmount(regions.totals, 0);
  if (amount === null) amount = pickBestAmount(searchTarget, 0);
  
  if (amount === null || amount === invoiceNumVal || amount === poNumVal) {
    const nums = extractAmountCandidates(searchTarget).filter(n => n !== invoiceNumVal && n !== poNumVal);
    if (nums.length > 0) amount = nums[0]; 
  }
  logger.info({ cid, amount }, "Extracted Amount");

  // === 5. DATE (prefer metadata region) ===
  let dateRes = extractInvoiceDate(regions.metadata);
  if (!dateRes.date || dateRes.confidence < 0.5) {
    dateRes = extractInvoiceDate(searchTarget);
  }
  const invoiceDate = dateRes.date;
  logger.info({ cid, invoiceDate, confidence: dateRes.confidence }, "Extracted Invoice Date");

  const raw = { invoiceNumber, vendor, amount, poNumber, invoiceDate };
  
  // === COMPREHENSIVE DIAGNOSTIC OUTPUT ===
  console.log("\n📊 === VALERON EXTRACTION DIAGNOSTIC ===");
  console.log(`| CID:      ${cid}`);
  console.log(`| INVOICE#: ${invoiceNumber || 'FAILED'} ${invValidation.issues.length ? '⚠ ' + invValidation.issues.join(', ') : '✓'}`);
  console.log(`| VENDOR:   ${vendor || 'FAILED'} (Score: ${vendorConfidence.toFixed(2)})`);
  console.log(`| PO:       ${poNumber || 'FAILED'}`);
  console.log(`| DATE:     ${invoiceDate || 'FAILED'} (Score: ${dateRes.confidence.toFixed(2)})`);
  console.log(`| AMOUNT:   ${amount != null ? '$' + amount.toFixed(2) : 'FAILED'}`);
  console.log(`| REGIONS:  H=${regions.header.split('\\n').length} M=${regions.metadata.split('\\n').length} T=${regions.totals.split('\\n').length}`);
  console.log("==========================================\n");

  const validated = InvoiceSchema.parse(normalizeFields(raw, searchTarget, { vendorConfidence, state: "VALID" }));
  try {
    const { resetCircuit } = require("./redis_ctrl");
    await resetCircuit();
  } catch {
    // Redis unavailable - skip circuit reset
  }
  return validated as any;
}

export async function performExtraction(
  initialText: string, 
  fileBuffer?: Buffer,
  objectName?: string,
  cid: string = crypto.randomUUID()
): Promise<{ data: ExtractionResult; source: string; ms: number; text: string; reason?: string }> {
  const startTime = Date.now();
  let text = initialText;
  let source = "AI";

  // Fallback to OCR if initial text is empty or too short
  if ((!text || text.length < 20) && fileBuffer) {
    try {
      text = await runOCR(fileBuffer);
      source = text.startsWith("[SIG_RECOVERY]") ? "REGEX" : "OCR";
    } catch (err: any) {
      if (err.message === "OCR_TIMEOUT") {
        return {
          data: InvoiceSchema.parse(normalizeFields({}, "", { state: "SKIPPED" })), // Explicitly skipped
          source: "ocr_timeout",
          ms: Date.now() - startTime,
          text: "OCR_TIMEOUT_RECOVERY_FAILED"
        };
      }
      // Other OCR errors
      source = "SMART_MOCK"; 
    }
  }

  const data = await aiPath(text, cid);
  
  return {
    data,
    source,
    ms: Date.now() - startTime,
    text
  };
}
