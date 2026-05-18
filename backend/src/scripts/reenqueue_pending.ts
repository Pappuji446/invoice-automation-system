import { prisma } from "../prisma";
import { invoiceQueue } from "../queue";
import crypto from "crypto";

async function reenqueue() {
  const pending = await prisma.invoice.findMany({
    where: { status: "PENDING" },
    select: { id: true, tenantId: true, fileUrl: true }
  });

  console.log(`Found ${pending.length} PENDING invoices. Re-enqueuing...`);

  for (const inv of pending) {
    await invoiceQueue.add("process-invoice", {
      invoiceId: inv.id,
      tenantId: inv.tenantId,
      objectName: inv.fileUrl,
      cid: `REENQUEUE-${crypto.randomUUID().slice(0, 8)}`
    }, {
      attempts: 3,
      backoff: { type: "exponential", delay: 2000 },
      removeOnComplete: true
    });
  }

  console.log(`✅ Re-enqueued ${pending.length} invoices into BullMQ.`);
  
  const waiting = await invoiceQueue.getWaitingCount();
  console.log(`📬 Queue now has ${waiting} waiting jobs.`);

  await invoiceQueue.close();
  await prisma.$disconnect();
  process.exit(0);
}

reenqueue().catch(e => {
  console.error("REENQUEUE FAILED:", e.message);
  process.exit(1);
});
