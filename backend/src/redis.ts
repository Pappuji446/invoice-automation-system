import IORedis from "ioredis";
import "dotenv/config";

const connection = new IORedis(process.env.REDIS_URL!, {
  maxRetriesPerRequest: 3,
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

export default connection;