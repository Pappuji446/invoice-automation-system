import IORedis from "ioredis";
import "dotenv/config";

const connection = new IORedis(process.env.REDIS_URL!, {
  // BullMQ v5 requires maxRetriesPerRequest to be null for blocking commands
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
  retryStrategy: (times) => {
    if (times > 3) {
      console.error("Redis reconnection retries exhausted");
      return null; // stop retrying
    }
    return Math.min(times * 1000, 5000);
  },
  tls: process.env.REDIS_URL?.startsWith("rediss://") ? {} : undefined,
});

connection.on("connect", () => {
  console.log("Redis connected");
});

connection.on("error", (err) => {
  console.error("Redis connection error:", err.message);
});

connection.on("reconnecting", () => {
  console.log("Redis reconnecting...");
});

connection.on("close", () => {
  console.warn("Redis connection closed");
});

// TEMPORARY DIAGNOSTIC — remove after verification
try {
  const ioredisInfo = require("ioredis/package.json");
  console.log("[DIAG] ioredis version:", ioredisInfo.version);
  console.log("[DIAG] connection.options:", JSON.stringify(connection.options, null, 2));
  console.log("[DIAG] maxRetriesPerRequest:", connection.options.maxRetriesPerRequest);
  console.log("[DIAG] typeof maxRetriesPerRequest:", typeof connection.options.maxRetriesPerRequest);
} catch (e: any) {
  console.error("[DIAG] Failed to log redis diagnostics:", e.message);
}

export default connection;