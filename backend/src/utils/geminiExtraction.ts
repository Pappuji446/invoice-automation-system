import { z } from "zod";
import { logger } from "./logger";
import crypto from "crypto";
import { orchestrator, AIProvider } from "./aiOrchestrator";
import axios from "axios";

// Unified Schema
const ExtractionSchema = z.object({
  vendor_name: z.string().nullable().optional().default(null),
  invoice_number: z.string().nullable().optional().default(null),
  invoice_date: z.string().nullable().optional().default(null),
  po_number: z.string().nullable().optional().default(null),
  total_amount: z.number().nullable().optional().default(null),
  currency: z.string().nullable().optional().default("USD"),
  due_date: z.string().nullable().optional().default(null),
  confidence: z.number().min(0).max(1).optional().default(0.5),
});

export type GeminiExtraction = z.infer<typeof ExtractionSchema> & { state?: string };

const EXTRACTION_PROMPT = `You are an expert AP specialist. Extract structured JSON from this invoice text. 
Return ONLY raw JSON. No markdown. No text before or after.
Fields: vendor_name, invoice_number, invoice_date (YYYY-MM-DD), po_number, total_amount (numeric), currency, due_date, confidence (0-1).

Invoice Text:
`;

/**
 * Universal Extraction Engine
 * Supports Gemini & NVIDIA NIM with automatic failover.
 */
export async function extractWithAI(text: string, cid: string = crypto.randomUUID()): Promise<any> {
  if (process.env.DEBUG_MOCK_AI === "true") {
    logger.info({ cid }, "SMART_MOCK AI Mode: Simulating high-fidelity extraction");
    
    // Parse text to identify vendor
    let vendor = "SuperStore";
    const textUpper = text.toUpperCase();
    if (textUpper.includes("G-EX") || textUpper.includes("GLOBEX")) {
      vendor = "GLOBEX";
    } else if (textUpper.includes("ACME")) {
      vendor = "ACME Corp";
    }

    // Extract PO
    let poNumber = null;
    const poMatch = text.match(/\b(US\d+AS\d+|CA-\d+-[A-Z\d]+|IN-\d+-[A-Z\d]+|MX-\d+-[A-Z\d]+|ES-\d+-[A-Z\d]+|ID-\d+-[A-Z\d]+|IT-\d+-[A-Z\d]+|CG-\d+-[A-Z\d]+|UP-\d+-[A-Z\d]+|PO-BM-\d+)\b/i) 
      || text.match(/\b([A-Z0-9-]{6,30})\b/);
    if (poMatch) poNumber = poMatch[1].toUpperCase();

    // Extract Amount
    let amount = null;
    const amountMatches = Array.from(text.matchAll(/\b([\d,]+\.\d{2})\b/g));
    if (amountMatches.length > 0) {
      // Prefer amount that is not part of date or invoice number
      amount = parseFloat(amountMatches[amountMatches.length - 1][1].replace(/,/g, ""));
    }

    // Extract Inv Number
    let invoiceNumber = null;
    const lines = text.split("\n").slice(0, 15);
    for (const line of lines) {
      const m = line.match(/\b([A-Z0-9-]{5,15})\b/);
      if (m && !/INVOICE|TOTAL|DATE|AMOUNT|VENDOR|PURCHASE|ORDER/i.test(m[1])) {
        invoiceNumber = m[1];
        break;
      }
    }

    // Extract Invoice Date
    let invoiceDate = null;
    const dateMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
    if (dateMatch) invoiceDate = dateMatch[1];

    return {
      data: {
        vendor_name: vendor,
        invoice_number: invoiceNumber,
        invoice_date: invoiceDate,
        po_number: poNumber,
        total_amount: amount,
        currency: "USD",
        confidence: 0.95
      },
      state: "VALID"
    };
  }

  return orchestrator.executeExtraction(text, async (ocrText, provider) => {
    const startTime = Date.now();
    
    if (provider === "gemini") {
      return runGemini(ocrText, startTime, cid);
    } else if (provider === "nvidia") {
      return runNvidia(ocrText, startTime, cid);
    }
    
    return { error: "NO_PROVIDER_AVAILABLE", state: "DEGRADED" };
  });
}

// Keeping the original name for backward compatibility in scripts
export const extractWithGemini = extractWithAI;

async function runGemini(text: string, startTime: number, cid: string) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return { error: "MISSING_API_KEY" };

  try {
    const { GoogleGenerativeAI } = await import("@google/generative-ai");
    const genAI = new GoogleGenerativeAI(apiKey);
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

    // Bulletproof 15-second timeout race to prevent indefinite hangs
    const result = await Promise.race([
      model.generateContent(EXTRACTION_PROMPT + text.slice(0, 8000)),
      new Promise<never>((_, reject) => 
        setTimeout(() => reject(new Error("Timeout after 15000ms")), 15000)
      )
    ]);
    const responseText = result.response.text();
    
    return parseAndValidate(responseText, startTime, "gemini");
  } catch (err: any) {
    const msg = err.message || "";
    if (msg.includes("429") || msg.includes("quota")) return { error: "QUOTA_EXHAUSTION", state: "DEGRADED" };
    if (msg.includes("Timeout")) return { error: "TIMEOUT", message: msg, state: "DEGRADED" };
    return { error: "API_ERROR", message: msg, state: "DEGRADED" };
  }
}

async function runNvidia(text: string, startTime: number, cid: string) {
  const apiKey = process.env.NVIDIA_API_KEY;
  if (!apiKey) return { error: "MISSING_NVIDIA_KEY" };

  try {
    const res = await axios.post(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      {
        model: "meta/llama-3.1-70b-instruct",
        messages: [{ role: "user", content: EXTRACTION_PROMPT + text.slice(0, 8000) }],
        temperature: 0.1,
        max_tokens: 1024,
      },
      {
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        timeout: 15000
      }
    );

    const responseText = res.data.choices[0].message.content;
    return parseAndValidate(responseText, startTime, "nvidia");
  } catch (err: any) {
    return { error: "API_ERROR", message: err.message };
  }
}

function parseAndValidate(responseText: string, startTime: number, provider: string) {
  try {
    let cleanText = responseText.trim();
    cleanText = cleanText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "").trim();
    const jsonMatch = cleanText.match(/\{[\s\S]*\}/);
    if (jsonMatch) cleanText = jsonMatch[0];
    
    const parsed = JSON.parse(cleanText);
    const validated = ExtractionSchema.safeParse(parsed);
    
    if (!validated.success) return { error: "SCHEMA_VALIDATION_FAILED" };

    return {
      data: validated.data,
      latencyMs: Date.now() - startTime,
      error: null,
      source: provider,
      state: "VALID"
    };
  } catch (e) {
    return { error: "MALFORMED_JSON", state: "DEGRADED" };
  }
}
