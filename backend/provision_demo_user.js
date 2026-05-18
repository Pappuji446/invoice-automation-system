const { PrismaClient } = require("@prisma/client");
const { Pool } = require("pg");
const { PrismaPg } = require("@prisma/adapter-pg");
const bcrypt = require("bcryptjs");
require("dotenv").config();

const connectionString = process.env.DATABASE_URL;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function run() {
  const email = "demo@brex.com";
  const password = "Valeron123!";
  const hash = await bcrypt.hash(password, 12);
  
  try {
    // Ensure tenant exists
    await prisma.tenant.upsert({
      where: { id: "demo@brex" },
      update: {},
      create: { id: "demo@brex", name: "Demo Brex Org" }
    });

    await prisma.user.upsert({
      where: { email },
      update: { password: hash },
      create: { 
        id: "user-demo-brex", 
        email, 
        password: hash, 
        tenantId: "demo@brex" 
      }
    });
    console.log(`SUCCESS: User ${email} is ready with password: ${password}`);
  } catch (err) {
    console.error("FAILED:", err.message);
  } finally {
    await prisma.$disconnect();
    await pool.end();
    process.exit(0);
  }
}

run();
