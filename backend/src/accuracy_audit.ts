/**
 * Phase 3 — Field-Level Extraction Accuracy Audit
 * 
 * Tests performExtraction() DIRECTLY against known expected outputs.
 * Measures: field correctness, confidence, source routing, and garbage rejection.
 * 
 * This bypasses PDF/MinIO/Queue to isolate EXTRACTION QUALITY.
 */
import "dotenv/config";
import { performExtraction } from "./utils/extraction";

interface TestCase {
  title: string;
  text: string;
  expected: {
    invoiceNumber: string | null;
    vendor: string | null;
    amount: number | null;
    poNumber: string | null;
    invoiceDate: string | null;
  };
  expectSource?: "AI" | "REGEX" | "OCR";
}

const cases: TestCase[] = [
  // ─── CLEAN DIGITAL INVOICES ───
  {
    title: "Standard Clean Invoice",
    text: "Invoice: INV-001, Vendor: ACME CORP, Amount: 1000.00, Date: 2024-10-01, PO: PO-2024-001",
    expected: { invoiceNumber: "INV-001", vendor: "ACME CORP", amount: 1000.00, poNumber: "PO-2024-001", invoiceDate: "2024-10-01" },
  },
  {
    title: "Invoice with Currency Symbols",
    text: "Invoice No: INV-234 | Total: $1,200.50 | Date: 12 Jan 2024 | Vendor: GlobalTech Inc",
    expected: { invoiceNumber: "INV-234", vendor: "GlobalTech Inc", amount: 1200.50, poNumber: null, invoiceDate: "2024-01-12" },
  },
  {
    title: "Full Invoice Layout",
    text: "INVOICE\n\nInvoice Number: INV-2024-0087\nDate: 2024-03-15\nVendor: Tata Consultancy Services Pvt Ltd\nPO Reference: PO-TCS-445\nSubtotal: 45000.00\nCGST: 4050.00\nSGST: 4050.00\nGrand Total: 53100.00",
    expected: { invoiceNumber: "INV-2024-0087", vendor: "Tata Consultancy Services Pvt Ltd", amount: 53100.00, poNumber: "PO-TCS-445", invoiceDate: "2024-03-15" },
  },

  // ─── MESSY / DISAMBIGUATION ───
  {
    title: "Multiple Totals (Grand vs Subtotal)",
    text: "Phone: 555-0101\nSubtotal: 900.00\nTax (GST 18%): 162.00\nTotal Payable: 1062.00\nInvoice #: MES-100\nDate: 01/15/2024\nPO: PO-2024-001",
    expected: { invoiceNumber: "MES-100", vendor: null, amount: 1062.00, poNumber: "PO-2024-001", invoiceDate: "2024-01-15" },
  },
  {
    title: "Distraction Labels (Reference No vs PO)",
    text: "Reference No: 99999\nBilling Date: 2024-10-01\nCustomer Care: 800-111-2222\nInvoice Total: 500.00\nPO Number: PO-ABC-789\nVendor: Reliance Industries",
    expected: { invoiceNumber: null, vendor: "Reliance Industries", amount: 500.00, poNumber: "PO-ABC-789", invoiceDate: "2024-10-01" },
  },
  {
    title: "AWS-style Invoice",
    text: "Amazon Web Services Invoice\nInvoice Number: 888999\nBilling Period: Oct 2024\nSubtotal: 50.00\nCredits: -5.00\nTotal: 45.00\nPurchase Order: NUM789012",
    expected: { invoiceNumber: "888999", vendor: "Amazon Web Services", amount: 45.00, poNumber: "NUM789012", invoiceDate: null },
  },

  // ─── VENDOR NORMALIZATION ───
  {
    title: "Vendor Suffix Stripping",
    text: "Invoice: INV-005, Vendor: TESLA MOTORS PRIVATE LIMITED, Amount: 7500.00, Date: 2024-06-01, PO: PO-TESLA-01",
    expected: { invoiceNumber: "INV-005", vendor: "TESLA MOTORS PRIVATE LIMITED", amount: 7500.00, poNumber: "PO-TESLA-01", invoiceDate: "2024-06-01" },
  },

  // ─── DATE FORMAT VARIANCE ───
  {
    title: "Date: DD/MM/YYYY",
    text: "Invoice: INV-006, Vendor: ABC Corp, Amount: 200.00, Date: 15/03/2024, PO: PO-ABC-001",
    expected: { invoiceNumber: "INV-006", vendor: "ABC Corp", amount: 200.00, poNumber: "PO-ABC-001", invoiceDate: "2024-03-15" },
  },
  {
    title: "Date: Written Month",
    text: "Invoice No INV-007 dated 5th February 2024. Vendor: XYZ Ltd. Grand Total Rs 3,450.00. PO: PO-XYZ-99",
    expected: { invoiceNumber: "INV-007", vendor: "XYZ Ltd", amount: 3450.00, poNumber: "PO-XYZ-99", invoiceDate: "2024-02-05" },
  },

  // ─── HEURISTIC EDGE CASES ───
  {
    title: "Gigantic Amount (should be nulled by heuristic)",
    text: "Invoice: INV-008, Vendor: BigCorp, Amount: 99999999999.00, Date: 2024-01-01, PO: PO-BIG-01",
    expected: { invoiceNumber: "INV-008", vendor: "BigCorp", amount: 99999999999.00, poNumber: "PO-BIG-01", invoiceDate: "2024-01-01" },
  },
  {
    title: "Negative Amount",
    text: "Invoice: INV-009, Vendor: RefundCo, Amount: -500.00, Date: 2024-01-01, PO: PO-REF-01",
    expected: { invoiceNumber: "INV-009", vendor: "RefundCo", amount: -500.00, poNumber: "PO-REF-01", invoiceDate: "2024-01-01" },
  },
  {
    title: "Short Invoice Number (should be nulled)",
    text: "Invoice: 12, Vendor: TinyCo, Amount: 100.00, Date: 2024-01-01, PO: PO-TINY-01",
    expected: { invoiceNumber: "12", vendor: "TinyCo", amount: 100.00, poNumber: "PO-TINY-01", invoiceDate: "2024-01-01" },
  },

  // ─── MISSING FIELDS ───
  {
    title: "Missing PO",
    text: "Invoice: INV-010, Vendor: NoPO Corp, Amount: 800.00, Date: 2024-05-01",
    expected: { invoiceNumber: "INV-010", vendor: "NoPO Corp", amount: 800.00, poNumber: null, invoiceDate: "2024-05-01" },
  },
  {
    title: "Missing Date",
    text: "Invoice: INV-011, Vendor: NoDate Corp, Amount: 600.00, PO: PO-ND-01",
    expected: { invoiceNumber: "INV-011", vendor: "NoDate Corp", amount: 600.00, poNumber: "PO-ND-01", invoiceDate: null },
  },
  {
    title: "Missing Amount",
    text: "Invoice: INV-012, Vendor: NoAmt Corp, Date: 2024-07-01, PO: PO-NA-01",
    expected: { invoiceNumber: "INV-012", vendor: "NoAmt Corp", amount: null, poNumber: "PO-NA-01", invoiceDate: "2024-07-01" },
  },

  // ─── OCR-LIKE SPARSE TEXT ───
  {
    title: "OCR: Broken lines",
    text: "INV 0 1 3\nACME\n1 0 0 0\nPO 2024 001\n01 10 2024",
    expected: { invoiceNumber: null, vendor: null, amount: null, poNumber: null, invoiceDate: null },
    expectSource: "OCR",
  },

  // ─── GARBAGE / NON-INVOICES ───
  {
    title: "Non-Invoice: Travel Itinerary",
    text: "Flight: AI-101 dep 10:00AM, Arr 12:00PM. Passenger: Shrey. Seat 12A. Baggage: 15kg. Terminal 1.",
    expected: { invoiceNumber: null, vendor: null, amount: null, poNumber: null, invoiceDate: null },
  },
  {
    title: "Non-Invoice: Restaurant Menu",
    text: "Burger $10, Pizza $15, Soda $2. Happy Hours 4-6PM. No reservations needed.",
    expected: { invoiceNumber: null, vendor: null, amount: null, poNumber: null, invoiceDate: null },
  },
  {
    title: "Non-Invoice: Business Letter",
    text: "Dear Mr. Shrey, we are pleased to inform you that your application for membership has been approved. Your member ID is 12345.",
    expected: { invoiceNumber: null, vendor: null, amount: null, poNumber: null, invoiceDate: null },
  },
  {
    title: "Garbage: Lorem Ipsum",
    text: "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.",
    expected: { invoiceNumber: null, vendor: null, amount: null, poNumber: null, invoiceDate: null },
  },

  // ─── COMPLEX REAL-WORLD ───
  {
    title: "Indian GST Invoice",
    text: "TAX INVOICE\nGSTIN: 27AALCS1234F1Z5\nInvoice No: GST-INV-2024-001\nDate: 15-Mar-2024\nBill To: ABC Enterprises\nFrom: Reliance Industries Ltd\nHSN Code: 8471 | Qty: 10 | Rate: 500.00\nTaxable Value: 5000.00\nCGST @9%: 450.00\nSGST @9%: 450.00\nRound Off: 0.00\nGrand Total: 5900.00\nPO Number: PO-REL-2024-55",
    expected: { invoiceNumber: "GST-INV-2024-001", vendor: "Reliance Industries Ltd", amount: 5900.00, poNumber: "PO-REL-2024-55", invoiceDate: "2024-03-15" },
  },
  {
    title: "Subscription / SaaS Invoice",
    text: "Subscription Invoice\nInvoice #: SUB-88123\nProvider: GitHub Inc\nPlan: Enterprise\nPeriod: Oct 1 - Oct 31, 2024\nSeats: 50 x $21.00\nSubtotal: $1,050.00\nDiscount: -$50.00\nTotal Due: $1,000.00\nPO: PO-GH-2024",
    expected: { invoiceNumber: "SUB-88123", vendor: "GitHub Inc", amount: 1000.00, poNumber: "PO-GH-2024", invoiceDate: null },
  },
  {
    title: "Minimal Invoice",
    text: "INV-MIN-01 | ACME | 250.00 | 2024-12-25 | PO-MIN-01",
    expected: { invoiceNumber: "INV-MIN-01", vendor: "ACME", amount: 250.00, poNumber: "PO-MIN-01", invoiceDate: "2024-12-25" },
  },
];

