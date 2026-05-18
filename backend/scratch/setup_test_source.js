const { PrismaClient } = require("@prisma/client");
const { Pool } = require("pg");
const { PrismaPg } = require("@prisma/adapter-pg");
require("dotenv").config();

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function main() {
  const sources = await prisma.purchaseOrderSource.findMany();
  console.log("Current Sources:", sources);
  
  if (sources.length === 0) {
    const tenant = await prisma.tenant.findFirst();
    if (!tenant) {
      console.log("No tenant found. Please log in to the app first.");
      return;
    }
    const newSource = await prisma.purchaseOrderSource.create({
      data: {
        tenantId: tenant.id,
        sourceType: 'csv',
        sourceUrl: 'http://local-test.csv'
      }
    });
    console.log("Created Test Source:", newSource);
  }
}

main().catch(console.error).finally(() => prisma.$disconnect());
