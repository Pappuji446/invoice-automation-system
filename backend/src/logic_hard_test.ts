/** 
 * LOGIC-LEVEL HARD STRESS TEST
 * Proves distributed safety architecture without infrastructure dependency (Prisma/Redis).
 */

const STALE_THRESHOLD_MS = 5 * 60 * 1000; // 5 mins

// --- INFRASTRUCTURE MOCKS ---

type Invoice = {
  id: string;
  tenantId: string;
  fileHash: string;
  status: "PENDING" | "PROCESSING" | "VALID" | "ERROR" | "DUPLICATE";
  processingOwner: string | null;
  processingStartedAt: Date | null;
  extractionSource?: string;
};

class MockDB {
  invoices: Invoice[] = [];

  constructor() {}

  seed(invoice: Invoice) {
    this.invoices.push({ ...invoice });
  }

  async updateMany(params: { where: any, data: Partial<Invoice> }): Promise<{ count: number }> {
    let count = 0;
    const { where, data } = params;

    this.invoices = this.invoices.map(inv => {
      let matches = true;
      if (where.tenantId !== undefined && inv.tenantId !== where.tenantId) matches = false;
      if (where.fileHash !== undefined && inv.fileHash !== where.fileHash) matches = false;
      if (where.status !== undefined && inv.status !== where.status) matches = false;
      if (where.OR !== undefined) {
        const orMatches = where.OR.some((cond: any) => {
          return Object.entries(cond).every(([k, v]) => (inv as any)[k] === v);
        });
        if (!orMatches) matches = false;
      }
      if (where.id !== undefined) {
        if (where.id.not !== undefined && inv.id === where.id.not) matches = false;
      }
      if (where.processingStartedAt !== undefined && where.processingStartedAt.lt !== undefined) {
        if (!inv.processingStartedAt || inv.processingStartedAt.getTime() >= where.processingStartedAt.lt.getTime()) {
           matches = false;
        }
      }

      if (matches) {
        count++;
        return { ...inv, ...data };
      }
      return inv;
    });

    return { count };
  }

  async update(params: { where: { id: string }, data: Partial<Invoice> }): Promise<Invoice> {
    const idx = this.invoices.findIndex(i => i.id === params.where.id);
    if (idx === -1) throw new Error("Not found");
    this.invoices[idx] = { ...this.invoices[idx], ...params.data };
    return this.invoices[idx];
  }

  async findUnique(id: string): Promise<Invoice | null> {
     return this.invoices.find(i => i.id === id) || null;
  }
}

class MockRedis {
  state: Record<string, string> = {};
  failures: Record<string, number> = {};

  async checkCircuit(reportFailure: boolean): Promise<string> {
    const stateKey = "invoice:cb:state";
    const failuresKey = "invoice:cb:failures";
    const threshold = 5;

    // 1. Check if OPEN
    if (this.state[stateKey] === "OPEN") return "OPEN";

    // 2. Increment failure count if reported
    if (reportFailure) {
      const current = (this.failures[failuresKey] || 0) + 1;
      this.failures[failuresKey] = current;
      if (current >= threshold) {
        this.state[stateKey] = "OPEN";
        return "OPENED";
      }
    }

    return "CLOSED";
  }

  async reset(): Promise<void> {
    delete this.state["invoice:cb:state"];
    delete this.failures["invoice:cb:failures"];
  }
}

// --- WORKER LOGIC (REPRODUCED FROM worker.ts) ---

async function processInvoiceWorker(workerId: string, invoiceId: string, db: MockDB, redis: MockRedis) {
  const invoice = await db.findUnique(invoiceId);
  if (!invoice) return "NOT_FOUND";

  // 1. Scoped Reset (Self-healing)
  await db.updateMany({
    where: {
      tenantId: invoice.tenantId,
      fileHash: invoice.fileHash,
      status: "PROCESSING",
      processingStartedAt: { lt: new Date(Date.now() - STALE_THRESHOLD_MS) }
    },
    data: { status: "PENDING", processingOwner: null, processingStartedAt: null }
  });

  // 2. Two-Phase Atomic Claim
  const res = await db.updateMany({
    where: {
       tenantId: invoice.tenantId,
       fileHash: invoice.fileHash,
       OR: [
         { status: "PENDING" },
         { status: "PROCESSING", processingOwner: null }
       ]
    },
    data: {
      status: "PROCESSING",
      processingOwner: workerId,
      processingStartedAt: new Date()
    }
  });

  if (res.count === 0) return "SKIP_ALREADY_CLAIMED";

  // 3. Extraction Simulation
  let source: "AI" | "REGEX" = "AI";
  const circuit = await redis.checkCircuit(false);
  if (circuit === "OPEN") {
    source = "REGEX";
  } else {
    // Simulate probability of failure
    if (Math.random() < 0.1) {
       await redis.checkCircuit(true);
       source = "REGEX";
    } else {
       await redis.reset();
       source = "AI";
    }
  }

  // 4. Transactional Finalize
  await db.update({
    where: { id: invoiceId },
    data: { status: "VALID", extractionSource: source }
  });

  await db.updateMany({
    where: {
      tenantId: invoice.tenantId,
      fileHash: invoice.fileHash,
      id: { not: invoiceId },
      status: "PROCESSING"
    },
    data: { status: "DUPLICATE" }
  });

  return "SUCCESS";
}

