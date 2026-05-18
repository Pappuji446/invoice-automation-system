import axios from "axios";
import FormData from "form-data";
import { prisma } from "../lib/prisma";
import fs from "fs";
import path from "path";
import "dotenv/config";

const API_URL = "http://localhost:3001/api";
const EMAIL = "demo@brex.com";
const PASSWORD = "Valeron123!";

/**
 * Endurance Test Controller
 * Simulates a continuous 12-48h workload to monitor for leaks and drift.
 */
async function runEndurance(durationHours: number = 24, intervalSeconds: number = 60) {
  console.log(`\n⏳ STARTING ENDURANCE TEST [Duration: ${durationHours}h, Interval: ${intervalSeconds}s]`);
  
  const loginRes = await axios.post(`${API_URL}/auth/login`, { email: EMAIL, password: PASSWORD });
  const token = loginRes.data.accessToken;

  const testPdfPath = path.join(__dirname, "../../scratch/endurance_template.pdf");
  if (!fs.existsSync(testPdfPath)) {
    const { PDFDocument } = require("pdf-lib");
    const pdfDoc = await PDFDocument.create();
    pdfDoc.addPage([600, 800]).drawText("ENDURANCE TEST INVOICE");
    fs.writeFileSync(testPdfPath, await pdfDoc.save());
  }
  const pdfBuffer = fs.readFileSync(testPdfPath);

  const startTime = Date.now();
  const endTime = startTime + (durationHours * 3600 * 1000);
  let uploadCount = 0;

  const timer = setInterval(async () => {
    if (Date.now() > endTime) {
      clearInterval(timer);
      console.log("\n✅ ENDURANCE TEST PERIOD COMPLETE");
      process.exit(0);
    }

    const nonce = Buffer.from(`ENDURANCE-${uploadCount}-${Date.now()}`);
    const uniqueBuffer = Buffer.concat([pdfBuffer, nonce]);
    const form = new FormData();
    form.append("file", uniqueBuffer, { filename: `ENDURANCE-${uploadCount}.pdf`, contentType: "application/pdf" });

    try {
      await axios.post(`${API_URL}/invoices/upload`, form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${token}` },
        timeout: 10000
      });
      uploadCount++;
      
      const elapsed = (Date.now() - startTime) / 1000;
      process.stdout.write(`\r🕒 Elapsed: ${(elapsed / 3600).toFixed(2)}h | Uploads: ${uploadCount} | Active Run...`);
      
      // Periodically check worker health
      if (uploadCount % 10 === 0) {
        const stats = await prisma.invoice.groupBy({
          by: ['status'],
          where: { invoiceNumber: { startsWith: 'ENDURANCE-' } },
          _count: true
        });
        // console.log("\n📊 Intermediate Status:", JSON.stringify(stats));
      }

    } catch (err: any) {
      console.error(`\n🚨 Endurance upload failed at count ${uploadCount}: ${err.message}`);
    }
  }, intervalSeconds * 1000);
}

// Default to a 24h simulation if run directly
runEndurance(24, 60);
