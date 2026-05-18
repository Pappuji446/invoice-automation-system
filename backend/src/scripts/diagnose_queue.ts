import { prisma } from "../prisma";
import connection from "../redis";
import { Queue } from "bullmq";

async function diagnose() {
  console.log("=== QUEUE & DB DIAGNOSTIC ===\n");

  // 1. Check invoice status distribution
  const statuses = await prisma.$queryRawUnsafe(`
    SELECT status, COUNT(*) as count 
    FROM "Invoice" 
    GROUP BY status 
    ORDER BY count DESC
  `);
  console.log("📊 Invoice Status Distribution:");
  console.table(statuses);

  // 2. Check stuck PROCESSING invoices
  const stuck = await prisma.invoice.findMany({
    where: { status: "PROCESSING" },
    select: { 
      id: true, 
      status: true, 
      processingOwner: true, 
      processingStartedAt: true,
      createdAt: true,
      fileUrl: true
    },
    take: 10
  });
  console.log(`\n🔒 Stuck PROCESSING invoices: ${stuck.length}`);
  if (stuck.length > 0) {
    console.table(stuck.map((s: any) => ({
      id: s.id.slice(0, 8),
      owner: s.processingOwner || "NONE",
      started: s.processingStartedAt?.toISOString() || "NEVER",
      created: s.createdAt.toISOString()
    })));
  }

  // 3. Check BullMQ queue state
  const queue = new Queue("invoice-queue", { connection });
  const waiting = await queue.getWaitingCount();
  const active = await queue.getActiveCount();
  const completed = await queue.getCompletedCount();
  const failed = await queue.getFailedCount();
  const delayed = await queue.getDelayedCount();

  console.log("\n📬 BullMQ Queue State:");
  console.table({ waiting, active, completed, failed, delayed });

  // 4. Check failed jobs for errors
  const failedJobs = await queue.getFailed(0, 5);
  if (failedJobs.length > 0) {
    console.log("\n❌ Failed Job Errors:");
    for (const j of failedJobs) {
      console.log(`  Job ${j.id}: ${j.failedReason?.slice(0, 200)}`);
    }
  }

  // 5. Fix: Reset all stuck PROCESSING back to PENDING and re-enqueue
  const stuckCount = await prisma.invoice.count({ where: { status: "PROCESSING" } });
  if (stuckCount > 0) {
    console.log(`\n🔧 Resetting ${stuckCount} stuck PROCESSING invoices to PENDING...`);
    
    const stuckInvoices = await prisma.invoice.findMany({
      where: { status: "PROCESSING" },
      select: { id: true, tenantId: true, fileUrl: true }
    });

    await prisma.invoice.updateMany({
      where: { status: "PROCESSING" },
      data: {
        status: "PENDING",
        processingOwner: null,
        processingStartedAt: null
      }
    });

    // Re-enqueue all of them
    for (const inv of stuckInvoices) {
      await queue.add("process-invoice", {
        invoiceId: inv.id,
        tenantId: inv.tenantId,
        objectName: inv.fileUrl,
        cid: `RESCUE-${inv.id.slice(0, 8)}`
      });
    }

    console.log(`✅ Reset and re-enqueued ${stuckInvoices.length} invoices.`);
  }

  await queue.close();
  await prisma.$disconnect();
  process.exit(0);
}

diagnose().catch(e => {
  console.error("DIAGNOSTIC FAILED:", e.message);
  process.exit(1);
});