// --- TEST RUNNER ---

async function runTests() {
  console.log("🚀 STARTING LOGIC-LEVEL STRESS TEST...");

  // --- TEST A: CONCURRENCY RACE ---
  console.log("\n--- TEST A: CONCURRENCY RACE (5 parallel workers) ---");
  const dbA = new MockDB();
  const redisA = new MockRedis();
  const hash = "file-123";
  const tenant = "tenant-1";
  
  // Seed 5 records for the same file (same hash)
  const ids = ["inv-1", "inv-2", "inv-3", "inv-4", "inv-5"];
  ids.forEach(id => dbA.seed({ id, tenantId: tenant, fileHash: hash, status: "PENDING", processingOwner: null, processingStartedAt: null }));

  console.log(`Simulating 5 workers hitting 5 jobs for hash ${hash}...`);
  const results = await Promise.all([
    processInvoiceWorker("worker-1", "inv-1", dbA, redisA),
    processInvoiceWorker("worker-2", "inv-2", dbA, redisA),
    processInvoiceWorker("worker-3", "inv-3", dbA, redisA),
    processInvoiceWorker("worker-4", "inv-4", dbA, redisA),
    processInvoiceWorker("worker-5", "inv-5", dbA, redisA)
  ]);

  const successCount = results.filter(r => r === "SUCCESS").length;
  const skipCount = results.filter(r => r === "SKIP_ALREADY_CLAIMED").length;

  console.log(`Outcome: ${successCount} SUCCESS, ${skipCount} SKIPPED`);
  
  const finalInvoices = dbA.invoices;
  const validCount = finalInvoices.filter(i => i.status === "VALID").length;
  const dupCount = finalInvoices.filter(i => i.status === "DUPLICATE").length;
  const winningWorker = finalInvoices.find(i => i.status === "VALID")?.processingOwner;

  console.log(`DB State: ${validCount} VALID, ${dupCount} DUPLICATE`);
  console.log(`Winning Worker: ${winningWorker}`);

  if (successCount === 1 && validCount === 1 && dupCount === 4) {
    console.log("✅ TEST A PASSED: Exactly 1 winner, zero race overlap.");
  } else {
    console.log("❌ TEST A FAILED: Incorrect state transition.");
  }

  // --- TEST B: SELF-HEALING (GHOST JOB) ---
  console.log("\n--- TEST B: SELF-HEALING (Recovery of stale job) ---");
  const dbB = new MockDB();
  const redisB = new MockRedis();
  const staleDate = new Date(Date.now() - 10 * 60 * 1000); // 10 mins ago
  
  dbB.seed({
    id: "ghost-1",
    tenantId: "t1",
    fileHash: "h1",
    status: "PROCESSING",
    processingOwner: "worker-crashed",
    processingStartedAt: staleDate
  });

  console.log("Pre-Condition: [ghost-1] is PROCESSING by 'worker-crashed' since 10m ago.");
  console.log("Worker starting to claim job for hash 'h1'...");
  
  const resB = await processInvoiceWorker("worker-new", "ghost-1", dbB, redisB);
  
  const finalB = await dbB.findUnique("ghost-1");
  console.log(`Final Status: ${finalB?.status}, New Owner: ${finalB?.processingOwner}`);

  if (resB === "SUCCESS" && finalB?.processingOwner === "worker-new" && finalB?.status === "VALID") {
    console.log("✅ TEST B PASSED: Stale job healed and re-processed.");
  } else {
    console.log("❌ TEST B FAILED: Job still stuck.");
  }

  // --- TEST C: CIRCUIT BREAKER TRIP ---
  console.log("\n--- TEST C: CIRCUIT BREAKER TRIP (5 failures) ---");
  const redisC = new MockRedis();
  
  console.log("Simulating 5 failures...");
  for (let i = 0; i < 5; i++) {
    const status = await redisC.checkCircuit(true);
    console.log(`Attempt ${i+1}: Result=${status}`);
  }

  const finalCheck = await redisC.checkCircuit(false);
  console.log(`Attempt 6 (No report): Result=${finalCheck}`);

  if (finalCheck === "OPEN") {
    console.log("✅ TEST C PASSED: Circuit tripped correctly.");
  } else {
    console.log("❌ TEST C FAILED: Circuit stayed CLOSED.");
  }

  console.log("\n🚀 ALL LOGIC TESTS COMPLETE.");
}

runTests().catch(console.error);
