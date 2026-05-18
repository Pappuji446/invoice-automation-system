import { prisma } from "../lib/prisma";
import "dotenv/config";

async function cleanup() {
  console.log("🧹 Starting system-wide invoice cleanup...");

  try {
    // 1. Delete Audit Logs associated with invoices
    const auditLogs = await prisma.auditLog.deleteMany({
      where: {
        invoiceId: { not: null }
      }
    });
    console.log(`✅ Deleted ${auditLogs.count} invoice audit logs.`);

    // 2. Delete all Invoices
    const invoices = await prisma.invoice.deleteMany({});
    console.log(`✅ Deleted ${invoices.count} invoices.`);

    // 3. Delete all Purchase Orders
    const pos = await prisma.purchaseOrder.deleteMany({});
    console.log(`✅ Deleted ${pos.count} purchase orders.`);

    // 4. Delete all Goods Receipts
    const grs = await prisma.goodsReceipt.deleteMany({});
    console.log(`✅ Deleted ${grs.count} goods receipts.`);

    console.log("\n✨ Nuclear cleanup complete. System is a clean slate.");
  } catch (error) {
    console.error("❌ Cleanup failed:", error);
  } finally {
    await prisma.$disconnect();
  }
}

cleanup();
