import { PrismaClient } from "@prisma/client";
const prisma = new PrismaClient();

async function main() {
  const ids = [
    "edcd6f09-e2b5-4bd9-87c4-bf84d420060f", 
    "0fcf173a-8b17-4476-a023-80bcd8c2b56b", 
    "a42e60db-b332-46bb-85d2-7ccee4735ba5", 
    "78b60614-3c89-4833-95b9-4fee3787c4dd"
  ];
  console.log("Cleaning up variance test duplicates...");
  try {
    await prisma.auditLog.deleteMany({ where: { invoiceId: { in: ids } } });
    const result = await prisma.invoice.deleteMany({ where: { id: { in: ids } } });
    console.log(`Deleted ${result.count} stale records.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(err => console.error(err));
