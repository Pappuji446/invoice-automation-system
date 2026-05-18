import { extractWithGemini } from "../utils/geminiExtraction";
import * as dotenv from "dotenv";
dotenv.config();

const sampleText = `
VALERON OPERATIONAL
123 Enterprise Way
Suite 100
Cityville, ST 12345

INVOICE
Invoice Number: INV-STR-99
Date: 2026-05-09
Purchase Order: PO-STRESS-42

Line Items:
1. Server Rack - $1,500.00
2. Network Switch - $500.00

Total Amount Due: 2000.00
USD
`;

async function run() {
  console.log("=== STANDALONE GEMINI TEST ===");
  console.log("Sending text length:", sampleText.length);
  
  if (!process.env.GEMINI_API_KEY) {
    console.error("Missing GEMINI_API_KEY");
    return;
  }

  const result = await extractWithGemini(sampleText, "debug-test-1");
  console.log("\n=== GEMINI RESPONSE ===");
  console.log(JSON.stringify(result, null, 2));
}

run().catch(console.error);
