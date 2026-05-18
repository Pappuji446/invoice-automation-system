import axios from "axios";
import FormData from "form-data";
import fs from "fs";
import path from "path";
import { prisma } from "../src/lib/prisma";
import "dotenv/config";

const API_URL = "http://127.0.0.1:3001/api";
const EMAIL = "demo@brex.com";
const PASSWORD = "Valeron123!"; // Password from real_world_variance_test.ts

async function runBenchmark() {
  console.log("\n🚀 STARTING VALERON PILOT BENCHMARK");
  
  // 1. Auth & Setup
  console.log("🔐 Authenticating...");
  let token;
  try {
      const loginRes = await axios.post(`${API_URL}/auth/login`, { email: EMAIL, password: PASSWORD });
      token = loginRes.data.accessToken;
  } catch(e) {
      // Try alternative password if first fails
      try {
          const loginRes = await axios.post(`${API_URL}/auth/login`, { email: EMAIL, password: "password123" });
          token = loginRes.data.accessToken;
      } catch (err) {
         console.error("Auth failed");
         process.exit(1);
      }
  }

  const demoTenant = await prisma.tenant.findFirst({
    where: { users: { some: { email: EMAIL } } }
  });
  if (!demoTenant) throw new Error("Tenant not found");
  const tenantId = demoTenant.id;
  console.log(`📡 Linked to Tenant: ${tenantId}`);

  // 1b. Purge any old tenant invoices to prevent 409 duplicate conflicts
  console.log("🧹 Purging old tenant invoices to reset state...");
  await prisma.invoice.deleteMany({ where: { tenantId } });

  // 2. Load mappings & POs
  const mapping = JSON.parse(fs.readFileSync('invoice_to_po_mapping.json', 'utf8'));
  const pos = fs.readFileSync('po_registry.csv', 'utf8').split('\n').slice(1).filter(l => l.trim());
  
  console.log(`📦 Seeding ${pos.length} synthetic POs...`);
  for (const line of pos) {
    // format: poNumber,vendor,amount,date
    const match = line.match(/^([^,]+),"([^"]+)",([^,]+),([^,]+)$/);
    if (!match) continue;
    const [_, poNumber, vendor, amountStr, dateStr] = match;
    const amount = parseFloat(amountStr);
    
    await prisma.purchaseOrder.upsert({
      where: { tenantId_poNumber: { tenantId, poNumber } },
      update: { amount, vendor, date: new Date(dateStr) },
      create: { tenantId, poNumber, amount, vendor, date: new Date(dateStr) }
    });
  }

  // 3. Upload invoices
  const dir = path.join(process.cwd(), 'benchmark invoices');
  const files = fs.readdirSync(dir).filter(f => f.endsWith('.pdf'));
  const invoiceIds: string[] = [];
  
  console.log(`📤 Uploading ${files.length} benchmark invoices...`);
  for (const file of files) {
    const filePath = path.join(dir, file);
    const form = new FormData();
    form.append("file", fs.createReadStream(filePath), { filename: file, contentType: "application/pdf" });

    try {
      const uploadRes = await axios.post(`${API_URL}/invoices/upload`, form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${token}` }
      });
      invoiceIds.push(uploadRes.data.invoiceId);
      process.stdout.write("•");
    } catch (err: any) {
      process.stdout.write("x");
      console.error(`\nFailed to upload ${file}: ${err.message}`);
    }
    
    // Pace to avoid overwhelming queue/DB connections
    await new Promise(r => setTimeout(r, 2000));
  }
  
  console.log(`\n\n⏳ Uploads complete. Waiting for processing pipeline...`);
  
  let attempts = 0;
  let done = false;
  let testInvoices: any[] = [];
  
  while (attempts < 60 && !done) { // Up to 5 minutes
    await new Promise(r => setTimeout(r, 5000));
    testInvoices = await prisma.invoice.findMany({
      where: { id: { in: invoiceIds } }
    });
    
    const pending = testInvoices.filter(i => i.status === "PENDING" || i.status === "PROCESSING");
    if (pending.length === 0) {
      done = true;
    } else {
      process.stdout.write(`[${testInvoices.length - pending.length}/${invoiceIds.length}] `);
    }
    attempts++;
  }
  
  console.log("\n\n📊 BENCHMARK METRICS");
  console.log("=========================================");
  
  let valid = 0, review = 0, extractionFailures = 0, previewFailures = 0, degraded = 0, recovery = 0;
  let exactMatchesCorrect = 0, vendorAliasCorrect = 0, amountMismatchCorrect = 0, reviewTriggerCorrect = 0;
  
  testInvoices.forEach(inv => {
    if (inv.status === "VALID") valid++;
    if (inv.status === "REVIEW") review++;
    
    const cs = inv.confidenceScores as any;
    if (cs?.state === 'DEGRADED') degraded++;
    if (cs?.state === 'RECOVERY') recovery++;
    if (inv.reason?.includes('FAILED')) extractionFailures++;
    if (!inv.fileUrl) previewFailures++;
    
    // Validate mapping expectations
    let filename = inv.fileUrl ? path.basename(inv.fileUrl) : null;
    if (filename) {
       filename = decodeURIComponent(filename);
       // Strip off the timestamp prefix, e.g. "1779004369426-"
       filename = filename.replace(/^\d+-/, "");
    }
    
    const expected = filename ? mapping[filename] : null;
    if (expected) {
       if (expected.category === 'exact-match' && inv.status === 'VALID') exactMatchesCorrect++;
       if (expected.category === 'vendor-alias' && inv.status === 'VALID') vendorAliasCorrect++;
       if (expected.category === 'amount-mismatch' && inv.status === 'REVIEW') amountMismatchCorrect++;
       if (expected.category === 'review-trigger' && inv.status === 'REVIEW') reviewTriggerCorrect++;
    }
  });
  
  console.log(`Total Processed: ${testInvoices.length}`);
  console.log(`VALID: ${valid}`);
  console.log(`REVIEW: ${review}`);
  console.log(`Automation Rate: ${((valid / testInvoices.length) * 100).toFixed(1)}%`);
  console.log(`Extraction Failures: ${extractionFailures}`);
  console.log(`Preview/Render Failures: ${previewFailures}`);
  console.log(`Degraded AI Modes: ${degraded}`);
  console.log(`Recovery Modes: ${recovery}`);
  
  console.log("\n🧪 CLASSIFICATION VALIDATION");
  console.log("=========================================");
  const metadata = JSON.parse(fs.readFileSync('benchmark_metadata.json', 'utf8'));
  console.log(`Exact-Match Accuracy:    ${exactMatchesCorrect}/${metadata.categories.exactMatch} (${((exactMatchesCorrect/metadata.categories.exactMatch)*100).toFixed(0)}%)`);
  console.log(`Vendor Alias Handling:   ${vendorAliasCorrect}/${metadata.categories.vendorAlias} (${((vendorAliasCorrect/metadata.categories.vendorAlias)*100).toFixed(0)}%)`);
  console.log(`Amount Mismatch Catch:   ${amountMismatchCorrect}/${metadata.categories.amountMismatch} (${((amountMismatchCorrect/metadata.categories.amountMismatch)*100).toFixed(0)}%)`);
  console.log(`Review-Trigger Catch:    ${reviewTriggerCorrect}/${metadata.categories.reviewTrigger} (${((reviewTriggerCorrect/metadata.categories.reviewTrigger)*100).toFixed(0)}%)`);
  
  // Cleanup
  console.log("\n🧹 Cleaning up generated benchmark data disabled to preserve high-fidelity pilot state in DB.");
  // await prisma.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
}

runBenchmark().catch(console.error);
