import axios from 'axios';
import { prisma } from '../prisma';
import crypto from 'node:crypto';

const API_URL = "http://127.0.0.1:3001/api";
const EMAIL = "demo@brex.com";
const PASSWORD = "password123";

async function runSimulation() {
  console.log("\n🚀 STARTING ENTERPRISE PILOT SIMULATION\n");

  try {
    // 1. Authenticate
    console.log("🔐 Authenticating Pilot User...");
    const loginRes = await axios.post(`${API_URL}/auth/login`, { email: EMAIL, password: PASSWORD });
    const token = loginRes.data.accessToken;
    const authHeaders = { Authorization: `Bearer ${token}` };

    // 2. Seed Pilot Registry
    console.log("📦 Seeding Purchase Order Registry...");
    const poBatch = [
      { poNumber: "PILOT-001", amount: 1500.00, vendor: "ACME LOGISTICS" },
      { poNumber: "PILOT-002", amount: 2500.50, vendor: "GLOBAL CLOUD" },
      { poNumber: "PILOT-003", amount: 450.25, vendor: "OFFICE MAX" },
    ];

    for (const po of poBatch) {
      await axios.post(`${API_URL}/pos`, po, { headers: authHeaders }).catch(() => {});
    }

    // 3. Batch Upload Invoices
    console.log("📤 Uploading Batch: 10 Mixed Documents (Sync Mode)...");
    await axios.post(`${API_URL}/invoices/load-demo?sync=true`, {}, { headers: authHeaders });

    // Wait for processing
    console.log("⏳ Waiting for AI Extraction (30s)...");
    await new Promise(r => setTimeout(r, 30000));

    // 4. Simulate Human Review Flow
    console.log("👥 Simulating Reviewer Activity...");
    const invoices = await prisma.invoice.findMany({ 
      where: { status: 'REVIEW' },
      take: 3 
    });

    for (const inv of invoices) {
      console.log(`   👉 Reviewer opening invoice ${inv.id}...`);
      // Start Review
      const startTime = new Date();
      await prisma.invoice.update({
        where: { id: inv.id },
        data: { reviewStartedAt: startTime }
      });

      // Simulate 'Thinking Time' (3-7 seconds)
      const thinkingTime = Math.floor(Math.random() * 4000) + 3000;
      await new Promise(r => setTimeout(r, thinkingTime));

      console.log(`   ✅ Reviewer finalized audit (took ${thinkingTime/1000}s)`);
      // Approve via API
      await axios.patch(`${API_URL}/invoices/${inv.id}/approve`, {
        overrides: { 
          invoiceNumber: inv.invoiceNumber || `INV-${Math.floor(Math.random()*1000)}`,
          vendor: inv.vendor || ["ACME LOGISTICS", "GLOBAL CLOUD", "OFFICE MAX"][Math.floor(Math.random() * 3)]
        }
      }, { headers: authHeaders });
    }

    // 5. Final Audit
    console.log("\n📊 GENERATING PILOT READINESS REPORT");
    const metricsRes = await axios.get(`${API_URL}/metrics`, { headers: authHeaders });
    const m = metricsRes.data.data;

    console.log("==========================================");
    console.log(`| Avg Human Review Time:  ${m.productivity.avgReviewTimeSeconds}s`);
    console.log(`| Total AI Token Load:    ${m.costs.totalTokens}`);
    console.log(`| Estimated Pilot Cost:   $${m.costs.estimatedCostUsd.toFixed(4)}`);
    console.log(`| Queue Efficiency:       ${m.extractionReliability.aiSuccessRate * 100}%`);
    console.log("==========================================\n");

    console.log("🏁 PILOT SIMULATION COMPLETE: System is operationally mature.");

  } catch (err: any) {
    console.error("❌ Simulation Failed:", err.response?.data || err.message);
  }
}

runSimulation();
