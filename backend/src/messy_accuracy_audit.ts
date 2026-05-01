import "dotenv/config";
import { performExtraction } from "./utils/extraction";

interface MessyTestCase {
  title: string;
  text: string;
  expected: {
    vendor: string | null;
    amount: number | null;
    poNumber: string | null;
  };
}

const messyCases: MessyTestCase[] = [
  {
    title: "Broken Word Spacing",
    text: "V e n d o r : G L O B A L S U P P L I E S\nT O T A L : $ 2 0 0 1 . 0 0\nP O : P O - Q A - 1 2 3",
    expected: { vendor: "GLOBAL SUPPLIES", amount: 2001.00, poNumber: "POQA123" }
  },
  {
    title: "Random Noise Injection",
    text: "INVOICE #992\n!!! @@@ ###\nVendor: TECH CORP\nTotal: 150.00\nPO: PO-992\n%%% &&& ***",
    expected: { vendor: "TECH CORP", amount: 150.00, poNumber: "PO992" }
  },
  {
    title: "Table Layout Scramble",
    text: "ITEM | QTY | PRICE\nBolt | 10 | 5.00\nNut | 20 | 2.50\n----------------\nGRAND TOTAL 100.00\nVendor: Hardware Express\nPO Ref: PO-HE-100",
    expected: { vendor: "Hardware Express", amount: 100.00, poNumber: "POHE100" }
  },
  {
    title: "Multi-Total Disambiguation",
    text: "Subtotal: 100.00\nTax: 10.00\nShipping: 5.00\nAmount Due: 115.00\nVendor: Logistics Pro\nPO: PO-LP-115",
    expected: { vendor: "Logistics Pro", amount: 115.00, poNumber: "POLP115" }
  }
];

async function runMessyAudit() {
  console.log("🚀 MESSY EXTRACTION ACCURACY AUDIT");
  console.log(`📊 Testing ${messyCases.length} high-noise scenarios\n`);

  for (const c of messyCases) {
    const { data, source, ms } = await performExtraction(c.text);
    
    const vMatch = String(data.vendor).toUpperCase().includes(String(c.expected.vendor).toUpperCase());
    const aMatch = Math.abs((data.amount || 0) - (c.expected.amount || 0)) < 1;
    
    console.log(`${vMatch && aMatch ? "✅" : "❌"} [${source}] ${c.title} (${ms}ms)`);
    console.log(`   - Vendor: ${vMatch ? "✅" : "❌ got: " + data.vendor}`);
    console.log(`   - Amount: ${aMatch ? "✅" : "❌ got: " + data.amount}`);
    console.log(`   - PO:     ${data.poNumber ? "✅" : "❌"}`);
    console.log('-----------------------------------');
  }
}

runMessyAudit().catch(console.error);
