import { PDFDocument, rgb, StandardFonts } from 'pdf-lib';
import axios from 'axios';
import fs from 'fs';
import path from 'path';
import FormData from 'form-data';
import 'dotenv/config';

const API_URL = process.env.API_URL || 'http://localhost:3001';
const DATASET_PATH = path.join(__dirname, 'accuracy_dataset.json');
const BYPASS_SECRET = process.env.INTERNAL_BYPASS_SECRET || 'internal-test-secret-123';
const TENANT_ID = 'demo@brex';

async function createInvoicePDF(invoiceData: any) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([600, 400]);
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const boldFont = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  page.drawText('INVOICE', { x: 50, y: 350, size: 30, font: boldFont });
  page.drawText(`Vendor: ${invoiceData.vendor}`, { x: 50, y: 300, size: 15, font });
  page.drawText(`Invoice Number: ${invoiceData.invoiceNumber}`, { x: 50, y: 275, size: 15, font });
  page.drawText(`PO Number: ${invoiceData.poNumber || 'N/A'}`, { x: 50, y: 250, size: 15, font });
  page.drawText(`Date: ${new Date().toISOString().split('T')[0]}`, { x: 50, y: 225, size: 15, font });
  page.drawText(`Total Amount: $${invoiceData.totalAmount.toFixed(2)}`, { x: 50, y: 180, size: 20, font: boldFont, color: rgb(0, 0, 0) });

  return await pdfDoc.save();
}

async function run() {
  const dataset = JSON.parse(fs.readFileSync(DATASET_PATH, 'utf8'));
  console.log(`Starting Accuracy Test Run on ${dataset.length} entries...`);

  const results = [];

  for (const entry of dataset) {
    console.log(`\n[Test Case] ${entry.invoice.invoiceNumber} - ${entry.reason}`);
    
    // 1. Generate PDF
    const pdfBytes = await createInvoicePDF(entry.invoice);
    const tempPath = path.join(__dirname, `temp_${entry.invoice.invoiceNumber}.pdf`);
    fs.writeFileSync(tempPath, pdfBytes);

    try {
      // 2. Upload to API
      const form = new FormData();
      form.append('file', fs.createReadStream(tempPath));

      console.log(`Uploading to ${API_URL}/api/invoices/upload...`);
      const uploadRes = await axios.post(`${API_URL}/api/invoices/upload`, form, {
        headers: {
          ...form.getHeaders(),
          'x-internal-bypass': BYPASS_SECRET,
          'x-tenant-id': TENANT_ID
        },
      });

      const invoiceId = uploadRes.data.invoiceId;
      console.log(`Uploaded! ID: ${invoiceId}. Waiting for processing...`);

      // 3. Poll for result
      let status = 'PENDING';
      let decision: any = null;
      let attempts = 0;

      while (attempts < 30) { // Increased timeout
        await new Promise(r => setTimeout(r, 2000));
        const checkRes = await axios.get(`${API_URL}/api/invoices/${invoiceId}`, {
          headers: {
            'x-internal-bypass': BYPASS_SECRET,
            'x-tenant-id': TENANT_ID
          }
        });
        status = checkRes.data.status;
        decision = {
            reason: checkRes.data.reason,
            explanation: checkRes.data.decisionReason
        };

        if (status !== 'PENDING' && status !== 'PROCESSING') break;
        attempts++;
      }

      const match = status === entry.expected;
      console.log(`Result: ${status} | Expected: ${entry.expected} | ${match ? '✅' : '❌'}`);
      if (!match) {
          console.log(`Reason for mismatch: ${decision?.reason || 'Unknown'}`);
          console.log(`Explanation: ${decision?.explanation || 'No explanation'}`);
      }

      results.push({ ...entry, actual: status, match });

    } catch (error: any) {
      const msg = error.response?.data?.message || error.response?.data?.error || error.message;
      console.error(`Error processing ${entry.invoice.invoiceNumber}:`, msg);
    } finally {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    }
  }

  const passed = results.filter(r => r.match).length;
  console.log(`\nAccuracy Test Summary:`);
  console.log(`Passed: ${passed}/${results.length} (${((passed/results.length)*100).toFixed(1)}%)`);
}

run().catch(console.error);
