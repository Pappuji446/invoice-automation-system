import axios from "axios";
import FormData from "form-data";
import { prisma } from "../lib/prisma";
import fs from "fs";
import path from "path";
import "dotenv/config";

const API_URL = "http://localhost:3001/api";
const EMAIL = "demo@brex.com";
const PASSWORD = "Valeron123!";

async function runEnterpriseStress(count: number = 1000, concurrency: number = 25) {
  console.log(`\n🔥 STARTING ENTERPRISE MEGA-STRESS TEST [n=${count}, concurrent=${concurrency}]`);
  
  const loginRes = await axios.post(`${API_URL}/auth/login`, { email: EMAIL, password: PASSWORD });
  const token = loginRes.data.accessToken;

  console.log("🧹 Cleaning up old stress data...");
  await prisma.invoice.deleteMany({ where: { invoiceNumber: { startsWith: "STRESS-" } } });
  await prisma.auditLog.deleteMany({ where: { action: "UPLOADED", metadata: { path: ["filename"], string_contains: "STRESS-" } } });

  const testPdfPath = path.join(__dirname, "../../scratch/stress_template.pdf");
  if (!fs.existsSync(testPdfPath)) {
    const { PDFDocument } = require("pdf-lib");
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage([600, 800]).drawText("STRESS TEST INVOICE");
    fs.writeFileSync(testPdfPath, await pdfDoc.save());
  }
  const pdfBuffer = fs.readFileSync(testPdfPath);

  let successCount = 0;
  let failCount = 0;
  const startTime = Date.now();
  const stressIds: string[] = [];

  const uploadOne = async (id: number) => {
    const nonce = Buffer.from(`NONCE-${id}-${Math.random()}`);
    const uniqueBuffer = Buffer.concat([pdfBuffer, nonce]);
    const form = new FormData();
    form.append("file", uniqueBuffer, { filename: `STRESS-${id}.pdf`, contentType: "application/pdf" });
    
    try {
      const res = await axios.post(`${API_URL}/invoices/upload`, form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${token}` },
        timeout: 20000
      });
      stressIds.push(res.data.invoiceId);
      successCount++;
    } catch (err: any) {
      failCount++;
    }
  };

  for (let i = 0; i < count; i += concurrency) {
    const chunk = Array.from({ length: Math.min(concurrency, count - i) }, (_, j) => uploadOne(i + j));
    await Promise.all(chunk);
    const rate = (successCount / ((Date.now() - startTime) / 1000)).toFixed(2);
    process.stdout.write(`\r🚀 Progress: ${i + chunk.length}/${count} | Success: ${successCount} | Fails: ${failCount} | Rate: ${rate} req/s`);
  }

  console.log(`\n\n✅ Load Phase Complete. Monitoring drain...`);

  const monitor = setInterval(async () => {
    const counts = await prisma.invoice.groupBy({
        by: ['status'],
        where: { id: { in: stressIds } },
        _count: true
    });
    
    const totalProcessed = counts.filter((c: any) => c.status !== 'PENDING' && c.status !== 'PROCESSING').reduce((acc: any, c: any) => acc + (c as any)._count, 0);
    const pending = counts.find((c: any) => c.status === 'PENDING')?._count || 0;
    const processing = counts.find((c: any) => c.status === 'PROCESSING')?._count || 0;

    process.stdout.write(`\r📊 Queue: ${pending} Pending | ${processing} Processing | ${totalProcessed} Done`);
    
    if (totalProcessed >= successCount && successCount > 0) {
      clearInterval(monitor);
      console.log(`\n\n✨ STRESS TEST COMPLETE`);
      process.exit(0);
    }
  }, 2000);
}

runEnterpriseStress(1000, 25);
