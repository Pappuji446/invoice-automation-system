import { Queue } from "bullmq";
import "dotenv/config";

// Consistent Redis connection for all BullMQ instances
const connection = {
  host: process.env.REDIS_HOST || "redis",
  port: parseInt(process.env.REDIS_PORT || "6379"),
};

export const invoiceQueue = new Queue("invoice-queue", {
  connection,
});

console.log(`Queue "invoice-queue" initialized`);
