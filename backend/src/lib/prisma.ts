import { PrismaClient } from "@prisma/client";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import "dotenv/config";

const connectionString = process.env.DATABASE_URL;

// Startup database connection log
let dbHostname = "unknown";
if (connectionString) {
  try {
    const parsed = new URL(connectionString);
    dbHostname = parsed.hostname;
  } catch (e) {
    const match = connectionString.match(/@([^/:]+)/);
    if (match) dbHostname = match[1];
  }
}
console.log(`[Prisma] Connecting to database host: ${dbHostname}`);

if (!connectionString) {
  console.error("DATABASE_URL is not defined in environment variables");
}

const pool = new Pool({ 
  connectionString,
  max: 2, // Limit concurrent connections to avoid exhausting Neon free tier limits
  idleTimeoutMillis: 30000, // Close idle connections after 30s
  connectionTimeoutMillis: 30000, // Timeout after 30s if connection cannot be established
});

const adapter = new PrismaPg(pool);

export const prisma = new PrismaClient({ adapter });
