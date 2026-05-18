import axios from "axios";
import FormData from "form-data";
import fs from "fs";
import path from "path";
import "dotenv/config";

const API_URL = "http://127.0.0.1:3001/api";
const EMAIL = "demo@brex.com";
const PASSWORD = "Valeron123!";

const IMAGES = [
  { name: "Blurry Mobile", path: "C:/Users/Shrey/.gemini/antigravity/brain/935396ca-a05c-48c0-ae6e-f09451a5df2b/blurry_mobile_invoice_mockup_1778354198734.png" },
  { name: "Skewed Scan", path: "C:/Users/Shrey/.gemini/antigravity/brain/935396ca-a05c-48c0-ae6e-f09451a5df2b/rotated_skewed_scan_mockup_1778354506864.png" },
  { name: "Handwritten Notes", path: "C:/Users/Shrey/.gemini/antigravity/brain/935396ca-a05c-48c0-ae6e-f09451a5df2b/handwritten_note_invoice_mockup_1778354650299.png" },
  { name: "Low-Quality Fax", path: "C:/Users/Shrey/.gemini/antigravity/brain/935396ca-a05c-48c0-ae6e-f09451a5df2b/low_quality_fax_invoice_mockup_1778354792470.png" }
];

async function runVarianceTest() {
  console.log("\n📸 STARTING REAL-WORLD VARIANCE TEST");
  
  const loginRes = await axios.post(`${API_URL}/auth/login`, { email: EMAIL, password: PASSWORD });
  const token = loginRes.data.accessToken;

  const results: any[] = [];

  for (const img of IMAGES) {
    if (!fs.existsSync(img.path)) {
      console.warn(`⚠️ Skipping ${img.name}: File not found at ${img.path}`);
      continue;
    }

    console.log(`\n📤 Uploading ${img.name}...`);
    const buffer = fs.readFileSync(img.path);
    const form = new FormData();
    form.append("file", buffer, { filename: path.basename(img.path), contentType: "image/png" });

    try {
      const uploadRes = await axios.post(`${API_URL}/invoices/upload?sync=true`, form, {
        headers: { ...form.getHeaders(), Authorization: `Bearer ${token}` }
      });
      const invoiceId = uploadRes.data.invoiceId;
      console.log(`✅ ${img.name} Enqueued (ID: ${invoiceId})`);
      results.push({ name: img.name, id: invoiceId });
    } catch (err: any) {
      console.error(`❌ ${img.name} Upload Failed: ${err.message}`);
      if (err.response) console.log("   Server Response:", JSON.stringify(err.response.data));
    }
  }

  console.log("\n📡 Waiting for extraction results (approx 60s)...");
  
  const monitor = setInterval(async () => {
    try {
      const { data: invoices } = await axios.get(`${API_URL}/invoices`, {
        headers: { Authorization: `Bearer ${token}` }
      });

      const testInvoices = invoices.filter((i: any) => results.some(r => r.id === i.id));
      const allDone = testInvoices.length === results.length && testInvoices.every((i: any) => i.status !== "PENDING" && i.status !== "PROCESSING");

      if (allDone) {
        clearInterval(monitor);
        console.log("\n🎯 VARIANCE TEST COMPLETE\n");
        console.log("=================================================================================");
        console.log("| DOCUMENT TYPE       | STATUS   | SOURCE            | REASON                   |");
        console.log("=================================================================================");
        for (const res of results) {
          const inv = testInvoices.find((i: any) => i.id === res.id);
          if (!inv) continue;
          const status = (inv.status || "???").padEnd(8);
          const source = (inv.extractionSource || "UNKNOWN").padEnd(17);
          const reason = (inv.reason || inv.decisionReason || "N/A").slice(0, 24).padEnd(24);
          console.log(`| ${res.name.padEnd(19)} | ${status} | ${source} | ${reason} |`);
        }
        console.log("=================================================================================\n");
        process.exit(0);
      } else {
        process.stdout.write(".");
      }
    } catch (err) {
      // Silently retry
    }
  }, 5000);
}

runVarianceTest();
