const fs = require("fs");
const axios = require("axios");
const FormData = require("form-data");
const path = require("path");
const http = require("http");
const https = require("https");
const { PDFDocument, StandardFonts } = require("pdf-lib");

const datasetPath = path.join(__dirname, "../src/scripts/dataset.json");
const data = JSON.parse(fs.readFileSync(datasetPath)).slice(0, 5); // Just first 5

const BASE_URL = "http://localhost:3001/api";
const UPLOAD_API = `${BASE_URL}/invoices/upload`;
const BYPASS_SECRET = "internal-test-secret-123";

const api = axios.create({ timeout: 60000 });

async function pollResult(invoiceId) {
    for (let attempt = 0; attempt < 60; attempt++) {
        const res = await api.get(`${BASE_URL}/invoices/${invoiceId}`, {
            headers: { "x-internal-bypass": BYPASS_SECRET, "x-tenant-id": "demo@brex" }
        });
        if (res.data.status !== "PENDING" && res.data.status !== "PROCESSING") return res.data;
        await new Promise(r => setTimeout(r, 2000));
    }
    throw new Error("Timeout");
}

async function run() {
    console.log(`Starting MINI bulk test run on ${data.length} entries...`);
    for (const [i, { invoice, shouldBeValid }] of data.entries()) {
        const form = new FormData();
        const invoiceContent = `
INVOICE
---------------------------
Vendor Name: ${invoice.vendor}
Invoice Number: ${invoice.invoiceNumber}
Invoice Date: 2026-05-01
Amount Due: USD ${invoice.totalAmount}
Purchase Order: ${invoice.poNumber || "NONE"}
---------------------------
Thank you for your business!
        `.trim();
        
        const pdfDoc = await PDFDocument.create();
        const page = pdfDoc.addPage([612, 792]);
        const lines = invoiceContent.split("\n");
        let y = 700;
        for (const line of lines) {
            page.drawText(line, { x: 50, y, size: 12 });
            y -= 15;
        }
        const pdfBytes = await pdfDoc.save();

        form.append("file", Buffer.from(pdfBytes), { filename: `test_${i}.pdf`, contentType: "application/pdf" });

        console.log(`[${i}] Uploading ${invoice.invoiceNumber}...`);
        const uploadRes = await api.post(UPLOAD_API, form, {
            headers: { ...form.getHeaders(), "x-internal-bypass": BYPASS_SECRET, "x-tenant-id": "demo@brex" }
        });
        const invoiceId = uploadRes.data.invoiceId || uploadRes.data.id;
        const result = await pollResult(invoiceId);
        console.log(`[${i}] Status: ${result.status} | Expected: ${shouldBeValid ? 'VALID' : 'REVIEW'} | ${result.reason || ""}`);
    }
}

run().catch(console.error);
