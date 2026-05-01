import { prisma } from "./src/prisma";

async function main() {
  const result = await prisma.invoice.deleteMany({
    where: { tenantId: 'clxl_demo_tenant' }
  });
  console.log(`Successfully deleted ${result.count} old invoices for Acme.`);
}

main().catch(console.error).finally(() => prisma.$disconnect());