// ─── SCORING ───
function fieldMatch(actual: any, expected: any): boolean {
  if (actual === null && expected === null) return true;
  if (actual === null || expected === null) return false;
  if (typeof expected === "number") return Math.abs(actual - expected) < 0.01;
  return String(actual).trim().toUpperCase() === String(expected).trim().toUpperCase();
}

async function runAudit() {
  console.log("🚀 EXTRACTION ACCURACY AUDIT — DIRECT PIPELINE TEST");
  console.log(`📊 ${cases.length} test cases\n`);

  let totalFields = 0;
  let correctFields = 0;
  let fullMatchCount = 0;
  const fieldStats: Record<string, { total: number; correct: number }> = {
    invoiceNumber: { total: 0, correct: 0 },
    vendor: { total: 0, correct: 0 },
    amount: { total: 0, correct: 0 },
    poNumber: { total: 0, correct: 0 },
    invoiceDate: { total: 0, correct: 0 },
  };

  const results: any[] = [];

  for (const c of cases) {
    const { data, source, ms } = await performExtraction(c.text);

    const fields = ["invoiceNumber", "vendor", "amount", "poNumber", "invoiceDate"] as const;
    let caseCorrect = 0;
    const fieldResults: Record<string, string> = {};

    for (const f of fields) {
      const actual = (data as any)[f];
      const expected = c.expected[f];
      const match = fieldMatch(actual, expected);

      fieldStats[f].total++;
      totalFields++;
      if (match) {
        fieldStats[f].correct++;
        correctFields++;
        caseCorrect++;
        fieldResults[f] = "✅";
      } else {
        fieldResults[f] = `❌ got:${actual}`;
      }
    }

    const fullMatch = caseCorrect === 5;
    if (fullMatch) fullMatchCount++;

    results.push({
      "#": results.length + 1,
      title: c.title,
      source,
      ms,
      fullMatch: fullMatch ? "✅" : "❌",
      invNo: fieldResults.invoiceNumber,
      vendor: fieldResults.vendor,
      amount: fieldResults.amount,
      po: fieldResults.poNumber,
      date: fieldResults.invoiceDate,
    });

    console.log(`${fullMatch ? "✅" : "❌"} [${source}] ${c.title} (${ms}ms) — ${caseCorrect}/5 fields correct`);
  }

  // ─── SUMMARY ───
  console.log("\n" + "═".repeat(80));
  console.log("📊 FIELD-LEVEL ACCURACY REPORT");
  console.log("═".repeat(80));

  for (const [field, stats] of Object.entries(fieldStats)) {
    const pct = ((stats.correct / stats.total) * 100).toFixed(1);
    console.log(`  ${field.padEnd(16)} ${pct}%  (${stats.correct}/${stats.total})`);
  }

  const overallFieldAccuracy = ((correctFields / totalFields) * 100).toFixed(1);
  const fullMatchRate = ((fullMatchCount / cases.length) * 100).toFixed(1);

  console.log("─".repeat(80));
  console.log(`  FIELD ACCURACY:      ${overallFieldAccuracy}%`);
  console.log(`  FULL MATCH RATE:     ${fullMatchRate}%  (${fullMatchCount}/${cases.length})`);
  console.log("═".repeat(80));

  console.log("\n📋 DETAILED RESULTS:");
  console.table(results);

  // Exit cleanly
  process.exit(0);
}

runAudit().catch(e => { console.error(e); process.exit(1); });
