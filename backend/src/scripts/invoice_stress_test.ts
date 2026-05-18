import axios from "axios";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import FormData from "form-data";

async function createInvoicePdf(poNumber: string, invoiceNumber: string, amount: number) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([600, 800]);
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const regularFont = await pdfDoc.embedFont(StandardFonts.Helvetica);

  page.drawText("VALERON OPERATIONAL SERVICES", { x: 50, y: 750, size: 20, font });
  page.drawText("INVOICE", { x: 50, y: 720, size: 24, font });
  
  page.drawText(`Invoice Number: ${invoiceNumber}`, { x: 50, y: 680, size: 12, font: regularFont });
  page.drawText(`Date: ${new Date().toLocaleDateString()}`, { x: 50, y: 660, size: 12, font: regularFont });
  page.drawText(`Purchase Order: ${poNumber}`, { x: 50, y: 640, size: 12, font: regularFont });

  page.drawText("Description", { x: 50, y: 580, size: 12, font });
  page.drawText("Amount", { x: 500, y: 580, size: 12, font });
  page.drawLine({ start: { x: 50, y: 575 }, end: { x: 550, y: 575 }, thickness: 1, color: rgb(0, 0, 0) });

  page.drawText("Professional Services - Infrastructure Audit", { x: 50, y: 550, size: 11, font: regularFont });
  page.drawText(`$${amount.toFixed(2)}`, { x: 500, y: 550, size: 11, font: regularFont });

  page.drawLine({ start: { x: 50, y: 500 }, end: { x: 550, y: 500 }, thickness: 1, color: rgb(0, 0, 0) });
  page.drawText("TOTAL DUE:", { x: 400, y: 480, size: 14, font });
  page.drawText(`$${amount.toFixed(2)}`, { x: 500, y: 480, size: 14, font });

  return await pdfDoc.save();
}

async function runStressTest() {
  const API_URL = "http://localhost:3001/api";
  const EMAIL = "demo@brex.com";
  const PASSWORD = "Valeron123!";
  const CONCURRENCY = 50;

  console.log(`=== VALERON HIGH-FIDELITY INVOICE SIMULATOR ===`);
  console.log(`Generating and Uploading ${CONCURRENCY} Realistic Invoices...`);

  try {
    const loginRes = await axios.post(`${API_URL}/auth/login`, { email: EMAIL, password: PASSWORD });
    const token = loginRes.data.accessToken;

    const startTime = Date.now();
    const uploadPromises = Array.from({ length: CONCURRENCY }).map(async (_, i) => {
      const poRef = `PO-STRESS-${i}`;
      const invNum = `INV-STR-${i}-${Date.now()}`;
      const amount = 1000 + Math.random() * 5000;

      const pdfBytes = await createInvoicePdf(poRef, invNum, amount);
      const form = new FormData();
      form.append("file", Buffer.from(pdfBytes), {
        filename: `${invNum}.pdf`,
        contentType: "application/pdf"
      });

      return axios.post(`${API_URL}/invoices/upload`, form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${token}` }
      }).then(() => {
        if ((i + 1) % 10 === 0) console.log(`✓ Uploaded ${i + 1}/${CONCURRENCY} [Match: ${poRef}]`);
      }).catch(err => {
        console.error(`✗ Upload ${i + 1} failed:`, err.response?.data?.error || err.message);
      });
    });

    await Promise.all(uploadPromises);
    const duration = (Date.now() - startTime) / 1000;
    console.log(`\n=== SIMULATION COMPLETE ===`);
    console.log(`Velocity: ${(CONCURRENCY / duration).toFixed(2)} invoices/sec`);
    console.log(`Docs: High-Fidelity PDF with embedded PO-STRESS keys.`);

  } catch (err: any) {
    console.error("SIMULATOR CRITICAL ERROR:", err.message);
  }
}

runStressTest();
