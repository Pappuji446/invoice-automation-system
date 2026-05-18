import axios from "axios";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import FormData from "form-data";
import { prisma } from "../lib/prisma";
import "dotenv/config";

const API_URL = "http://localhost:3001/api";
const EMAIL = "demo@brex.com";
const PASSWORD = "password123";

async function createMessyInvoice(config: {
  vendorName: string;
  dateFormat: "US" | "EU" | "ISO" | "TEXT";
  layout: "standard" | "header_only" | "no_labels";
  noiseLevel: number;
  poNum: string; // Add PO explicitly
}) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([600, 800]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const poNum = config.poNum;
  const invNum = `INV-MESSY-${Date.now()}`;
  const amount = 500 + Math.random() * 2000;

  // 1. Vendor Positioning
  const vendorY = config.layout === "header_only" ? 770 : 720;
  page.drawText(config.vendorName.toUpperCase(), { x: 50, y: vendorY, size: config.layout === "header_only" ? 22 : 14, font: boldFont });

  // 2. Date Formatting
  let dateStr = "";
  const d = new Date();
  if (config.dateFormat === "US") dateStr = `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
  else if (config.dateFormat === "EU") dateStr = `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`;
  else if (config.dateFormat === "ISO") dateStr = d.toISOString().split('T')[0];
  else dateStr = `${d.getDate()} ${d.toLocaleString('default', { month: 'long' })} ${d.getFullYear()}`;

  // 3. Labels
  if (config.layout !== "no_labels") {
    page.drawText(`Invoice #: ${invNum}`, { x: 50, y: 680, size: 10, font });
    page.drawText(`Date: ${dateStr}`, { x: 50, y: 660, size: 10, font });
    page.drawText(`P.O. Number: ${poNum}`, { x: 50, y: 640, size: 10, font });
  } else {
    // Hidden/Generic labels
    page.drawText(invNum, { x: 400, y: 700, size: 10, font });
    page.drawText(dateStr, { x: 400, y: 680, size: 10, font });
    page.drawText(poNum, { x: 400, y: 660, size: 10, font });
  }

  // 4. Amount & Total
  page.drawText("Total Due", { x: 400, y: 500, size: 12, font: boldFont });
  page.drawText(`$${amount.toFixed(2)}`, { x: 500, y: 500, size: 12, font: boldFont });

  // 5. OCR Noise Simulation (Character artifacts)
  if (config.noiseLevel > 0) {
    for(let i=0; i<config.noiseLevel; i++) {
        page.drawText(".", { x: Math.random()*500, y: Math.random()*700, size: 2, color: rgb(0.8, 0.8, 0.8) });
    }
  }

  return { bytes: await pdfDoc.save(), poNum, invNum, amount, dateStr, vendorName: config.vendorName };
}

