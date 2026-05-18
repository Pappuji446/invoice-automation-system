const { PrismaClient } = require("@prisma/client");
const { Pool } = require("pg");
const { PrismaPg } = require("@prisma/adapter-pg");
const bcrypt = require("bcryptjs");
require("dotenv").config();

const connectionString = process.env.DATABASE_URL;
const pool = new Pool({ connectionString });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

async function reset() {
  const email = "shreyaas509@gmail.com";
  const newPassword = "Valeron123!";
  const hash = await bcrypt.hash(newPassword, 12);
  
  try {
    await prisma.user.update({
      where: { email },
      data: { password: hash }
    });
    console.log(`Password reset for ${email} to: ${newPassword}`);
  } catch (err) {
    console.error("RESET_FAILED:", err.message);
  } finally {
    await prisma.$disconnect();
    await pool.end();
    process.exit(0);
  }
}

reset();
