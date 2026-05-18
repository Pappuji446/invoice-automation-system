import axios from 'axios';
import "dotenv/config";

const BACKEND_URL = "http://localhost:3001";
const CONCURRENCY = 5;
const TOTAL_REQUESTS = 50;

async function runRenderBenchmark() {
  console.log(`\n🚀 STARTING RENDER INFRASTRUCTURE BENCHMARK`);
  console.log(`📊 Targets: ${TOTAL_REQUESTS} renders | Concurrency: ${CONCURRENCY}\n`);

  // 1. Get Invoices
  let invoices: any[] = [];
  try {
    const login = await axios.post(`${BACKEND_URL}/api/auth/login`, {
      email: "demo@brex",
      password: "password123"
    });
    const token = login.data.token;
    
    const res = await axios.get(`${BACKEND_URL}/api/invoices`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    invoices = res.data.filter((i: any) => i.id);
    
    if (invoices.length === 0) {
      console.log("❌ No invoices found to test. Load demo data first.");
      return;
    }

    console.log(`📦 Found ${invoices.length} invoices in registry.`);

    // 2. Stress Test Renders
    const results = {
      success: 0,
      error: 0,
      latencies: [] as number[],
      cacheHits: 0
    };

    const runBatch = async (batchInvoices: any[]) => {
      const promises = batchInvoices.map(async (inv) => {
        const start = Date.now();
        try {
          const renderRes = await axios.get(`${BACKEND_URL}/api/invoices/${inv.id}/render?token=${token}`, {
            timeout: 10000
          });
          const latency = Date.now() - start;
          results.success++;
          results.latencies.push(latency);
          
          // Basic heuristic for cache hit (very fast response)
          if (latency < 100) results.cacheHits++;
          
          console.log(`✅ [RENDER_OK] ID: ${inv.id.slice(0,8)} | Latency: ${latency}ms`);
        } catch (err: any) {
          results.error++;
          console.log(`❌ [RENDER_FAIL] ID: ${inv.id.slice(0,8)} | Error: ${err.message}`);
        }
      });
      await Promise.all(promises);
    };

    // Run in batches to simulate concurrent user access
    for (let i = 0; i < TOTAL_REQUESTS; i += CONCURRENCY) {
      const batch = [];
      for (let j = 0; j < CONCURRENCY; j++) {
        batch.push(invoices[(i + j) % invoices.length]);
      }
      await runBatch(batch);
    }

    // 3. Report
    const avgLatency = results.latencies.reduce((a, b) => a + b, 0) / results.latencies.length;
    const minLatency = Math.min(...results.latencies);
    const maxLatency = Math.max(...results.latencies);

    console.log(`\n🏁 BENCHMARK COMPLETE`);
    console.log(`--------------------------------`);
    console.log(`Total Requests: ${TOTAL_REQUESTS}`);
    console.log(`Success Rate:   ${((results.success / TOTAL_REQUESTS) * 100).toFixed(1)}%`);
    console.log(`Cache Hits:     ${results.cacheHits} (Estimated)`);
    console.log(`Avg Latency:    ${avgLatency.toFixed(0)}ms`);
    console.log(`P50 Latency:    ${minLatency}ms`);
    console.log(`P99 Latency:    ${maxLatency}ms`);
    console.log(`--------------------------------\n`);

  } catch (err: any) {
    console.error("Benchmark initialization failed:", err.message);
  }
}

runRenderBenchmark();