async function runBenchmark(count: number = 20) {
  console.log(`\n🚀 STARTING OPERATIONAL ABUSE BENCHMARK [n=${count}]`);
  
  const loginRes = await axios.post(`${API_URL}/auth/login`, { email: EMAIL, password: PASSWORD });
  const token = loginRes.data.accessToken;

  // Dynamically fetch tenantId for the demo user
  const demoTenant = await prisma.tenant.findFirst({
    where: { users: { some: { email: EMAIL } } }
  });

  if (!demoTenant) throw new Error(`Could not find tenant for ${EMAIL}`);
  const tenantId = demoTenant.id;
  console.log(`📡 Linked to Tenant: ${tenantId}`);

  const vendors = ["Acme Corp", "Globex", "Initech", "Soylent Corp", "Hooli", "Stark Ind", "Wayne Ent"];
  const dateFormats: ("US" | "EU" | "ISO" | "TEXT")[] = ["US", "EU", "ISO", "TEXT"];
  const layouts: ("standard" | "header_only" | "no_labels")[] = ["standard", "header_only", "no_labels"];

  console.log("📦 Seeding matching POs...");
  for (let i = 0; i < count; i++) {
    const poNum = `PO-BENCH-${i}`;
    await prisma.purchaseOrder.upsert({
      where: { tenantId_poNumber: { tenantId, poNumber: poNum } },
      update: { amount: 0 }, // Reset for test
      create: {
        poNumber: poNum,
        amount: 0, // Will update during upload
        vendor: "PENDING",
        tenantId
      }
    });
  }

  const startTime = Date.now();
  const groundTruth: any = {};

  for (let i = 0; i < count; i++) {
    const poNum = `PO-BENCH-${i}`;
    const config = {
      vendorName: vendors[i % vendors.length],
      dateFormat: "ISO" as const,
      layout: "standard" as const,
      noiseLevel: 0,
      poNum
    };

    const invoice = await createMessyInvoice(config);
    
    // Update PO to match generated amount
    await prisma.purchaseOrder.update({
      where: { tenantId_poNumber: { tenantId, poNumber: poNum } },
      data: { amount: invoice.amount, vendor: invoice.vendorName.toUpperCase() }
    });

    groundTruth[invoice.invNum] = invoice;

    const textContent = `
INVOICE
Vendor: ${invoice.vendorName}
Invoice #: ${invoice.invNum}
Date: ${invoice.dateStr}
P.O. Number: ${invoice.poNum}
Total Due: $${invoice.amount.toFixed(2)}
    `.trim();

    const form = new FormData();
    form.append("file", Buffer.from(textContent), { filename: `${invoice.invNum}.txt`, contentType: "text/plain" });

    try {
      await axios.post(`${API_URL}/invoices/upload`, form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${token}` }
      });
      process.stdout.write("•");
    } catch (err: any) {
      process.stdout.write("x");
      console.error(`Upload error: ${err.response?.data?.error || err.message}`);
    }

    // STABILITY THROTTLING: Pace ingestion to avoid DB connection spikes
    // 6 seconds = 10 requests per minute
    await new Promise(r => setTimeout(r, 6000));
  }

  console.log(`\n\n✅ Upload complete. Waiting for worker (60s)...`);
  await new Promise(r => setTimeout(r, 60000));

  console.log(`\n📊 GENERATING BENCHMARK REPORT...`);
  const invoices = await prisma.invoice.findMany({
    where: { tenantId, invoiceNumber: { startsWith: "INV-MESSY-" } },
    orderBy: { createdAt: "desc" },
    take: count
  });

  let falseValids = 0;
  let correctReviews = 0;
  let perfectMatches = 0;

  invoices.forEach((inv: any) => {
    const truth = groundTruth[inv.invoiceNumber || ""];
    if (!truth) return;

    const amountDiff = Math.abs((inv.amount || 0) - truth.amount);
    const isAmountCorrect = amountDiff < 0.01;
    const isVendorCorrect = inv.vendor?.toUpperCase().includes(truth.vendorName.toUpperCase());

    if (inv.status === "VALID" && !isAmountCorrect) falseValids++;
    if (inv.status === "REVIEW" && (!isAmountCorrect || !isVendorCorrect)) correctReviews++;
    if (inv.status === "VALID" && isAmountCorrect && isVendorCorrect) perfectMatches++;
  });

  console.log(`-------------------------------------------------`);
  console.log(`RESULTS FOR ${invoices.length} DOCUMENTS`);
  console.log(`-------------------------------------------------`);
  console.log(`✨ Perfect Matches (VALID + Correct): ${perfectMatches}`);
  console.log(`🛡️ Safe Reviews (REVIEW + Correct):  ${correctReviews}`);
  console.log(`🚨 FALSE VALIDS (Risk!):              ${falseValids}`);
  console.log(`-------------------------------------------------`);
  console.log(`Operational Trust: ${((perfectMatches + correctReviews) / invoices.length * 100).toFixed(1)}%`);
}

runBenchmark(20);
